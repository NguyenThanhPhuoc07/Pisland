'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const {
  mimeOf, kindOf, sanitizeFileName, uniquePath, lanAddresses, defaultRouteIp, randomToken, hashKey, safeEqualHex, cleanName,
} = require('./util');
const { Peers, proofOf } = require('./peers');

const MAX_PENDING = 3;
const PAIR_TIMEOUT_MS = 90_000;
const BACKLOG_MS = 3 * 24 * 3600_000;
const MAX_TEXT = 100_000;
const OTP_TTL_MS = 120_000; // a code is shown for 2 minutes, then replaced
const OTP_IP_LIMIT = 5; // wrong codes allowed per address per minute
const OTP_GLOBAL_LIMIT = 10; // wrong codes (from anyone) before the current code is replaced

function contentDisposition(type, name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

/**
 * LAN server: serves the phone web page, pairs phones, receives uploads and serves
 * files the PC offers. Another PC running Pisland connects the same way (see peers.js). Emits:
 *   'change'        devices / pending requests / address changed
 *   'transfers'     live transfer progress (array)
 *   'history'       history list changed
 *   'pair-request'  { id, name, ip }
 *   'notify'        { kind: 'received'|'text'|'offered'|'delivered'|'error', ... }
 */
class TransferServer extends EventEmitter {
  constructor({ store, webDir, sharedDir, peers }) {
    super();
    this.store = store;
    this.webDir = webDir;
    this.sharedDir = sharedDir;
    this.token = randomToken(9);
    this.otp = null;
    this.otpFailures = 0;
    this.otpAttempts = new Map(); // ip -> { count, resetAt }
    this.rotateOtp();
    this.pending = new Map();
    this.sockets = new Map(); // deviceId -> Set<ws>
    this.transfers = new Map();
    this.ips = lanAddresses();
    this.port = 0;
    this.http = http.createServer((req, res) => this.route(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'server' });
      else res.destroy();
    }));
    // Multi-GB transfers can take a long time: disable the default request timeouts.
    this.http.requestTimeout = 0;
    this.http.timeout = 0;
    this.http.keepAliveTimeout = 10_000;
    this.peers = new Peers(this, peers);
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
    this.http.on('upgrade', (req, socket, head) => {
      if (!req.url.startsWith('/ws')) return socket.destroy();
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onSocket(ws, req));
    });
  }

  // ---------- lifecycle ----------

  start(preferredPort) {
    return new Promise((resolve, reject) => {
      let port = preferredPort;
      const tryListen = () => {
        const onError = (err) => {
          if (err.code === 'EADDRINUSE' && port < preferredPort + 20) { port++; tryListen(); } else reject(err);
        };
        this.http.once('error', onError);
        this.http.listen(port, '0.0.0.0', () => {
          this.http.off('error', onError);
          this.port = this.http.address().port;
          resolve(this.port);
        });
      };
      tryListen();
    }).then(async (port) => {
      await this.refreshIps(); // so the first QR already uses the network the PC is really on
      this.heartbeat = setInterval(() => this.pingAll(), 25_000);
      this.ipWatch = setInterval(() => this.refreshIps(), 5_000);
      this.ticker = setInterval(() => this.tick(), 400);
      this.peers.start();
      return port;
    });
  }

  stop() {
    clearInterval(this.heartbeat); clearInterval(this.ipWatch); clearInterval(this.ticker);
    clearTimeout(this.otpTimer);
    this.peers.stop();
    for (const ws of this.wss.clients) ws.terminate();
    this.http.close();
  }

  pingAll() {
    for (const ws of this.wss.clients) {
      if (ws.isAlive === false) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* closed */ }
    }
  }

  /** Re-reads the adapters; the one carrying the default route (the Wi-Fi the PC is on) goes first. */
  async refreshIps() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const next = lanAddresses(await defaultRouteIp());
      if (next.map((a) => a.address).join() !== this.ips.map((a) => a.address).join()) {
        this.ips = next;
        this.emit('change');
      }
    } finally { this.refreshing = false; }
  }

  get ip() {
    const pref = this.store.s.preferredIp;
    if (pref && this.ips.some((a) => a.address === pref)) return pref;
    return this.ips[0] ? this.ips[0].address : '127.0.0.1';
  }

  get url() { return `http://${this.ip}:${this.port}/?t=${this.token}`; }

  /** New 6-digit one-time code; replaced every OTP_TTL_MS, after each use and after too many misses. */
  rotateOtp() {
    clearTimeout(this.otpTimer);
    this.otp = {
      code: String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'),
      expiresAt: Date.now() + OTP_TTL_MS,
    };
    this.otpFailures = 0;
    this.otpTimer = setTimeout(() => this.rotateOtp(), OTP_TTL_MS);
    if (this.otpTimer.unref) this.otpTimer.unref();
    this.emit('change');
  }

  checkOtp(code, ip) {
    const now = Date.now();
    let a = this.otpAttempts.get(ip);
    if (!a || a.resetAt < now) { a = { count: 0, resetAt: now + 60_000 }; this.otpAttempts.set(ip, a); }
    if (a.count >= OTP_IP_LIMIT) return 'locked';
    const ok = typeof code === 'string' && /^\d{6}$/.test(code) && this.otp.expiresAt > now
      && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(this.otp.code));
    if (ok) return 'ok';
    a.count++;
    this.otpFailures++;
    if (this.otpFailures >= OTP_GLOBAL_LIMIT) this.rotateOtp();
    return a.count >= OTP_IP_LIMIT ? 'locked' : 'wrong';
  }

  rotateToken() {
    this.token = randomToken(9);
    this.emit('change');
  }

  snapshot() {
    return {
      pcName: this.store.s.pcName,
      port: this.port,
      ip: this.ip,
      ips: this.ips,
      url: this.url,
      otp: this.otp ? { code: this.otp.code, expiresAt: this.otp.expiresAt } : null,
      devices: this.store.deviceList().map((d) => ({
        id: d.id, name: d.name, kind: d.kind || 'phone', online: this.isOnline(d.id), lastSeen: d.lastSeen, addedAt: d.addedAt,
      })),
      nearby: this.peers.nearby(),
      pending: [...this.pending.values()].map(({ id, name, ip, time }) => ({ id, name, ip, time })),
    };
  }

  transferList() {
    return [...this.transfers.values()].map((t) => ({
      id: t.id, direction: t.direction, deviceId: t.deviceId, deviceName: t.deviceName,
      name: t.name, size: t.size, bytes: t.bytes, speed: t.speed || 0, kind: kindOf(t.name),
    }));
  }

  tick() {
    if (!this.transfers.size) return;
    const now = Date.now();
    for (const t of this.transfers.values()) {
      const dt = (now - (t.lastTick || t.startedAt)) / 1000;
      if (dt > 0) {
        const inst = (t.bytes - (t.lastBytes || 0)) / dt;
        t.speed = t.speed ? t.speed * 0.6 + inst * 0.4 : inst;
      }
      t.lastTick = now;
      t.lastBytes = t.bytes;
    }
    this.emit('transfers', this.transferList());
  }

  addTransfer(t) {
    t.startedAt = Date.now();
    this.transfers.set(t.id, t);
    this.emit('transfers', this.transferList());
    return t;
  }

  endTransfer(id) {
    if (this.transfers.delete(id)) this.emit('transfers', this.transferList());
  }

  // ---------- devices ----------

  isOnline(id) { const s = this.sockets.get(id); return !!(s && s.size) || this.peers.isOnline(id); }

  authDevice(id, key) {
    if (!id || !key) return null;
    const d = this.store.getDevice(String(id));
    return d && d.keyHash && safeEqualHex(d.keyHash, hashKey(key)) ? d : null;
  }

  send(ws, msg) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  sendToDevice(id, msg) {
    for (const ws of this.sockets.get(id) || []) this.send(ws, msg);
  }

  onSocket(ws, req) {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {});
    const q = new URL(req.url, 'http://local').searchParams;
    if (q.get('pc') === this.store.s.pcId) { this.send(ws, { type: 'self' }); return ws.close(4006); }
    const dev = this.authDevice(q.get('d'), q.get('k'));
    if (dev) return this.attach(ws, dev);

    if (q.get('t') && q.get('t') === this.token) {
      if (this.pending.size >= MAX_PENDING) {
        this.send(ws, { type: 'busy' });
        return ws.close(4002);
      }
      const request = {
        id: randomToken(8),
        name: cleanName(q.get('n')),
        ip: (req.socket.remoteAddress || '').replace(/^::ffff:/, ''),
        time: Date.now(),
        ws,
      };
      request.timer = setTimeout(() => this.respondPair(request.id, false), PAIR_TIMEOUT_MS);
      this.pending.set(request.id, request);
      ws.on('close', () => {
        if (this.pending.delete(request.id)) { clearTimeout(request.timer); this.emit('change'); }
      });
      this.send(ws, { type: 'pending', pcName: this.store.s.pcName });
      this.emit('pair-request', { id: request.id, name: request.name, ip: request.ip });
      this.emit('change');
      return undefined;
    }

    // Pairing with the 6-digit code shown on the PC. Typing the code proves the person can
    // see this screen, so no extra "allow" click is needed.
    if (q.get('otp')) {
      const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
      const result = this.checkOtp(q.get('otp'), ip);
      if (result !== 'ok') {
        this.send(ws, { type: result === 'locked' ? 'otp-locked' : 'otp-wrong' });
        return ws.close(4005);
      }
      const isPc = q.get('kind') === 'pc';
      const pcId = isPc && /^[\w-]{6,40}$/.test(q.get('pc') || '') ? q.get('pc') : '';
      const name = cleanName(q.get('n'), isPc ? 'Máy tính' : undefined);
      this.rotateOtp(); // one code, one device
      if (pcId) this.removeTwins(pcId);
      this.createDevice(ws, name, isPc ? { kind: 'pc', pcId } : {});
      this.emit('notify', { kind: 'paired', name, via: 'otp' });
      return undefined;
    }

    this.send(ws, { type: q.get('d') ? 'forgotten' : 'need-pair' });
    return ws.close(4001);
  }

  respondPair(requestId, allow) {
    const r = this.pending.get(requestId);
    if (!r) return;
    this.pending.delete(requestId);
    clearTimeout(r.timer);
    if (!allow) {
      this.send(r.ws, { type: 'denied' });
      r.ws.close(4003);
      this.emit('change');
      return;
    }
    this.rotateToken(); // a scanned QR code can only pair one phone
    this.createDevice(r.ws, r.name);
  }

  createDevice(ws, name, more = {}) {
    const key = randomToken(24);
    const dev = {
      id: randomToken(9), name, keyHash: hashKey(key), addedAt: Date.now(), lastSeen: Date.now(), ...more,
    };
    this.store.addDevice(dev);
    this.send(ws, { type: 'approved', deviceId: dev.id, key });
    this.attach(ws, dev);
    return dev;
  }

  attach(ws, dev) {
    ws.deviceId = dev.id;
    if (!this.sockets.has(dev.id)) this.sockets.set(dev.id, new Set());
    this.sockets.get(dev.id).add(ws);
    this.store.updateDevice(dev.id, { lastSeen: Date.now() });
    this.send(ws, {
      type: 'hello', pcName: this.store.s.pcName, pcId: this.store.s.pcId, deviceId: dev.id, deviceName: dev.name,
      items: this.backlog(dev.id),
    });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      this.onDeviceMessage(dev.id, msg);
    });
    ws.on('close', () => {
      const set = this.sockets.get(dev.id);
      if (set) { set.delete(ws); if (!set.size) this.sockets.delete(dev.id); }
      if (this.store.getDevice(dev.id)) this.store.updateDevice(dev.id, { lastSeen: Date.now() });
      this.emit('change');
    });
    this.emit('change');
  }

  onDeviceMessage(deviceId, msg) {
    const dev = this.store.getDevice(deviceId);
    if (!dev || !msg || typeof msg !== 'object') return;
    if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
      this.addText(dev, msg.text);
    } else if (msg.type === 'rename') {
      this.store.updateDevice(deviceId, { name: cleanName(msg.name, dev.name) });
      this.emit('change');
    } else if (msg.type === 'forget') {
      this.revokeDevice(deviceId);
    }
  }

  addText(dev, text) {
    const entry = this.store.addHistory({
      id: randomToken(9), kind: 'text', direction: 'in', deviceId: dev.id, deviceName: dev.name,
      text: text.slice(0, MAX_TEXT), time: Date.now(), status: 'done',
    });
    this.emit('history');
    this.emit('notify', { kind: 'text', entry });
  }

  /** This PC has a new name: the other PCs show it at once. */
  renamed() {
    this.peers.renamed();
    for (const id of this.sockets.keys()) this.sendToDevice(id, { type: 'name', name: this.store.s.pcName });
  }

  /** Two PCs are paired once: a new pairing replaces the one before, whichever side made it. */
  removeTwins(pcId) {
    for (const d of this.store.deviceList().filter((x) => x.pcId === pcId)) this.revokeDevice(d.id);
  }

  revokeDevice(id) {
    this.peers.drop(id);
    for (const ws of this.sockets.get(id) || []) {
      this.send(ws, { type: 'revoked' });
      ws.close(4004);
    }
    this.sockets.delete(id);
    this.store.removeDevice(id);
    this.emit('change');
  }

  // ---------- sending from the PC ----------

  toPhoneItem(h) {
    return h.kind === 'text'
      ? { id: h.id, kind: 'text', text: h.text, time: h.time }
      : {
        id: h.id, kind: 'file', name: h.name, size: h.size, time: h.time,
        mime: mimeOf(h.name), media: kindOf(h.name), status: h.status,
      };
  }

  backlog(deviceId) {
    const since = Date.now() - BACKLOG_MS;
    return this.store.historyList()
      .filter((h) => h.direction === 'out' && h.deviceId === deviceId && h.time >= since
        && (h.kind === 'text' || fs.existsSync(h.path)))
      .map((h) => this.toPhoneItem(h));
  }

  /** What still has to go to a PC that this one connects to, oldest first. */
  waiting(deviceId) {
    const since = Date.now() - BACKLOG_MS;
    return this.store.historyList()
      .filter((h) => h.direction === 'out' && h.deviceId === deviceId && h.status === 'waiting' && h.time >= since)
      .reverse();
  }

  targetDevices(deviceIds) {
    const all = this.store.deviceList();
    if (!deviceIds || !deviceIds.length) return all.filter((d) => this.isOnline(d.id));
    return all.filter((d) => deviceIds.includes(d.id));
  }

  async sendFiles(paths, deviceIds) {
    const devices = this.targetDevices(deviceIds);
    if (!devices.length) {
      this.emit('notify', { kind: 'error', message: 'Chưa có thiết bị nào kết nối' });
      return { sent: 0 };
    }
    const files = [];
    let skippedDirs = 0;
    for (const p of paths) {
      try {
        const st = await fs.promises.stat(p);
        if (st.isFile()) files.push({ path: p, name: path.basename(p), size: st.size });
        else skippedDirs++;
      } catch { /* vanished */ }
    }
    if (skippedDirs) this.emit('notify', { kind: 'error', message: 'Chưa hỗ trợ gửi cả thư mục — hãy chọn các file bên trong' });
    if (!files.length) return { sent: 0 };
    for (const dev of devices) {
      const items = files.map((f) => this.store.addHistory({
        id: randomToken(9), kind: 'file', direction: 'out', deviceId: dev.id, deviceName: dev.name,
        name: f.name, size: f.size, path: f.path, time: Date.now(), status: 'waiting',
      }));
      if (dev.link) this.peers.link(dev.id).flush();
      else this.sendToDevice(dev.id, { type: 'offer', items: items.map((h) => this.toPhoneItem(h)) });
    }
    this.emit('history');
    this.emit('notify', {
      kind: 'offered', count: files.length, names: files.map((f) => f.name),
      paths: files.map((f) => f.path), devices: devices.map((d) => d.name),
      offline: devices.filter((d) => !this.isOnline(d.id)).map((d) => d.name),
      phones: devices.filter((d) => d.kind !== 'pc').map((d) => d.name), // these fetch the file by hand
    });
    return { sent: files.length };
  }

  sendText(text, deviceIds) {
    text = String(text || '').slice(0, MAX_TEXT);
    if (!text.trim()) return { sent: 0 };
    const devices = this.targetDevices(deviceIds);
    if (!devices.length) {
      this.emit('notify', { kind: 'error', message: 'Chưa có thiết bị nào kết nối' });
      return { sent: 0 };
    }
    for (const dev of devices) {
      const h = this.store.addHistory({
        id: randomToken(9), kind: 'text', direction: 'out', deviceId: dev.id, deviceName: dev.name,
        text, time: Date.now(), status: dev.link ? 'waiting' : 'done',
      });
      if (dev.link) this.peers.link(dev.id).flush();
      else this.sendToDevice(dev.id, { type: 'offer', items: [this.toPhoneItem(h)] });
    }
    this.emit('history');
    this.emit('notify', { kind: 'text-sent', devices: devices.map((d) => d.name) });
    return { sent: devices.length };
  }

  // ---------- HTTP ----------

  async route(req, res) {
    const u = new URL(req.url, 'http://local');
    const p = u.pathname;
    if (req.method === 'PUT' && p === '/api/upload') return this.handleUpload(req, res);
    if (req.method === 'GET' && p.startsWith('/api/file/')) return this.handleDownload(req, res, u);
    if (req.method === 'GET' && p === '/api/proof') return this.handleProof(req, res, u);
    if (req.method === 'GET' && p === '/api/ping') return sendJson(res, 200, { ok: true });
    if (req.method === 'GET' || req.method === 'HEAD') return this.serveStatic(req, res, p);
    return sendJson(res, 405, { error: 'method' });
  }

  /** Another PC checks that this is really the one it paired with, before it sends its key. */
  handleProof(req, res, u) {
    const challenge = u.searchParams.get('c') || '';
    const dev = this.store.getDevice(u.searchParams.get('d') || '');
    if (!/^[\w-]{22,64}$/.test(challenge)) return sendJson(res, 400, { error: 'challenge' });
    if (!dev || !dev.keyHash) return sendJson(res, 404, { error: 'not found', pcId: this.store.s.pcId });
    return sendJson(res, 200, { proof: proofOf(dev.keyHash, challenge, req.socket.localAddress, req.socket.localPort) });
  }

  serveStatic(req, res, p) {
    let dir = this.webDir;
    let name = p === '/' ? 'index.html' : p.slice(1);
    if (name.startsWith('shared/')) { dir = this.sharedDir; name = name.slice(7); }
    if (!/^[\w.-]+$/.test(name)) return sendJson(res, 404, { error: 'not found' });
    const file = path.join(dir, name);
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return sendJson(res, 404, { error: 'not found' });
      res.writeHead(200, {
        'Content-Type': mimeOf(file),
        'Content-Length': st.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        ...(name.endsWith('.html') ? {
          'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:",
        } : {}),
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file).pipe(res);
    });
    return undefined;
  }

  handleUpload(req, res) {
    const dev = this.authDevice(req.headers['x-device-id'], req.headers['x-device-key']);
    if (!dev) { req.resume(); return sendJson(res, 401, { error: 'auth' }); }
    let rawName = 'file';
    try { rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'file')); } catch { /* keep */ }
    this.receive(req, dev, rawName, Number(req.headers['content-length'] ?? NaN)).then(
      (entry) => sendJson(res, 200, { ok: true, name: entry.name }),
      (err) => {
        req.resume();
        if (!res.headersSent && !res.destroyed) sendJson(res, err.code === 'incomplete' ? 400 : 500, { error: err.code });
      },
    );
    return undefined;
  }

  /** Streams one file from a device into the save folder. Resolves with its history entry. */
  receive(stream, dev, rawName, size) {
    const fail = (code, message, final) => Object.assign(new Error(message), { code, final });
    const dir = this.store.s.saveDir;
    try { fs.mkdirSync(dir, { recursive: true }); } catch {
      this.emit('notify', { kind: 'error', title: 'Không nhận được file', message: `Không tạo được thư mục lưu: ${dir}` });
      stream.resume();
      return Promise.reject(fail('savedir', 'không tạo được thư mục lưu', true));
    }
    const target = uniquePath(dir, sanitizeFileName(rawName));
    const part = `${target}.part`;
    const t = this.addTransfer({
      id: randomToken(8), direction: 'in', deviceId: dev.id, deviceName: dev.name,
      name: path.basename(target), size: Number.isFinite(size) ? size : 0, bytes: 0,
    });
    stream.on('data', (chunk) => { t.bytes += chunk.length; });
    const out = fs.createWriteStream(part, { flags: 'wx' });
    return new Promise((resolve, reject) => {
      pipeline(stream, out, (err) => {
        const complete = !err && (!Number.isFinite(size) || t.bytes === size);
        if (!complete) {
          this.endTransfer(t.id);
          fs.unlink(part, () => {});
          reject(fail('incomplete', err && err.code === 'ENOSPC' ? 'ổ đĩa đã đầy' : 'mất kết nối giữa chừng'));
          return;
        }
        let finalPath = target;
        if (fs.existsSync(finalPath)) finalPath = uniquePath(dir, path.basename(target));
        fs.rename(part, finalPath, (renameErr) => {
          this.endTransfer(t.id);
          if (renameErr) {
            fs.unlink(part, () => {});
            reject(fail('rename', 'không lưu được file'));
            return;
          }
          const entry = this.store.addHistory({
            id: randomToken(9), kind: 'file', direction: 'in', deviceId: dev.id, deviceName: dev.name,
            name: path.basename(finalPath), size: t.bytes, path: finalPath, time: Date.now(), status: 'done',
          });
          this.emit('history');
          this.emit('notify', { kind: 'received', entry });
          resolve(entry);
        });
      });
    });
  }

  handleDownload(req, res, u) {
    const dev = this.authDevice(u.searchParams.get('d'), u.searchParams.get('k'));
    if (!dev) return sendJson(res, 401, { error: 'auth' });
    const id = decodeURIComponent(u.pathname.slice('/api/file/'.length));
    const h = this.store.getHistory(id);
    if (!h || h.kind !== 'file' || h.direction !== 'out' || h.deviceId !== dev.id) {
      return sendJson(res, 404, { error: 'not found' });
    }
    fs.stat(h.path, (err, st) => {
      if (err || !st.isFile()) return sendJson(res, 410, { error: 'gone' });
      const size = st.size;
      let start = 0;
      let end = size - 1;
      let status = 200;
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (range && size > 0) {
        if (range[1] === '') { start = Math.max(0, size - Number(range[2])); } else {
          start = Number(range[1]);
          if (range[2] !== '') end = Math.min(Number(range[2]), size - 1);
        }
        if (start > end || start >= size) {
          res.writeHead(416, { 'Content-Range': `bytes */${size}` });
          return res.end();
        }
        status = 206;
      }
      const dl = u.searchParams.get('dl') === '1';
      res.writeHead(status, {
        'Content-Type': mimeOf(h.name),
        'Content-Length': size === 0 ? 0 : end - start + 1,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': contentDisposition(dl ? 'attachment' : 'inline', h.name),
        ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
      });
      if (size === 0) {
        if (dl) this.markDelivered(h);
        return res.end();
      }
      const stream = fs.createReadStream(h.path, { start, end });
      const track = dl && start === 0;
      let t = null;
      if (track) {
        t = this.addTransfer({
          id: randomToken(8), direction: 'out', deviceId: dev.id, deviceName: dev.name,
          name: h.name, size, bytes: 0,
        });
        stream.on('data', (c) => { t.bytes += c.length; });
      }
      pipeline(stream, res, (pipeErr) => {
        if (!t) return;
        this.endTransfer(t.id);
        if (!pipeErr && t.bytes === size) this.markDelivered(h);
      });
      return undefined;
    });
    return undefined;
  }

  markDelivered(h) {
    const firstTime = h.status !== 'done';
    this.store.updateHistory(h.id, { status: 'done' });
    this.emit('history');
    this.sendToDevice(h.deviceId, { type: 'status', id: h.id, status: 'done' });
    if (firstTime) this.emit('notify', { kind: 'delivered', entry: h });
  }
}

module.exports = { TransferServer, cleanName };
