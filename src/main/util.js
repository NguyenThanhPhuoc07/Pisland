'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const dgram = require('dgram');

const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.heic': 'image/heic',
  '.heif': 'image/heif', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip',
  '.apk': 'application/vnd.android.package-archive',
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
};

function mimeOf(name) {
  return MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
}

function kindOf(name) {
  const m = mimeOf(name);
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  return 'file';
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Turns an untrusted file name into a safe Windows file name (no directories). */
function sanitizeFileName(raw) {
  let name = String(raw || '').normalize('NFC');
  name = name.split(/[\\/]/).pop();
  name = name.replace(/[<>:"|?*\u0000-\u001f]/g, '_');
  name = name.replace(/[. ]+$/, '').trim();
  if (!name || name === '.' || name === '..') name = 'file';
  if (RESERVED.test(name)) name = '_' + name;
  if (name.length > 180) {
    const ext = path.extname(name).slice(0, 20);
    name = name.slice(0, 180 - ext.length) + ext;
  }
  return name;
}

/** Returns a path in dir that does not exist yet: "a.jpg", "a (1).jpg", ... */
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  let candidate = path.join(dir, name);
  for (let i = 1; fs.existsSync(candidate) || fs.existsSync(candidate + '.part'); i++) {
    candidate = path.join(dir, `${base} (${i})${ext}`);
  }
  return candidate;
}

const VIRTUAL_IF = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback|Bluetooth|Tailscale|ZeroTier|Docker|VPN|TAP|Npcap/i;
const WIFI_IF = /Wi-?Fi|Wireless|WLAN/i;

function isPrivateIPv4(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

// MAC prefixes of virtual adapters, which Windows often names just "Ethernet 2":
// VirtualBox host-only, VMware, Hyper-V / WSL, Parallels, QEMU/KVM.
const VIRTUAL_MAC = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:05:69|00:1c:14|00:15:5d|00:1c:42|52:54:00)/i;

/**
 * The local IPv4 the OS uses for its default route, or '' if there is none.
 * A connected UDP socket only asks the routing table; no packet is sent.
 */
function defaultRouteIp() {
  return new Promise((resolve) => {
    let sock;
    const done = (ip) => { try { sock.close(); } catch { /* closed */ } resolve(ip); };
    try {
      sock = dgram.createSocket('udp4');
      sock.on('error', () => done(''));
      sock.connect(53, '8.8.8.8', () => {
        try { done(sock.address().address || ''); } catch { done(''); }
      });
    } catch { resolve(''); }
  });
}

/** LAN IPv4 addresses, best candidate first. `routeIp` (from defaultRouteIp) wins over every guess. */
function lanAddresses(routeIp = '') {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      let score = 0;
      if (routeIp && a.address === routeIp) score += 20;
      if (VIRTUAL_IF.test(name) || VIRTUAL_MAC.test(a.mac || '')) score -= 10;
      if (WIFI_IF.test(name)) score += 3;
      if (/Ethernet/i.test(name)) score += 2;
      if (isPrivateIPv4(a.address)) score += 5;
      if (a.address.startsWith('192.168.')) score += 1;
      out.push({ address: a.address, iface: name, score });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

/** A device name from outside: one short line without control characters. */
function cleanName(raw, fallback = 'Điện thoại') {
  const s = String(raw || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
  return s || fallback;
}

function randomToken(bytes = 18) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashKey(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex');
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}

module.exports = {
  mimeOf, kindOf, sanitizeFileName, uniquePath, lanAddresses, defaultRouteIp, randomToken,
  hashKey, safeEqualHex, formatBytes, cleanName,
};
