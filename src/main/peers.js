'use strict';
const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const os = require('os');
const { EventEmitter } = require('events');
const { pipeline } = require('stream');
const WebSocket = require('ws');
const {
  cleanName, randomToken, hashKey, safeEqualHex,
} = require('./util');

const FRESH_MS = 10_000; // a PC that has not answered for this long leaves the list
const RETRY_MAX_MS = 15_000;
const SILENT_MS = 70_000; // the other PC pings every 25 s
const IDLE_MS = 60_000;
const TRIES = 3;
const SEEN_LIMIT = 1000;
const ID = /^[\w-]{6,40}$/;

/**
 * Finds other PCs running Pisland on this network with small UDP broadcasts. A question also says who
 * asks, so a PC that has just started is noticed by the ones waiting for it.
 * Emits 'found' (a PC answered or asked) and 'change' (the list is different).
 */
class Finder extends EventEmitter {
  constructor({ port, me, targets }) {
    super();
    this.port = port;
    this.me = me;
    this.targets = targets;
    this.found = new Map(); // id -> { id, name, host, port, at }
  }

  start() {
    if (!this.port) return;
    const open = (port) => {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: !!port });
      s.on('message', (raw, from) => this.onMessage(s, raw, from));
      s.on('error', (err) => { console.error('[finder]', err.message); try { s.close(); } catch { /* closed */ } });
      s.bind(port, () => { s.setBroadcast(true); if (!port) this.ask(); });
      s.unref();
      return s;
    };
    this.listener = open(this.port);
    this.asker = open(0); // its own port, so answers come back even where the firewall blocks the shared one
  }

  stop() {
    for (const s of [this.listener, this.asker]) { try { if (s) s.close(); } catch { /* closed */ } }
    this.listener = null;
    this.asker = null;
  }

  onMessage(socket, raw, from) {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!m || m.pisland !== 1 || !ID.test(m.id) || !Number.isInteger(m.port) || m.port < 1 || m.port > 65535) return;
    const me = this.me();
    if (m.id === me.id) return;
    if (m.ask) socket.send(JSON.stringify({ pisland: 1, ...me }), from.port, from.address, () => {});
    const old = this.found.get(m.id);
    if (!old && this.found.size >= 50) return;
    const pc = { id: m.id, name: cleanName(m.name, 'Máy tính'), host: from.address, port: m.port, at: Date.now() };
    this.found.set(pc.id, pc);
    if (!old || old.name !== pc.name || old.host !== pc.host || old.port !== pc.port) this.emit('change');
    this.emit('found', pc);
  }

  ask() {
    if (!this.asker) return;
    let gone = false;
    for (const [id, pc] of this.found) if (Date.now() - pc.at > FRESH_MS) { this.found.delete(id); gone = true; }
    if (gone) this.emit('change');
    const msg = JSON.stringify({ pisland: 1, ask: 1, ...this.me() });
    for (const host of this.targets || broadcasts()) {
      try { this.asker.send(msg, this.port, host, () => {}); } catch { /* not bound yet, or closed */ }
    }
  }
}

function broadcasts() {
  const out = new Set(['255.255.255.255']);
  for (const a of Object.values(os.networkInterfaces()).flat()) {
    if (a.family !== 'IPv4' || a.internal) continue;
    const mask = a.netmask.split('.').map(Number);
    out.add(a.address.split('.').map((n, i) => (Number(n) | (~mask[i] & 255))).join('.'));
  }
  return [...out];
}

/** "192.168.1.5", "192.168.1.5:8766" or a whole address copied from the other PC. */
function parseAddress(text, defaultPort = 8765) {
  const s = String(text || '').trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`);
    if (!u.hostname) return null;
    const given = /^(?:https?:\/\/)?[^/?#]*:(\d+)(?:[/?#]|$)/i.exec(s);
    return { host: u.hostname, port: given ? Number(given[1]) : defaultPort };
  } catch { return null; }
}

/** What a PC answers to show it knows the pairing key, without sending the key. Bound to the address it was asked on. */
function proofOf(keyHash, challenge, address, port) {
  return crypto.createHmac('sha256', Buffer.from(keyHash, 'hex'))
    .update(`pisland-proof|${challenge}|${String(address).replace(/^::ffff:/, '')}|${port}`).digest('hex');
}

const LAST = new Set(['hello', 'forgotten', 'revoked', 'need-pair', 'otp-wrong', 'otp-locked', 'self', 'busy']);

/** Opens the socket and waits for the answer that settles it. Resolves { type, ws, approved, hello } or { type: 'off' }. */
function openSocket({ host, port }, query) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://${host}:${port}/ws?${new URLSearchParams(query)}`, { handshakeTimeout: 6000, perMessageDeflate: false });
    let approved = null;
    let settled = false;
    ws.early = []; // messages between the answer and the moment a Link takes over
    const settle = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ws, approved, ...r });
      if (r.type !== 'hello') ws.terminate();
    };
    const timer = setTimeout(() => settle({ type: 'off' }), 9000);
    ws.on('error', () => settle({ type: 'off' }));
    ws.on('close', () => settle({ type: 'off' }));
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (settled) { if (ws.sink) ws.sink(m); else ws.early.push(m); } else if (m.type === 'approved') approved = m;
      else if (LAST.has(m.type)) settle({ type: m.type, hello: m });
    });
  });
}

/** The connection to one paired PC that this PC opened: downloads what it offers, uploads what is sent to it. */
class Link {
  constructor(peers, id) {
    this.peers = peers;
    this.server = peers.server;
    this.store = peers.server.store;
    this.id = id;
    this.ws = null;
    this.tries = 0;
    this.lastTry = 0;
    this.queue = { in: [], out: [] };
    this.active = { in: null, out: null };
  }

  get dev() { return this.store.getDevice(this.id); }

  get key() { return this.peers.open(this.dev.link.key); }

  // ---------- connection ----------

  async connect() {
    if (this.stopped || this.ws || this.connecting || !this.dev) return;
    clearTimeout(this.timer);
    this.connecting = true;
    this.lastTry = Date.now();
    const { pcId, link } = this.dev;
    const at = [{ host: link.host, port: link.port }];
    const near = pcId && this.peers.finder.found.get(pcId);
    if (near && (near.host !== link.host || near.port !== link.port)) at.unshift(near);
    let done = false;
    for (const a of at) {
      done = await this.dial(a).catch((err) => { console.error('[link]', err.message); return false; });
      if (done || this.stopped) break;
    }
    this.connecting = false;
    if (done || this.stopped) return;
    this.peers.finder.ask(); // it may have a new address
    this.later();
  }

  later() {
    clearTimeout(this.timer);
    if (this.stopped) return;
    this.timer = setTimeout(() => this.connect(), Math.min(RETRY_MAX_MS, 2000 * ++this.tries));
  }

  /** True when settled: connected, or found to be unpaired. The key only goes to a PC that proved it knows it. */
  async dial(at) {
    const { pcId, link } = this.dev;
    const { key } = this;
    if (!key) return false;
    if (pcId) {
      const answer = await this.prove(at, link.deviceId, key);
      if (answer === 'gone') { this.peers.unpaired(this.id); return true; }
      if (!answer) return false;
      at = answer;
    }
    const r = await openSocket(at, { d: link.deviceId, k: key });
    if (this.stopped || !this.dev) { r.ws.terminate(); return true; }
    if (r.type === 'forgotten' || r.type === 'revoked') { this.peers.unpaired(this.id); return true; }
    if (r.type !== 'hello') return false;
    this.adopt(r.ws, at, r.hello);
    return true;
  }

  prove(at, deviceId, key) {
    const challenge = randomToken(24);
    return new Promise((resolve) => {
      const req = http.get({
        host: at.host, port: at.port, agent: false, timeout: 4000, path: `/api/proof?${new URLSearchParams({ d: deviceId, c: challenge })}`,
      }, (res) => {
        const { remoteAddress: host, remotePort: port } = res.socket;
        let body = '';
        res.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
        res.on('error', () => resolve(null));
        res.on('end', () => {
          let m = {};
          try { m = JSON.parse(body) || {}; } catch { /* not Pisland */ }
          if (res.statusCode === 404 && m.pcId === this.dev?.pcId) resolve('gone');
          else resolve(safeEqualHex(m.proof, proofOf(hashKey(key), challenge, host, port)) ? { host, port } : null);
        });
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(null));
      req.on('close', () => resolve(null));
    });
  }

  adopt(ws, at, hello) {
    this.ws = ws;
    this.tries = 0;
    const { link } = this.dev;
    this.store.updateDevice(this.id, {
      name: cleanName(hello.pcName, this.dev.name), lastSeen: Date.now(), link: { ...link, host: at.host, port: at.port },
    });
    const alive = () => {
      clearTimeout(this.silent);
      this.silent = setTimeout(() => ws.terminate(), SILENT_MS);
    };
    alive();
    ws.on('ping', alive);
    ws.on('close', () => {
      clearTimeout(this.silent);
      if (this.ws !== ws) return;
      this.ws = null;
      this.queue = { in: [], out: [] }; // both lists are rebuilt on the next connection
      if (this.dev) this.store.updateDevice(this.id, { lastSeen: Date.now() });
      this.server.emit('change');
      this.later();
    });
    ws.sink = (m) => this.onMessage(m);
    this.say({ type: 'rename', name: this.store.s.pcName });
    this.server.emit('change');
    this.take(hello.items);
    for (const m of ws.early.splice(0)) this.onMessage(m);
    this.flush();
  }

  get online() { return !!this.ws && this.ws.readyState === WebSocket.OPEN; }

  say(msg) {
    if (!this.online) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.silent);
    this.queue = { in: [], out: [] };
    const { ws } = this;
    this.ws = null;
    if (ws) { ws.close(); setTimeout(() => ws.terminate(), 1000).unref(); }
  }

  onMessage(m) {
    if (this.stopped || !this.dev) return;
    if (m.type === 'offer') this.take(m.items);
    else if (m.type === 'name') {
      this.store.updateDevice(this.id, { name: cleanName(m.name, this.dev.name) });
      this.server.emit('change');
    } else if (m.type === 'revoked') this.peers.unpaired(this.id);
  }

  // ---------- from the other PC ----------

  saw(remoteId) {
    const { link } = this.dev;
    this.store.updateDevice(this.id, { link: { ...link, seen: [...link.seen, remoteId].slice(-SEEN_LIMIT) } });
  }

  /** Items the other PC sent. Texts are here at once, files are fetched one after another. */
  take(items) {
    const list = (Array.isArray(items) ? items : []).filter((i) => i && ID.test(i.id) && !this.dev.link.seen.includes(i.id));
    for (const it of list.sort((a, b) => a.time - b.time)) {
      if (it.kind === 'text' && typeof it.text === 'string') {
        this.saw(it.id);
        this.server.addText(this.dev, it.text);
      } else if (it.kind === 'file') this.add('in', { id: it.id, name: String(it.name || 'file') });
    }
  }

  add(way, job) {
    if ((this.active[way] && this.active[way].id === job.id) || this.queue[way].some((j) => j.id === job.id)) return;
    this.queue[way].push({ ...job, fails: 0 });
    this.pump(way);
  }

  async pump(way) {
    if (this.active[way] || !this.online) return;
    const job = this.queue[way].shift();
    if (!job) return;
    this.active[way] = job;
    let again = false;
    try { await (way === 'in' ? this.download(job) : this.upload(job)); } catch (err) {
      if (this.online && !err.final) {
        if (++job.fails < TRIES) again = true;
        else {
          if (way === 'out') { this.store.updateHistory(job.id, { status: 'error' }); this.server.emit('history'); }
          this.server.emit('notify', { kind: 'error', title: way === 'in' ? 'Không nhận được file' : '', message: `${job.name}: ${err.message}` });
        }
      }
    }
    this.active[way] = null;
    if (again) {
      await new Promise((r) => { setTimeout(r, 1000 * job.fails); });
      const listed = [this.active[way], ...this.queue[way]].some((j) => j && j.id === job.id); // again, after a reconnect
      if (this.online && !listed) this.queue[way].unshift(job);
    }
    this.pump(way);
  }

  request(opts) {
    const { host, port } = this.dev.link;
    const req = http.request({ host, port, agent: false, timeout: IDLE_MS, ...opts });
    req.on('timeout', () => req.destroy(new Error('mất kết nối')));
    return req;
  }

  async download(job) {
    const { link } = this.dev;
    const q = new URLSearchParams({ d: link.deviceId, k: this.key, dl: '1' });
    const res = await new Promise((resolve, reject) => {
      const req = this.request({ path: `/api/file/${encodeURIComponent(job.id)}?${q}` });
      req.on('response', resolve);
      req.on('error', reject);
      req.end();
    });
    if (res.statusCode !== 200) {
      res.resume();
      if (res.statusCode === 401) throw Object.assign(new Error('đã ngắt ghép nối'), { final: true });
      if (res.statusCode !== 404 && res.statusCode !== 410) throw new Error('máy kia báo lỗi');
      this.saw(job.id);
      this.server.emit('notify', { kind: 'error', title: 'Không nhận được file', message: `${job.name} không còn trên ${this.dev.name}` });
      return;
    }
    await this.server.receive(res, this.dev, job.name, Number(res.headers['content-length']));
    if (this.dev) this.saw(job.id);
  }

  // ---------- to the other PC ----------

  /** Sends everything still waiting for this PC, oldest first. */
  flush() {
    if (!this.online) return;
    for (const h of this.server.waiting(this.id)) {
      if (h.kind === 'file') this.add('out', { id: h.id, name: h.name });
      else if (this.say({ type: 'text', text: h.text })) this.store.updateHistory(h.id, { status: 'done' });
    }
    this.server.emit('history');
  }

  async upload(job) {
    const h = this.store.getHistory(job.id);
    if (!h) return; // removed from the history meanwhile
    let st;
    try { st = await fs.promises.stat(h.path); } catch { st = null; }
    if (!st || !st.isFile()) {
      job.fails = TRIES;
      throw new Error('file không còn trên máy này');
    }
    const t = this.server.addTransfer({
      id: randomToken(8), direction: 'out', deviceId: this.id, deviceName: this.dev.name, name: h.name, size: st.size, bytes: 0,
    });
    try {
      const status = await new Promise((resolve, reject) => {
        const req = this.request({
          method: 'PUT',
          path: '/api/upload',
          headers: {
            'X-Device-Id': this.dev.link.deviceId,
            'X-Device-Key': this.key,
            'X-File-Name': encodeURIComponent(h.name),
            'Content-Type': 'application/octet-stream',
            'Content-Length': st.size,
          },
        });
        req.on('error', reject);
        req.on('close', () => reject(new Error('mất kết nối')));
        req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
        if (!st.size) { req.end(); return; }
        const src = fs.createReadStream(h.path, { end: st.size - 1 });
        src.on('data', (c) => { t.bytes += c.length; });
        pipeline(src, req, (err) => { if (err) reject(err); });
      });
      if (status === 401) throw Object.assign(new Error('đã ngắt ghép nối'), { final: true });
      if (status !== 200) throw new Error('máy kia không lưu được');
    } finally { this.server.endTransfer(t.id); }
    this.store.updateHistory(h.id, { status: 'done' });
    this.server.emit('history');
    this.server.emit('notify', { kind: 'delivered', entry: h });
  }
}

/** Other PCs: finding them, pairing with their 6-digit code, and one Link per PC that this one paired with. */
class Peers {
  /** `crypt` is Electron's safeStorage (none in tests); `port` the UDP port for finding PCs, none = off. */
  constructor(server, { port, targets, crypt } = {}) {
    this.server = server;
    this.store = server.store;
    this.crypt = crypt;
    this.links = new Map();
    this.finder = new Finder({
      port, targets, me: () => ({ id: this.store.s.pcId, name: this.store.s.pcName, port: server.port }),
    });
    this.finder.on('change', () => server.emit('change'));
    this.finder.on('found', (pc) => {
      for (const link of this.links.values()) {
        if (!link.ws && link.dev && link.dev.pcId === pc.id && Date.now() - link.lastTry > 3000) link.connect();
      }
    });
  }

  start() {
    this.finder.start();
    for (const d of this.store.deviceList()) if (d.link) this.link(d.id).connect();
  }

  stop() {
    this.finder.stop();
    for (const l of this.links.values()) l.stop();
    this.links.clear();
  }

  seal(key) { return this.crypt ? this.crypt.encryptString(key).toString('base64') : key; }

  open(sealed) {
    if (!this.crypt) return sealed;
    try { return this.crypt.decryptString(Buffer.from(sealed, 'base64')); } catch { return ''; } // copied from another PC
  }

  link(id) {
    if (!this.links.has(id)) this.links.set(id, new Link(this, id));
    return this.links.get(id);
  }

  isOnline(id) { const l = this.links.get(id); return !!l && l.online; }

  /** PCs on this network that are not paired yet. */
  nearby() {
    const paired = new Set(this.store.deviceList().map((d) => d.pcId).filter(Boolean));
    return [...this.finder.found.values()].filter((pc) => !paired.has(pc.id))
      .map(({ id, name, host, port }) => ({ id, name, host, port }));
  }

  renamed() { for (const l of this.links.values()) l.say({ type: 'rename', name: this.store.s.pcName }); }

  /** `to` is the id of a PC in nearby(), or an address typed by hand. */
  async pair(to, code) {
    const fail = (error, field = 'code') => ({ ok: false, error, field });
    const at = this.finder.found.get(to) || parseAddress(to);
    if (!at) return fail('Địa chỉ chưa đúng. Ví dụ: 192.168.1.5:8765', 'address');
    code = String(code || '').replace(/\D/g, '');
    if (code.length !== 6) return fail('Mã gồm 6 chữ số.');
    if (this.crypt && !this.crypt.isEncryptionAvailable()) return fail('Windows không mã hoá được khoá trên máy này nên Pisland không ghép nối.');
    const r = await openSocket(at, {
      otp: code, n: this.store.s.pcName, kind: 'pc', pc: this.store.s.pcId,
    });
    if (r.type !== 'hello' || !r.approved) {
      return {
        'otp-wrong': fail('Mã không đúng hoặc đã hết hạn. Xem mã mới trên máy kia.'),
        'otp-locked': fail('Nhập sai quá nhiều lần. Đợi 1 phút rồi thử lại.'),
        self: fail('Đây là địa chỉ của chính máy này.', 'address'),
      }[r.type] || fail('Không kết nối được. Kiểm tra Pisland đang mở trên máy kia, hai máy cùng mạng và Tường lửa Windows cho phép Pisland.', 'address');
    }
    const pcId = ID.test(r.hello.pcId) ? r.hello.pcId : ''; // '' = a version from before PC to PC
    if (pcId) this.server.removeTwins(pcId);
    const id = randomToken(9);
    const host = (r.ws._socket.remoteAddress || at.host).replace(/^::ffff:/, '');
    this.store.addDevice({
      id, name: cleanName(r.hello.pcName, 'Máy tính'), kind: 'pc', pcId, addedAt: Date.now(), lastSeen: Date.now(),
      link: { host, port: at.port, deviceId: String(r.approved.deviceId), key: this.seal(String(r.approved.key)), seen: [] },
    });
    this.link(id).adopt(r.ws, { host, port: at.port }, r.hello);
    const { name } = this.store.getDevice(id);
    this.server.emit('notify', { kind: 'paired', name, via: 'otp' });
    return { ok: true, name };
  }

  /** Unpaired here: tell the other PC when it can be reached. */
  drop(id) {
    const l = this.links.get(id);
    if (l) { l.say({ type: 'forget' }); l.stop(); this.links.delete(id); }
  }

  /** Unpaired by the other PC. */
  unpaired(id) {
    const d = this.store.getDevice(id);
    const l = this.links.get(id);
    if (l) { l.stop(); this.links.delete(id); }
    if (!d) return;
    this.store.removeDevice(id);
    this.server.emit('notify', { kind: 'unpaired', name: d.name });
    this.server.emit('change');
  }
}

module.exports = { Peers, Finder, parseAddress, proofOf };
