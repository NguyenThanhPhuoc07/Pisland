'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const WebSocket = require('ws');
const { AppStore } = require('../src/main/store');
const { TransferServer } = require('../src/main/server');
const { sanitizeFileName } = require('../src/main/util');

const SRC = path.join(__dirname, '..', 'src');

function request(port, opts, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, ...opts }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function openWs(port, query) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?${new URLSearchParams(query)}`);
  const inbox = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    const i = waiters.findIndex((w) => w.type === m.type);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m); else inbox.push(m);
  });
  ws.next = (type) => {
    const i = inbox.findIndex((m) => m.type === type);
    if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      waiters.push({ type, resolve });
      setTimeout(() => reject(new Error(`timeout waiting for ${type}`)), 3000);
    });
  };
  return ws;
}

const once = (emitter, ev) => new Promise((r) => emitter.once(ev, r));

test('pair, upload, offer, download, range, text, auth', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sendfile-test-'));
  const saveDir = path.join(tmp, 'inbox');
  const store = new AppStore(path.join(tmp, 'data'), saveDir, 'TestPC');
  const server = new TransferServer({ store, webDir: path.join(SRC, 'web'), sharedDir: path.join(SRC, 'shared') });
  const port = await server.start(0);
  t.after(() => { server.stop(); store.flush(); fs.rmSync(tmp, { recursive: true, force: true }); });

  // --- static files, no traversal
  const page = await request(port, { path: '/' });
  assert.equal(page.status, 200);
  assert.match(page.body.toString(), /Pisland/);
  assert.equal((await request(port, { path: '/shared/icons.js' })).status, 200);
  assert.equal((await request(port, { path: '/..%2Fmain%2Fmain.js' })).status, 404);
  assert.equal((await request(port, { path: '/shared/../main/main.js' })).status, 404);

  // --- a wrong token is refused
  const bad = openWs(port, { t: 'nope', n: 'Evil' });
  assert.equal((await bad.next('need-pair')).type, 'need-pair');

  // --- pairing
  const firstToken = server.token;
  const pairReq = once(server, 'pair-request');
  const ws = openWs(port, { t: firstToken, n: 'Test Phone' });
  await ws.next('pending');
  const reqInfo = await pairReq;
  assert.equal(reqInfo.name, 'Test Phone');
  server.respondPair(reqInfo.id, true);
  const approved = await ws.next('approved');
  const hello = await ws.next('hello');
  assert.equal(hello.pcName, 'TestPC');
  assert.ok(server.isOnline(approved.deviceId));
  assert.notEqual(server.token, firstToken, 'token rotates after pairing');

  // the used token cannot pair a second phone
  const reuse = openWs(port, { t: firstToken, n: 'Second' });
  await reuse.next('need-pair');

  // --- upload from phone
  const data = crypto.randomBytes(3 * 1024 * 1024 + 17);
  const received = once(server, 'notify');
  const up = await request(port, {
    method: 'PUT',
    path: '/api/upload',
    headers: {
      'X-Device-Id': approved.deviceId,
      'X-Device-Key': approved.key,
      'X-File-Name': encodeURIComponent('../../ảnh đẹp.jpg'),
      'Content-Length': data.length,
    },
  }, data);
  assert.equal(up.status, 200);
  const note = await received;
  assert.equal(note.kind, 'received');
  assert.equal(path.dirname(note.entry.path), saveDir, 'saved inside the save folder');
  assert.equal(path.basename(note.entry.path), 'ảnh đẹp.jpg');
  assert.ok(fs.readFileSync(note.entry.path).equals(data));
  assert.equal(fs.readdirSync(saveDir).filter((f) => f.endsWith('.part')).length, 0);

  // same name again gets a unique name
  const up2 = await request(port, {
    method: 'PUT', path: '/api/upload',
    headers: { 'X-Device-Id': approved.deviceId, 'X-Device-Key': approved.key, 'X-File-Name': encodeURIComponent('ảnh đẹp.jpg'), 'Content-Length': 3 },
  }, Buffer.from('abc'));
  assert.equal(JSON.parse(up2.body).name, 'ảnh đẹp (1).jpg');

  // wrong key is rejected
  const denied = await request(port, {
    method: 'PUT', path: '/api/upload',
    headers: { 'X-Device-Id': approved.deviceId, 'X-Device-Key': 'wrong', 'X-File-Name': 'x.txt', 'Content-Length': 3 },
  }, Buffer.from('abc'));
  assert.equal(denied.status, 401);

  // --- PC sends a file to the phone
  const outFile = path.join(tmp, 'video.mp4');
  const outData = crypto.randomBytes(2 * 1024 * 1024 + 5);
  fs.writeFileSync(outFile, outData);
  await server.sendFiles([outFile], [approved.deviceId]);
  const offer = await ws.next('offer');
  assert.equal(offer.items.length, 1);
  const item = offer.items[0];
  assert.equal(item.media, 'video');
  const q = `d=${approved.deviceId}&k=${encodeURIComponent(approved.key)}`;

  const range = await request(port, { path: `/api/file/${item.id}?${q}`, headers: { Range: 'bytes=100-199' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers['content-range'], `bytes 100-199/${outData.length}`);
  assert.ok(range.body.equals(outData.subarray(100, 200)));

  const delivered = once(server, 'notify');
  const dl = await request(port, { path: `/api/file/${item.id}?${q}&dl=1` });
  assert.equal(dl.status, 200);
  assert.match(dl.headers['content-disposition'], /^attachment; filename="video.mp4"/);
  assert.ok(dl.body.equals(outData));
  assert.equal((await delivered).kind, 'delivered');
  assert.equal((await ws.next('status')).status, 'done');
  assert.equal(store.getHistory(item.id).status, 'done');

  // another key cannot read it
  assert.equal((await request(port, { path: `/api/file/${item.id}?d=${approved.deviceId}&k=bad` })).status, 401);

  // --- text both ways
  const textNote = once(server, 'notify');
  ws.send(JSON.stringify({ type: 'text', text: 'https://example.com' }));
  const tn = await textNote;
  assert.equal(tn.kind, 'text');
  assert.equal(tn.entry.text, 'https://example.com');
  server.sendText('xin chào', []);
  const textOffer = await ws.next('offer');
  assert.equal(textOffer.items[0].text, 'xin chào');

  // --- reconnect with saved credentials gets the backlog
  const ws2 = openWs(port, { d: approved.deviceId, k: approved.key });
  const hello2 = await ws2.next('hello');
  assert.ok(hello2.items.some((i) => i.id === item.id));

  // --- revoke
  server.revokeDevice(approved.deviceId);
  await ws.next('revoked');
  const ws3 = openWs(port, { d: approved.deviceId, k: approved.key });
  await ws3.next('forgotten');

  for (const s of [bad, ws, reuse, ws2, ws3]) s.terminate();
});

test('sanitizeFileName', () => {
  assert.equal(sanitizeFileName('../../a.txt'), 'a.txt');
  assert.equal(sanitizeFileName('C:\\Windows\\x.exe'), 'x.exe');
  assert.equal(sanitizeFileName('a<b>:c?.txt'), 'a_b__c_.txt');
  assert.equal(sanitizeFileName('CON.txt'), '_CON.txt');
  assert.equal(sanitizeFileName('name. . '), 'name');
  assert.equal(sanitizeFileName(''), 'file');
  assert.ok(sanitizeFileName('x'.repeat(400) + '.jpg').endsWith('.jpg'));
});

test('pairing with the 6-digit code', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sendfile-otp-'));
  const store = new AppStore(path.join(tmp, 'data'), path.join(tmp, 'inbox'), 'TestPC');
  const server = new TransferServer({ store, webDir: path.join(SRC, 'web'), sharedDir: path.join(SRC, 'shared') });
  const port = await server.start(0);
  t.after(() => { server.stop(); store.flush(); fs.rmSync(tmp, { recursive: true, force: true }); });

  const code = server.snapshot().otp.code;
  assert.match(code, /^\d{6}$/);
  const wrongCode = code === '000000' ? '111111' : '000000';

  // wrong code is refused and nothing gets paired
  const bad = openWs(port, { otp: wrongCode, n: 'Guesser' });
  await bad.next('otp-wrong');
  assert.equal(store.deviceList().length, 0);

  // right code pairs immediately (no approval click) and the code is replaced
  const paired = once(server, 'notify');
  const ws = openWs(port, { otp: code, n: 'Code Phone' });
  const approved = await ws.next('approved');
  const hello = await ws.next('hello');
  assert.equal(hello.deviceName, 'Code Phone');
  assert.deepEqual(await paired, { kind: 'paired', name: 'Code Phone', via: 'otp' });
  assert.equal(store.deviceList().length, 1);
  assert.notEqual(server.snapshot().otp.code, code, 'code rotates after use');

  // the used code no longer works
  const reuse = openWs(port, { otp: code, n: 'Second' });
  await reuse.next('otp-wrong');

  // saved credentials keep working afterwards
  const again = openWs(port, { d: approved.deviceId, k: approved.key });
  await again.next('hello');

  // brute force: after 5 misses from one address (2 so far) it is locked, even with the right code
  for (let i = 0; i < 2; i++) {
    const s = openWs(port, { otp: wrongCode, n: 'x' });
    await s.next('otp-wrong');
    s.terminate();
  }
  const fifth = openWs(port, { otp: wrongCode, n: 'x' });
  await fifth.next('otp-locked');
  const locked = openWs(port, { otp: server.snapshot().otp.code, n: 'x' });
  await locked.next('otp-locked');
  assert.equal(store.deviceList().length, 1);

  // the code is not a 6-digit number → refused without crashing
  const junk = openWs(port, { otp: 'abc', n: 'x' });
  await junk.next('otp-locked');

  for (const s of [bad, ws, reuse, again, fifth, locked, junk]) s.terminate();
});
