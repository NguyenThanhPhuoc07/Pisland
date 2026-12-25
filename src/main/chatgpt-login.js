'use strict';

// "Sign in with ChatGPT": questions are answered within the user's own ChatGPT plan, without an API key.
// OpenAI offers this to open-source apps that run on the user's computer:
// https://developers.openai.com/siwc/token-sharing-open-source
// The browser does the sign-in and comes back to a page this app serves on 127.0.0.1 for a moment.
// Pisland never sees the password. Tokens are encrypted like the API keys and stay in this process.

const http = require('http');
const crypto = require('crypto');
const { AiError } = require('./ai');

const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const FIRST_CLIENT = 'dynamic_agent_client'; // the first sign-in registers this PC and returns its own id
const USE_PLAN = 'chatgpt.tokens.use.direct';
const SCOPE = `openid profile email offline_access resource.invoke ${USE_PLAN}`;
const BACK = '/auth/callback';
const WAIT_MS = 5 * 60_000;
const ENDED = /^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_expired|refresh_token_invalidated|refresh_token_reused)$/;

const random = () => crypto.randomBytes(32).toString('base64url');
const lost = () => new AiError('Không kết nối được tới OpenAI, hãy kiểm tra Internet');
const page = (title, text) => `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Pisland</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;background:#0e0e11;color:#fff;font:16px 'Segoe UI',sans-serif"><h1 style="font-size:24px;margin:0 0 8px">${title}</h1><p style="margin:0;color:#a1a1aa">${text}</p></body></html>`;

class ChatGptLogin {
  /** `keys` keeps the encrypted record, `open(url)` shows a page in the browser. `issuer` differs in tests. */
  constructor({ keys, open, fetcher = fetch, issuer = ISSUER }) {
    this.keys = keys;
    this.open = open;
    this.fetch = fetcher;
    this.issuer = issuer;
    this.attempt = null;
    this.refreshing = null;
  }

  // { host, client_id, sub, email, access, refresh, id_token, expires }: the first four stay after signing
  // out, as OpenAI wants the same account on the same PC to come back under the same id
  get record() {
    try { return JSON.parse(this.keys.get('chatgpt')) || {}; } catch { return {}; }
  }

  save(patch) { this.keys.set('chatgpt', JSON.stringify({ ...this.record, ...patch })); }

  get signedIn() { return !!this.record.refresh; }
  get email() { return this.record.email || ''; }

  async json(url, form) {
    let r;
    try {
      r = await this.fetch(url, { signal: AbortSignal.timeout(20_000), ...(form ? { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() } : {}) });
    } catch { throw lost(); }
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    const code = typeof d.error === 'string' ? d.error : (d.error && d.error.code) || d.code || '';
    console.error('[chatgpt]', new URL(url).pathname, r.status, code);
    throw Object.assign(new AiError('OpenAI không chấp nhận lần đăng nhập này, hãy thử lại'), { code, status: r.status });
  }

  cancel() {
    if (this.attempt) this.attempt.end(new AiError('Đã huỷ đăng nhập'));
  }

  /**
   * Signs in through the browser and resolves to { email, first }. `other`: with another account than
   * last time. `first`: this account was not used with Pisland on this PC before.
   */
  async signIn({ other = false } = {}) {
    this.cancel();
    if (!this.keys.crypt.isEncryptionAvailable()) throw new AiError('Windows không mã hoá được phiên đăng nhập trên máy này nên Pisland không lưu');
    const before = this.record;
    const again = !other && !!before.client_id;
    const host = before.host || `urn:uuid:${crypto.randomUUID()}`;
    if (!before.host) this.save({ host });
    const [state, nonce, verifier] = [random(), random(), random()];

    const back = await this.listen(state, (redirect) => {
      const q = {
        client_id: again ? before.client_id : FIRST_CLIENT,
        ...(again ? {} : { agent_name_hint: 'Pisland' }),
        ext_agent_host_id: host,
        response_type: 'code',
        redirect_uri: redirect,
        scope: SCOPE,
        resource: RESOURCE,
        state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
        ...(again && before.email ? { login_hint: before.email } : {}),
        ...(again && before.id_token ? { id_token_hint: before.id_token } : {}),
        ...(again && before.refused ? { prompt: 'consent' } : {}),
      };
      return `${this.issuer}/api/accounts/authorize?${new URLSearchParams(q)}`;
    });

    const client = again ? before.client_id : back.client_id;
    if (!client || client === FIRST_CLIENT || (back.client_id && back.client_id !== client)) throw new AiError('OpenAI chưa hoàn tất việc đăng ký, hãy đăng nhập lại');
    const t = await this.json(`${this.issuer}/api/accounts/oauth/token`, {
      grant_type: 'authorization_code', client_id: client, code: back.code, code_verifier: verifier, redirect_uri: back.redirect, resource: RESOURCE,
    });
    const who = await this.verify(t.id_token, client, nonce);
    if (again && before.sub && who.sub !== before.sub) throw new AiError('Đây là tài khoản ChatGPT khác. Hãy chọn “Dùng tài khoản khác”');
    const known = { host, client_id: client, sub: who.sub, email: String(who.email || '') };
    if (!String(t.scope || '').split(' ').includes(USE_PLAN) || !t.refresh_token) {
      this.keys.set('chatgpt', JSON.stringify({ ...known, refused: true }));
      throw new AiError('Bạn chưa cho phép Pisland dùng gói ChatGPT. Hãy đăng nhập lại và đồng ý mục này');
    }
    this.keys.set('chatgpt', JSON.stringify({ ...known, id_token: t.id_token, ...this.tokens(t) }));
    return { email: known.email, first: !again };
  }

  tokens(t) {
    return { access: t.access_token, refresh: t.refresh_token, expires: Date.now() + (Number(t.expires_in) || 3600) * 1000 };
  }

  /** Waits on 127.0.0.1 for the browser to come back; `start(redirect)` gives the page to open. */
  listen(state, start) {
    return new Promise((resolve, reject) => {
      let redirect = '';
      const server = http.createServer((req, res) => {
        const reply = (code, title, text) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", Connection: 'close' }); res.end(page(title, text)); };
        const url = new URL(req.url, 'http://127.0.0.1');
        const q = Object.fromEntries(url.searchParams);
        // anything on this PC could call this address: only the reply to our own question counts
        if (req.method !== 'GET' || url.pathname !== BACK || q.state !== state || (q.iss && q.iss !== this.issuer)) { reply(404, 'Không có gì ở đây', 'Hãy quay lại Pisland.'); return; }
        if (q.error || !q.code) {
          reply(200, 'Chưa đăng nhập', 'Bạn có thể đóng trang này và thử lại trong Pisland.');
          end(new AiError(q.error === 'access_denied' ? 'Bạn đã từ chối cho Pisland đăng nhập' : 'Đăng nhập không thành công, hãy thử lại'));
          return;
        }
        reply(200, 'Đã nhận đăng nhập', 'Bạn có thể đóng trang này và quay lại Pisland.');
        end(null, { ...q, redirect });
      });
      const timer = setTimeout(() => end(new AiError('Hết thời gian chờ đăng nhập, hãy thử lại')), WAIT_MS);
      const attempt = { end: (err, value) => end(err, value) };
      const end = (err, value) => {
        clearTimeout(timer);
        if (this.attempt === attempt) this.attempt = null;
        server.close();
        if (err) reject(err); else resolve(value);
      };
      this.attempt = attempt;
      server.on('error', () => end(new AiError('Không mở được cổng để nhận đăng nhập, hãy thử lại')));
      server.listen(0, '127.0.0.1', () => {
        redirect = `http://127.0.0.1:${server.address().port}${BACK}`;
        Promise.resolve(this.open(start(redirect))).catch(() => end(new AiError('Không mở được trình duyệt')));
      });
    });
  }

  /** The claims of an ID token, once its signature, issuer, audience, age and nonce are right. */
  async verify(token, client, nonce) {
    const bad = (why) => { console.error('[chatgpt] ID token:', why); return new AiError('Không xác minh được phiên đăng nhập, hãy thử lại'); };
    const parts = String(token || '').split('.');
    let head;
    let claims;
    try { [head, claims] = parts.slice(0, 2).map((p) => JSON.parse(Buffer.from(p, 'base64url'))); } catch { throw bad('unreadable'); }
    if (parts.length !== 3 || !head || !claims || head.alg !== 'RS256') throw bad('format');
    const { keys = [] } = await this.json(`${this.issuer}/.well-known/jwks.json`);
    const jwk = keys.find((k) => k.kid === head.kid && k.kty === 'RSA');
    if (!jwk) throw bad('unknown key');
    if (!crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))) throw bad('signature');
    if (claims.iss !== this.issuer) throw bad('issuer');
    if (![].concat(claims.aud).includes(client)) throw bad('audience');
    if (!(claims.exp * 1000 > Date.now() - 60_000)) throw bad('expired');
    if (claims.nonce !== nonce || !claims.sub) throw bad('nonce');
    return claims;
  }

  /** An access token that still works for a while. `renew`: the last one was refused. */
  async token(renew = false) {
    const r = this.record;
    if (!r.refresh) throw new AiError('Chưa đăng nhập ChatGPT. Hãy đăng nhập trong Cài đặt');
    if (!renew && r.expires - Date.now() > 120_000) return r.access;
    // a refresh token works once: everybody waits for the same renewal
    this.refreshing ??= this.renew(r).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async renew(r) {
    try {
      const t = await this.json(`${this.issuer}/api/accounts/oauth/token`, { grant_type: 'refresh_token', client_id: r.client_id, refresh_token: r.refresh, resource: RESOURCE });
      if (this.record.refresh !== r.refresh) throw new AiError('Đã đăng xuất ChatGPT');
      this.save(this.tokens({ refresh_token: r.refresh, ...t }));
      return t.access_token;
    } catch (err) {
      if (ENDED.test(err.code || '')) { this.forget(); throw new AiError('Phiên đăng nhập ChatGPT đã hết, hãy đăng nhập lại trong Cài đặt'); }
      if (err.status >= 500) throw new AiError('OpenAI đang gặp sự cố, hãy thử lại sau');
      throw err;
    }
  }

  forget() {
    const { host, client_id, sub, email } = this.record;
    this.keys.set('chatgpt', JSON.stringify({ host, client_id, sub, email }));
  }

  /** Signs out here and at OpenAI. Resolves to { told }: whether OpenAI confirmed it. */
  async signOut() {
    this.cancel();
    const r = this.record;
    this.forget();
    if (!r.refresh) return { told: true };
    try {
      const res = await this.fetch(`${this.issuer}/api/accounts/oauth/revoke`, {
        method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: r.refresh, token_type_hint: 'refresh_token', client_id: r.client_id }).toString(),
      });
      return { told: res.ok };
    } catch { return { told: false }; }
  }
}

module.exports = { ChatGptLogin };
