// The keyed REST surface darkmem serves a mirror (work-log lane spec §2): the
// work-log routes, POST /documents, GET /documents/by-uri, the manifest, and a
// document's move (PATCH /documents/{id}) and revisions. Every call carries the
// API key, names this client, and gives up after a bounded timeout.
import net from "node:net";

export class TransportError extends Error {}

export class HttpError extends Error {
  constructor(method, route, status, detail) {
    super(`${method} ${route} answered ${status}: ${detail}`);
    this.status = status;
    this.detail = detail;
  }
}

const CLIENT = "dforge";

// Records a darkmem answer that concerns one item as that item's failure line,
// so the command goes on with the next item, and marks the run partial, since
// the item was not re-checked; anything else (no answer at all, or a 401,
// which every later call would get too) is rethrown to stop it.
export function failItem(report, label, error, suffix = "") {
  if (!(error instanceof HttpError) || error.status === 401) throw error;
  report.failures.push(`${label}: darkmem answered ${error.status}: ${error.detail}${suffix}`);
  report.partial = true;
}

// Resolves true once a TCP connection to host:port opens, false when none
// opens within timeoutMs; rejects on any other failure (refused, DNS).
export function tcpConnect(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const timer = setTimeout(() => { socket.destroy(); resolve(false); }, timeoutMs);
    socket.once("connect", () => { clearTimeout(timer); socket.destroy(); resolve(true); });
    socket.once("error", error => { clearTimeout(timer); reject(error); });
  });
}

// connectTimeoutMs > 0 probes the host before the first call. A host that
// drops the connection attempt (down, or a firewall) otherwise costs the full
// timeoutMs on every call; a slow but live server still gets timeoutMs.
export function createClient({ url, apiKey, runKey, timeoutMs = 10000, connectTimeoutMs = 0, connectImpl = tcpConnect, fetchImpl = globalThis.fetch }) {
  let probe = null;
  function reachable() {
    if (!connectTimeoutMs) return Promise.resolve(true);
    if (!probe) {
      const target = new URL(url);
      const port = Number(target.port) || (target.protocol === "https:" ? 443 : 80);
      const host = target.hostname.replace(/^\[(.*)\]$/, "$1");
      // A refused or unresolved probe leaves the verdict to fetch, which fails
      // as fast and keeps its retry.
      probe = new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), connectTimeoutMs);
        const settle = open => { clearTimeout(timer); resolve(open); };
        connectImpl(host, port, connectTimeoutMs).then(settle, () => settle(true));
      });
    }
    return probe;
  }

  async function call(method, route, { query = {}, body } = {}) {
    if (!(await reachable())) throw new TransportError(`${method} ${route}: no connection within ${connectTimeoutMs} ms`);
    const target = new URL(`${url}${route}`);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) target.searchParams.set(name, String(value));
    }
    const headers = { Authorization: `Bearer ${apiKey}`, "X-Darkmem-Client": CLIENT, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    let text;
    // A GET whose connection dropped is tried once more; a write could have
    // landed, and a timeout already spent the call's bound.
    for (let attempt = 1; ; attempt += 1) {
      try {
        response = await fetchImpl(target, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        text = await response.text();
        break;
      } catch (error) {
        const timedOut = error?.name === "TimeoutError";
        if (method === "GET" && !timedOut && attempt === 1) {
          await new Promise(resolve => setTimeout(resolve, 250));
          continue;
        }
        const reason = timedOut
          ? `no answer within ${timeoutMs} ms`
          : (error?.cause?.message ?? error?.message ?? String(error));
        throw new TransportError(`${method} ${route}: ${reason}`);
      }
    }
    let data = null;
    let notJson = false;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        notJson = true;
      }
    }
    if (notJson && response.ok) {
      throw new TransportError(`${method} ${route}: answered ${response.status} with a body that is not JSON; is the url a darkmem instance?`);
    }
    if (!response.ok) {
      const detail = typeof data?.detail === "string"
        ? data.detail
        : data?.detail !== undefined ? JSON.stringify(data.detail) : text.slice(0, 300);
      throw new HttpError(method, route, response.status, detail);
    }
    return data;
  }

  // A list route's answer must hold an items array: anything else is not a
  // darkmem answer, and reading on would crash with a TypeError.
  async function listPage(route, query) {
    const answer = await call("GET", route, { query });
    if (!Array.isArray(answer?.items)) throw new TransportError(`GET ${route}: the answer holds no items list; is the url a darkmem instance?`);
    return answer;
  }

  return {
    async manifest(project, uriPrefix) {
      const items = [];
      let after;
      do {
        const page = await listPage("/api/v1/documents/manifest", { project, uri_prefix: uriPrefix, after, limit: 1000 });
        items.push(...page.items);
        after = page.next_after;
      } while (after);
      return items;
    },
    getDocument(project, uri) {
      return call("GET", "/api/v1/documents/by-uri", { query: { project, uri, include_content: "true" } });
    },
    putDocument({ project, uri, content, expectedHash }) {
      const body = { project, uri, content };
      if (expectedHash) body.expected_hash = expectedHash;
      return call("POST", "/api/v1/documents", { body });
    },
    moveDocument(documentId, { uri, expectedHash }) {
      const body = { uri };
      if (expectedHash) body.expected_hash = expectedHash;
      return call("PATCH", `/api/v1/documents/${encodeURIComponent(documentId)}`, { body });
    },
    revisions(documentId, { limit, before } = {}) {
      return call("GET", `/api/v1/documents/${encodeURIComponent(documentId)}/revisions`, { query: { limit, before } });
    },
    append({ project, workstream, entries, properties, expectedLastSeq }) {
      const body = { project, workstream, run_key: runKey, client: CLIENT, entries };
      if (properties) body.properties = properties;
      if (expectedLastSeq !== undefined) body.expected_last_seq = expectedLastSeq;
      return call("POST", "/api/v1/worklog/entries", { body });
    },
    async resume(project, workstream) {
      try {
        return await call("GET", "/api/v1/worklog/resume", { query: { project, workstream } });
      } catch (error) {
        // Only darkmem's own "no such workstream" answer: a 404 from a wrong
        // url or a missing route must not read as an empty ledger.
        if (error instanceof HttpError && error.status === 404 && /no workstream/i.test(error.detail)) return null;
        throw error;
      }
    },
    async workstreams(project, state) {
      const items = [];
      let before;
      do {
        const page = await listPage("/api/v1/worklog/workstreams", { project, state, before, limit: 200 });
        items.push(...page.items);
        before = page.next_before;
      } while (before);
      return items;
    },
    async entries(workstreamId, kind) {
      const items = [];
      let after;
      do {
        const page = await listPage(`/api/v1/worklog/workstreams/${encodeURIComponent(workstreamId)}/entries`, { kind, after, limit: 500 });
        items.push(...page.items);
        after = page.next_after;
      } while (after !== null && after !== undefined);
      return items;
    },
    updateWorkstream(id, patch) {
      return call("PATCH", `/api/v1/worklog/workstreams/${encodeURIComponent(id)}`, { body: patch });
    },
    purgeWorkstream(id) {
      return call("DELETE", `/api/v1/worklog/workstreams/${encodeURIComponent(id)}`);
    },
  };
}
