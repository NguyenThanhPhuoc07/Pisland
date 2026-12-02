'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const readline = require('readline');

const COMMANDS = new Set(['toggle', 'next', 'prev', 'seek', 'volume', 'media']);

/**
 * Runs media-helper.ps1 and exposes the "now playing" session (Spotify first).
 * Emits 'change' with { available, title, artist, album, art, status, position,
 * duration, updatedAt, volume, canToggle, canNext, canPrev, canSeek, isSpotify }, and
 * 'env' with { fullscreen } when a full-screen app comes to the front or leaves.
 */
class MediaBridge extends EventEmitter {
  constructor() {
    super();
    this.state = { available: false };
    this.art = '';
    this.artKey = '';
    this.proc = null;
    this.restarts = 0;
    this.stopped = false;
    this.unsupported = false; // media sessions unavailable (fullscreen detection still works)
    this.enabled = true;
    this.fullscreen = false;
  }

  /** Turns the now-playing part on/off without stopping the helper (it also watches full screen). */
  setEnabled(on) {
    this.enabled = !!on;
    if (this.proc) this.proc.stdin.write(`media ${on ? 'on' : 'off'}\n`);
    if (!on) this.update({ available: false });
  }

  start() {
    if (process.platform !== 'win32' || this.stopped) return;
    // Prefer the compiled helper (~23 MB) over the PowerShell one (~90 MB). In a packaged app
    // both live in app.asar.unpacked, where Windows can run/read them.
    const unpacked = (p) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
    const native = unpacked(path.join(__dirname, '..', '..', 'bin', 'sfmedia.exe'));
    let cmd = native;
    let args = [];
    if (!fs.existsSync(native)) {
      cmd = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', unpacked(path.join(__dirname, 'media-helper.ps1'))];
    }
    const proc = spawn(cmd, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    if (!this.enabled) proc.stdin.write('media off\n');
    const startedAt = Date.now();
    readline.createInterface({ input: proc.stdout }).on('line', (line) => this.onLine(line));
    proc.stderr.on('data', (d) => console.error('[media]', d.toString().trim()));
    proc.on('error', (err) => console.error('[media] spawn failed', err));
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
      if (this.stopped) return;
      if (Date.now() - startedAt > 60_000) this.restarts = 0;
      this.restarts++;
      if (this.restarts > 5) { console.error('[media] helper keeps exiting; giving up'); return; }
      setTimeout(() => this.start(), 1500 * this.restarts);
      this.update({ available: false });
    });
  }

  stop() {
    this.stopped = true;
    if (this.proc) {
      try { this.proc.stdin.end(); } catch { /* closed */ }
      const p = this.proc;
      setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, 1500);
    }
  }

  onLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.type === 'unsupported') {
      this.unsupported = true;
      console.error('[media] media sessions not supported on this Windows:', msg.message);
      return;
    }
    if (msg.type === 'env') {
      this.fullscreen = !!msg.fullscreen;
      this.emit('env', { fullscreen: this.fullscreen });
      return;
    }
    if (msg.type === 'error') { console.error('[media]', msg.message); return; }
    if (msg.type !== 'state' || (!this.enabled && msg.available)) return;
    if (msg.art !== undefined) { this.art = msg.art; this.artKey = msg.artKey; }
    if (msg.available && msg.artKey !== this.artKey) { this.art = ''; this.artKey = msg.artKey; }
    this.update(msg);
  }

  update(msg) {
    const s = msg.available ? {
      available: true,
      title: msg.title || '',
      artist: msg.artist || '',
      album: msg.album || '',
      art: this.art,
      status: msg.status || 'stopped',
      position: Number(msg.position) || 0,
      duration: Number(msg.duration) || 0,
      updatedAt: Number(msg.updatedAt) || Date.now(),
      volume: typeof msg.volume === 'number' ? msg.volume : -1,
      canToggle: !!msg.canToggle,
      canNext: !!msg.canNext,
      canPrev: !!msg.canPrev,
      canSeek: !!msg.canSeek,
      isSpotify: !!msg.isSpotify,
    } : { available: false };
    this.state = s;
    this.emit('change', s);
  }

  command(cmd, arg) {
    if (!COMMANDS.has(cmd) || !this.proc) return false;
    let line = cmd;
    if (cmd === 'seek') {
      const sec = Number(arg);
      if (!Number.isFinite(sec) || sec < 0) return false;
      line += ` ${sec.toFixed(2)}`;
    } else if (cmd === 'media') {
      line += arg ? ' on' : ' off';
    } else if (cmd === 'volume') {
      const v = Number(arg);
      if (!Number.isFinite(v)) return false;
      line += ` ${Math.max(0, Math.min(1, v)).toFixed(3)}`;
    }
    this.proc.stdin.write(`${line}\n`);
    return true;
  }
}

module.exports = { MediaBridge };
