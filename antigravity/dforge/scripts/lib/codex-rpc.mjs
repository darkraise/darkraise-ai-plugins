// A private stdio App Server connection. No shared daemon endpoints or UI thread.
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { spawnFoundAsync } from './core/paths.mjs';

export class CodexRpc {
  constructor(cwd, env = process.env, onQuestion) {
    this.onQuestion = onQuestion;
    const fixture = env.NODE_ENV === 'test' && env.DFORGE_CODEX_TEST_SERVER;
    const command = fixture ? process.execPath : 'codex';
    const args = fixture ? [fixture] : ['app-server'];
    const clean = { ...env };
    // Native thread identity is set by Codex for its own tools. Do not inherit
    // the controller's identity or attach to a caller's broker.
    for (const key of ['CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', 'CODEX_COMPANION_APP_SERVER_ENDPOINT']) delete clean[key];
    this.child = spawnFoundAsync(command, args, { cwd, env: clean, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
    this.pending = new Map(); this.events = []; this.serial = 0; this.error = null; this.stderr = ''; this.closed = false;
    let buffer = '';
    this.child.stdout.setEncoding('utf8'); this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', text => { this.stderr = (this.stderr + text).slice(-8000); });
    this.child.stdout.on('data', text => {
      buffer += text;
      if (buffer.length > 8 * 1024 * 1024) { this.fail(new Error('Codex protocol output exceeded 8 MiB')); return; }
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index); buffer = buffer.slice(index + 1);
        if (!line.trim()) continue;
        try { this.receive(JSON.parse(line)); } catch (error) { this.fail(error); }
      }
    });
    this.child.on('error', error => this.fail(error));
    this.child.stdin.on('error', error => this.fail(error));
    this.exited = new Promise(resolve => this.child.on('close', (code, signal) => {
      this.closed = true; this.fail(new Error(`Codex App Server exited (${code ?? signal}): ${this.stderr}`)); resolve();
    }));
  }
  fail(error) {
    this.error ??= error;
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(this.error); }
    this.pending.clear();
  }
  receive(message) {
    if (!message.method && message.id !== undefined) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id); clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
      else pending.resolve(message.result);
    } else if (message.id !== undefined || ['turn/started', 'turn/completed', 'serverRequest/resolved'].includes(message.method) ||
      (message.method === 'item/started' && message.params?.item?.type === 'fileChange') ||
      (message.method === 'item/completed' && message.params?.item?.type === 'agentMessage')) {
      // The turn loop can already be interrupting when another required input arrives.
      if (message.method === 'item/tool/requestUserInput' && message.id !== undefined) this.onQuestion?.(message);
      if (this.events.length >= 1000) throw new Error('Codex protocol event queue exceeded its limit');
      this.events.push(message);
    }
  }
  send(message) {
    if (this.error) throw this.error;
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  request(method, params, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const id = ++this.serial;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Codex ${method} timed out`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      try { this.send({ id, method, params }); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  async initialize() {
    return this.request('initialize', { clientInfo: { name: 'dforge', version: '1.0.0' }, capabilities: { experimentalApi: true } })
      .then(result => { this.send({ method: 'initialized', params: {} }); return result; });
  }
  async next() {
    if (!this.events.length && !this.error) await delay(100);
    if (this.events.length) return this.events.shift();
    if (this.error) throw this.error;
  }
  async close(threadId, turnId) {
    if (this.closed) return;
    if (threadId && turnId && !this.error) {
      try { await this.request('turn/interrupt', { threadId, turnId }, 1500); } catch {}
    }
    this.child.stdin.end();
    await Promise.race([this.exited, delay(1000)]);
    if (!this.closed) {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/F', '/T', '/PID', String(this.child.pid)], { stdio: 'ignore', timeout: 5000 });
      } else {
        try { process.kill(-this.child.pid, 'SIGTERM'); } catch {}
        await Promise.race([this.exited, delay(500)]);
        if (!this.closed) { try { process.kill(-this.child.pid, 'SIGKILL'); } catch {} }
      }
      await Promise.race([this.exited, delay(1000)]);
    }
    this.fail(new Error('Codex connection closed'));
  }
}
