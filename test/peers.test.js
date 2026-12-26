'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { AppStore } = require('../src/main/store');
const { TransferServer } = require('../src/main/server');
const { parseAddress, proofOf } = require('../src/main/peers');

const SRC = path.join(__dirname, '..', 'src');

async function until(check, what, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await new Promise((r) => { setTimeout(r, 15); });
  }
}

/** One Pisland with its own data folder. `again()` starts it once more with the same data, like after a restart. */
async function pc(t, name, peers, port = 0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pisland-${name}-`));
  const p = { name, dir, notes: [] };
  p.start = async (onPort) => {
    p.store = new AppStore(path.join(dir, 'data'), path.join(dir, 'inbox'), name);
    p.server = new TransferServer({ store: p.store, webDir: path.join(SRC, 'web'), sharedDir: path.join(SRC, 'shared'), peers });
    p.server.on('notify', (n) => p.notes.push(n));
    p.port = await p.server.start(onPort);
  };
  p.stop = () => { p.server.stop(); p.server.http.closeAllConnections(); p.store.flush(); };
  p.file = (n, data) => { const f = path.join(dir, n); fs.writeFileSync(f, data); return f; };
  p.inbox = (n) => path.join(dir, 'inbox', n);
  p.device = () => p.server.snapshot().devices[0];
  p.note = (kind) => until(() => p.notes.find((n) => n.kind === kind), `${name} ${kind}`);
  await p.start(port);
  t.after(() => { p.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  return p;
}

const pair = (from, to) => from.server.peers.pair(`127.0.0.1:${to.port}`, to.server.otp.code);
const same = (file, data) => fs.existsSync(file) && fs.readFileSync(file).equals(data);

test('two PCs: pair, files and texts both ways', async (t) => {
  const a = await pc(t, 'MayA');
  const b = await pc(t, 'MayB');

  const wrong = a.server.otp.code === '000000' ? '111111' : '000000';
  assert.match((await b.server.peers.pair(`127.0.0.1:${a.port}`, wrong)).error, /Mã không đúng/);
  assert.match((await b.server.peers.pair(`127.0.0.1:${b.port}`, b.server.otp.code)).error, /chính máy này/);
  assert.equal(b.store.deviceList().length + a.store.deviceList().length, 0);

  assert.deepEqual(await pair(b, a), { ok: true, name: 'MayA' });
  await until(() => a.device() && a.device().online, 'online on A');
  assert.equal(b.device().online, true);
  assert.deepEqual([a.device().name, a.device().kind, b.device().name, b.device().kind], ['MayB', 'pc', 'MayA', 'pc']);
  assert.ok(!JSON.stringify(b.server.snapshot()).includes(b.store.deviceList()[0].link.key), 'the key stays out of the windows');

  // A -> B arrives by itself, B -> A too, several at once and an empty one
  const big = crypto.randomBytes(5 * 1024 * 1024 + 3);
  const small = Buffer.from('xin chào');
  await a.server.sendFiles([a.file('ảnh lớn.jpg', big), a.file('nhỏ.txt', small), a.file('rỗng.txt', '')], []);
  await until(() => same(b.inbox('ảnh lớn.jpg'), big) && same(b.inbox('nhỏ.txt'), small) && same(b.inbox('rỗng.txt'), Buffer.alloc(0)), 'A to B');
  await until(() => a.store.historyList().every((h) => h.status === 'done'), 'A knows');
  await b.server.sendFiles([b.file('từ B.bin', big), b.file('b2.txt', small), b.file('b0.txt', '')], [b.device().id]);
  await until(() => same(a.inbox('từ B.bin'), big) && same(a.inbox('b2.txt'), small) && same(a.inbox('b0.txt'), Buffer.alloc(0)), 'B to A');
  await until(() => b.store.historyList().every((h) => h.status === 'done'), 'B knows');
  assert.equal(b.notes.filter((n) => n.kind === 'received').length, 3);
  assert.equal((await b.note('delivered')).entry.name, 'từ B.bin');

  a.server.sendText('chữ từ A', []);
  b.server.sendText('chữ từ B', []);
  assert.equal((await b.note('text')).entry.text, 'chữ từ A');
  assert.equal((await a.note('text')).entry.text, 'chữ từ B');

  // a new name shows on the other side
  a.store.setSetting('pcName', 'Máy bàn'); a.server.renamed();
  b.store.setSetting('pcName', 'Laptop'); b.server.renamed();
  await until(() => a.device().name === 'Laptop' && b.device().name === 'Máy bàn', 'names');

  // a file that is gone does not stop the next one
  const gone = b.file('mất.txt', 'x');
  await b.server.sendFiles([gone, b.file('còn.txt', small)], []);
  fs.rmSync(gone);
  await until(() => same(a.inbox('còn.txt'), small), 'the next file');

  assert.equal(a.notes.concat(b.notes).filter((n) => n.kind === 'error' && !n.message.includes('mất.txt')).length, 0);
});

test('two PCs: sent while apart arrives once after reconnecting, also at a new port', async (t) => {
  const a = await pc(t, 'MayA');
  const b = await pc(t, 'MayB');
  await pair(b, a);
  await until(() => a.device() && a.device().online, 'online');
  await a.server.sendFiles([a.file('trước.txt', '1')], []);
  a.server.sendText('trước', []);
  await until(() => fs.existsSync(b.inbox('trước.txt')) && b.notes.some((n) => n.kind === 'text'), 'first');
  const [idA, idB] = [a.device().id, b.device().id];

  a.stop();
  await until(() => !b.device().online, 'B sees A leave');
  await b.server.sendFiles([b.file('chờ B.txt', 'b')], [idB]);
  b.server.sendText('chờ B', [idB]);
  assert.equal(b.store.historyList().filter((h) => h.status === 'waiting').length, 2);

  await a.start(a.port);
  await until(() => a.device().online, 'A is back');
  await until(() => same(a.inbox('chờ B.txt'), Buffer.from('b')) && a.notes.some((n) => n.kind === 'text'), 'waiting things');

  b.stop();
  await until(() => !a.device().online, 'A sees B leave');
  await a.server.sendFiles([a.file('chờ A.txt', 'a')], [idA]);
  const texts = b.notes.filter((n) => n.kind === 'text').length;
  await b.start(0);
  await until(() => same(b.inbox('chờ A.txt'), Buffer.from('a')), 'A to B after a restart');
  await new Promise((r) => { setTimeout(r, 200); });
  assert.equal(fs.existsSync(b.inbox('trước (1).txt')), false, 'nothing arrives twice');
  assert.equal(b.notes.filter((n) => n.kind === 'text').length, texts);

  // the other PC is found at its new address, and it says who it is
  a.stop();
  await until(() => !b.device().online, 'gone again');
  await a.start(0);
  b.server.peers.finder.found.set(a.store.s.pcId, { id: a.store.s.pcId, name: 'MayA', host: '127.0.0.1', port: a.port, at: Date.now() });
  await until(() => b.device().online, 'new port');
  assert.equal(b.store.deviceList()[0].link.port, a.port);
});

test('two PCs: unpairing on either side, and pairing the other way round', async (t) => {
  const a = await pc(t, 'MayA');
  const b = await pc(t, 'MayB');
  await pair(b, a);
  await until(() => a.device() && a.device().online, 'online');
  a.server.revokeDevice(a.device().id);
  await b.note('unpaired');
  assert.equal(b.store.deviceList().length, 0);

  await pair(b, a);
  await until(() => a.device() && a.device().online, 'online again');
  b.server.revokeDevice(b.device().id);
  await until(() => !a.store.deviceList().length, 'A forgets too');

  // paired from both sides: one entry each, still connected
  await pair(b, a);
  await until(() => a.device() && a.device().online, 'online third');
  assert.equal((await pair(a, b)).ok, true);
  await until(() => a.store.deviceList().length === 1 && b.store.deviceList().length === 1 && a.device().online && b.device().online, 'one entry each');
  await new Promise((r) => { setTimeout(r, 200); });
  assert.deepEqual([a.store.deviceList().length, b.store.deviceList().length], [1, 1]);

  // unpaired while the other one was off
  a.stop();
  b.server.revokeDevice(b.device().id);
  await a.start(0);
  a.store.updateDevice(a.device().id, { link: { ...a.store.deviceList()[0].link, port: b.port } });
  await until(() => !a.store.deviceList().length, 'A learns it later');
});

test('the key is only sent to the PC it belongs to', async (t) => {
  const a = await pc(t, 'MayA');
  const b = await pc(t, 'MayB');
  await pair(b, a);
  const { link } = b.store.deviceList()[0];
  a.stop();
  await until(() => !b.device().online, 'gone');

  // someone else answers at that address: passes the question on to the real PC, which signs its own address
  await a.start(0);
  const asked = [];
  const fake = http.createServer((req, res) => {
    asked.push(req.url);
    http.get(`http://127.0.0.1:${a.port}${req.url}`, (r) => { res.writeHead(r.statusCode); r.pipe(res); });
  });
  fake.on('upgrade', (req, s) => { asked.push(req.url); s.destroy(); });
  await new Promise((r) => { fake.listen(0, r); });
  t.after(() => fake.close());
  b.store.updateDevice(b.device().id, { link: { ...link, port: fake.address().port } });
  await until(() => asked.length >= 2, 'the fake is asked');
  assert.equal(b.device().online, false);
  assert.ok(asked.every((u) => u.startsWith('/api/proof') && !u.includes(link.key)));

  // another Pisland at the old address knows nothing about it: the pairing stays
  const c = await pc(t, 'MayC');
  b.store.updateDevice(b.device().id, { link: { ...link, port: c.port } });
  await until(() => b.server.peers.links.get(b.device().id).tries >= 4, 'asked MayC', 15000);
  assert.equal(b.store.deviceList().length, 1);
});

test('finding PCs on the network', async (t) => {
  const net = { port: 47123, targets: ['127.255.255.255', '127.0.0.1'] };
  const a = await pc(t, 'MayA', net);
  const b = await pc(t, 'MayB', net);
  await until(() => { b.server.peers.finder.ask(); a.server.peers.finder.ask(); return a.server.snapshot().nearby.length && b.server.snapshot().nearby.length; }, 'each other');
  const [near] = b.server.snapshot().nearby;
  assert.deepEqual([near.name, near.port], ['MayA', a.port]);
  assert.equal((await b.server.peers.pair(near.id, a.server.otp.code)).ok, true);
  assert.equal(b.server.snapshot().nearby.length, 0, 'paired PCs leave the list');
});

test('addresses and proofs', () => {
  assert.deepEqual(parseAddress('192.168.1.5'), { host: '192.168.1.5', port: 8765 });
  assert.deepEqual(parseAddress(' http://192.168.1.5:8766/ '), { host: '192.168.1.5', port: 8766 });
  assert.deepEqual(parseAddress('may-ban:80'), { host: 'may-ban', port: 80 });
  assert.equal(parseAddress(''), null);
  assert.equal(parseAddress('a b'), null);
  assert.notEqual(proofOf('ab', 'c', '1.1.1.1', 1), proofOf('ab', 'c', '1.1.1.2', 1));
});
