'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ChatGptLogin } = require('../src/main/chatgpt-login');
const { CloudAi, Keys } = require('../src/main/ai-cloud');

const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

/** A stand-in for OpenAI: sign-in, tokens and answers. `o` changes how it behaves. */
async function openAi(t, o = {}) {
  const seen = { authorize: [], token: [], revoked: [], asked: [] };
  let n = 0;
  let nonce = '';
  let challenge = '';
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const send = (code, d) => { res.statusCode = code; res.end(JSON.stringify(d)); };
    if (req.url === '/.well-known/jwks.json') return send(200, { keys: [{ ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] });
    if (req.url.endsWith('/oauth/token')) {
      const q = Object.fromEntries(new URLSearchParams(body));
      seen.token.push(q);
      if (q.grant_type === 'refresh_token') {
        await new Promise((r) => setTimeout(r, 30));
        if (o.ended) return send(400, { error: 'refresh_token_reused' });
      } else assert.equal(crypto.createHash('sha256').update(q.code_verifier).digest('base64url'), challenge);
      const claims = { iss: at, aud: q.client_id, sub: 'user-1', email: 'a@b.c', nonce, exp: Date.now() / 1000 + 600, ...o.claims };
      const text = [{ alg: 'RS256', kid: 'k1' }, claims].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
      const id_token = `${text}.${crypto.sign('RSA-SHA256', Buffer.from(text), (o.forged ? other : pair).privateKey).toString('base64url')}`;
      n++;
      return send(200, { access_token: `access-${n}`, refresh_token: `refresh-${n}`, id_token, expires_in: 3600, scope: o.scope ?? 'openid email chatgpt.tokens.use.direct offline_access' });
    }
    if (req.url.endsWith('/oauth/revoke')) { seen.revoked.push(Object.fromEntries(new URLSearchParams(body))); return res.end(); }
    seen.asked.push([req.url, req.headers.authorization]);
    if (o.refuse && req.headers.authorization === `Bearer ${o.refuse}`) return send(401, { detail: 'no' });
    if (o.limit) return send(429, { error: { code: 'subscription_sharing_usage_limit_exceeded' } });
    if (req.url === '/v1/models') return send(200, { models: [{ slug: 'gpt-a', display_name: 'GPT A', visibility: 'list' }, { slug: 'x', visibility: 'hide' }] });
    res.end(['data: {"type":"response.output_text.delta","delta":"Chào"}', 'data: {"type":"response.completed"}'].join('\n\n'));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const at = `http://127.0.0.1:${server.address().port}`;
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pisland-login-')), 'k.json');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  const crypt = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s).map((b) => b ^ 7), decryptString: (b) => Buffer.from(b).map((x) => x ^ 7).toString() };
  // what the browser would do
  const open = async (url) => {
    const q = Object.fromEntries(new URL(url).searchParams);
    seen.authorize.push(q);
    ({ nonce, code_challenge: challenge } = q);
    if (o.browser) return o.browser(q);
    const back = new URLSearchParams(o.back || { code: 'c1', state: q.state, ...(q.client_id === 'dynamic_agent_client' ? { client_id: 'oaiapp_1' } : {}) });
    setTimeout(() => fetch(`${q.redirect_uri}?${back}`).then((r) => r.text()).then((x) => { seen.page = x; }), 10);
  };
  const keys = new Keys(file, crypt);
  const login = new ChatGptLogin({ keys, open, issuer: at });
  return { seen, login, keys, file, ai: new CloudAi(keys, fetch, { chatgpt: at }, login) };
}

test('signs in, answers questions, and comes back as the same client', async (t) => {
  const f = await openAi(t);
  assert.deepEqual(await f.login.signIn(), { email: 'a@b.c', first: true });
  const [q] = f.seen.authorize;
  assert.equal(q.client_id, 'dynamic_agent_client');
  assert.equal(q.agent_name_hint, 'Pisland');
  assert.match(q.ext_agent_host_id, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.match(q.redirect_uri, /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
  assert.match(q.scope, /chatgpt\.tokens\.use\.direct/);
  assert.deepEqual([f.seen.token[0].client_id, f.seen.token[0].redirect_uri, f.seen.token[0].code], ['oaiapp_1', q.redirect_uri, 'c1']);
  assert.ok(!/access-1|refresh-1|a@b/.test(fs.readFileSync(f.file, 'utf8')));

  assert.deepEqual(await f.ai.models('chatgpt'), { models: [{ id: 'gpt-a', name: 'GPT A', vision: true }], first: { id: 'gpt-a', name: 'GPT A', vision: true } });
  let text = '';
  await f.ai.ask({ provider: 'chatgpt', model: 'gpt-a', messages: [{ role: 'user', content: 'x' }] }, (d) => { text += d.text; });
  assert.equal(text, 'Chào');
  assert.deepEqual(f.seen.asked.at(-1), ['/v1/responses', 'Bearer access-1']);

  assert.deepEqual(await f.login.signOut(), { told: true });
  assert.deepEqual(f.seen.revoked, [{ token: 'refresh-1', token_type_hint: 'refresh_token', client_id: 'oaiapp_1' }]);
  assert.equal(f.ai.ready('chatgpt'), false);
  await assert.rejects(f.ai.models('chatgpt'), /Chưa đăng nhập/);

  assert.equal((await f.login.signIn()).first, false);
  const back = f.seen.authorize[1];
  assert.deepEqual([back.client_id, back.ext_agent_host_id, back.login_hint, back.agent_name_hint], ['oaiapp_1', q.ext_agent_host_id, 'a@b.c', undefined]);
  await f.login.signIn({ other: true });
  assert.equal(f.seen.authorize[2].client_id, 'dynamic_agent_client');
});

test('renews the token once for everybody, and after it is refused', async (t) => {
  const o = {};
  const f = await openAi(t, o);
  await f.login.signIn();
  f.login.save({ expires: Date.now() + 1000 });
  assert.deepEqual(await Promise.all([f.login.token(), f.login.token(), f.login.token()]), ['access-2', 'access-2', 'access-2']);
  assert.equal(f.seen.token.length, 2);
  assert.equal(f.seen.token[1].refresh_token, 'refresh-1');
  assert.equal(await f.login.token(), 'access-2');
  assert.equal(f.login.record.refresh, 'refresh-2');

  o.refuse = 'access-2';
  assert.equal((await f.ai.models('chatgpt')).first.id, 'gpt-a');
  assert.equal(f.seen.asked.at(-1)[1], 'Bearer access-3');

  o.ended = true;
  await assert.rejects(f.login.token(true), /đã hết, hãy đăng nhập lại/);
  assert.equal(f.login.signedIn, false);
  assert.equal(f.login.email, 'a@b.c');
});

test('keeps the session when only the network fails', async (t) => {
  const f = await openAi(t);
  await f.login.signIn();
  f.login.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(f.login.token(true), /kiểm tra Internet/);
  assert.equal(f.login.signedIn, true);
  assert.deepEqual(await f.login.signOut(), { told: false });
});

test('trusts only a genuine reply', async (t) => {
  const refused = async (o, why) => {
    const f = await openAi(t, o);
    await assert.rejects(f.login.signIn(), why);
    assert.equal(f.login.signedIn, false);
    return f;
  };
  await refused({ forged: true }, /Không xác minh/);
  await refused({ claims: { nonce: 'other' } }, /Không xác minh/);
  await refused({ claims: { aud: 'other' } }, /Không xác minh/);
  await refused({ claims: { iss: 'https://evil.example' } }, /Không xác minh/);
  await refused({ claims: { exp: 1 } }, /Không xác minh/);
  await refused({ browser: (q) => { setTimeout(() => fetch(`${q.redirect_uri}?error=access_denied&state=${q.state}`), 10); } }, /từ chối/);

  // a page elsewhere calls the address with a wrong state: ignored, the real reply still counts
  const f = await openAi(t, { browser: async (q) => {
    const bad = await fetch(`${q.redirect_uri}?code=evil&client_id=evil&state=wrong`);
    assert.equal(bad.status, 404);
    setTimeout(() => fetch(`${q.redirect_uri}?code=c1&client_id=oaiapp_1&state=${q.state}`), 10);
  } });
  await f.login.signIn();
  assert.equal(f.seen.token[0].code, 'c1');

  const cancelled = await openAi(t, { browser: () => {} });
  const waiting = assert.rejects(cancelled.login.signIn(), /Đã huỷ/);
  await new Promise((r) => setTimeout(r, 100));
  cancelled.login.cancel();
  await waiting;
});

test('asks for the plan permission again after it was refused, and names the limit', async (t) => {
  const o = { scope: 'openid email' };
  const f = await openAi(t, o);
  await assert.rejects(f.login.signIn(), /chưa cho phép/);
  delete o.scope;
  await f.login.signIn();
  assert.deepEqual([f.seen.authorize[1].client_id, f.seen.authorize[1].prompt], ['oaiapp_1', 'consent']);
  o.limit = true;
  await assert.rejects(f.ai.ask({ provider: 'chatgpt', model: 'm', messages: [{ role: 'user', content: 'x' }] }, () => {}), /hết hạn mức/);
  // another account than the one this client belongs to
  o.claims = { sub: 'user-2' };
  await assert.rejects(f.login.signIn(), /tài khoản ChatGPT khác/);
});
