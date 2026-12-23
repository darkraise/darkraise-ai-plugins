// Ported from dagents' cockpit, hooks/cockpit/lib.ts and register.tsx (plugins
// never import each other), with the plan's display name and whether the file
// held a login or was read.

function slashes(path) {
  return path.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** The account's key: its config directory, "~"-relative under home. */
export function accountKey(configDir, home) {
  const dir = slashes(configDir);
  const base = slashes(home);
  if (dir === base) return '~';
  return base !== '' && dir.startsWith(`${base}/`) ? `~${dir.slice(base.length)}` : dir;
}

/** Colors that read on a dark terminal; the light palette holds each in a darker shade. */
export const ACCOUNT_COLORS = ['#af87ff', '#5fafff', '#5fd7af', '#ffaf5f', '#ff87af', '#87d75f', '#d787ff', '#5fd7ff'];

/** The account's frame color: one of eight, picked from its key, so each account keeps its own. */
export function accountColor(key) {
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return ACCOUNT_COLORS[hash % ACCOUNT_COLORS.length];
}

/** Claude's billing type, "stripe_subscription" → "subscription". */
export function billingLabel(billing) {
  if (billing === null || billing === undefined || billing === '') return null;
  return billing.replace(/^(stripe|apple|google)_/, '').replace(/_/g, ' ');
}

/** "claude-opus-5-5[1m]" → "Opus 5.5". */
export function modelName(id, isShort = false) {
  const bare = id.replace(/\[.*?\]$/, '').replace(/^claude-/, '').replace(/-\d{8}$/, '');
  const [family = bare, ...rest] = bare.split('-');
  const name = family.charAt(0).toUpperCase() + family.slice(1);
  const version = rest.filter(part => /^\d+$/.test(part)).join('.');
  return isShort || version === '' ? name : `${name} ${version}`;
}

/** An effort as the cockpit shows it: a level's name or a finite number, else null. */
export function effortValue(value) {
  if (typeof value === 'string') return value === '' ? null : value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** An effort in words, a level's name ("high effort") or a number ("effort 42"). */
export const effortText = effort => (typeof effort === 'number' || /^\d+$/.test(effort) ? `effort ${effort}` : `${effort} effort`);

/**
 * The effort a session starts with, from what `$.settings.read()` returns: the
 * one `modelSettings` keeps for the session's model (its id without `[1m]`),
 * the more precise, else the top-level `effortLevel`; null with neither (D1).
 */
export function startEffort(settings, model) {
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) return null;
  const kept = settings.modelSettings;
  const id = typeof model === 'string' ? model.replace(/\[1m\]$/i, '') : null;
  const own = id !== null && kept !== null && typeof kept === 'object' ? kept[id] : null;
  const level = own !== null && typeof own === 'object' ? effortValue(own.effortLevel) : null;
  return level ?? effortValue(settings.effortLevel);
}

/**
 * The account from its .claude.json (CLAUDE_CONFIG_DIR's, else the home one),
 * every missing string null; `claudeJson` is null when no file was read.
 */
export function accountFrom(claudeJson, configDir, home) {
  const isRead = claudeJson !== null && typeof claudeJson === 'object';
  const login = isRead && claudeJson.oauthAccount !== null && typeof claudeJson.oauthAccount === 'object' ? claudeJson.oauthAccount : null;
  const oauth = login ?? {};
  const text = value => (typeof value === 'string' && value !== '' ? value : null);
  const key = accountKey(configDir || `${home}/.claude`, home);
  return {
    isRead,
    hasLogin: login !== null,
    email: text(oauth.emailAddress),
    plan: text(oauth.planDisplayName),
    name: text(oauth.displayName),
    organization: text(oauth.organizationName),
    role: text(oauth.organizationRole),
    billing: text(oauth.billingType),
    key,
    color: accountColor(key),
  };
}
