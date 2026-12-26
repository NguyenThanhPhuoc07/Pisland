'use strict';
const fs = require('fs');
const path = require('path');
const { randomToken } = require('./util');

/** Small JSON file store with debounced, atomic writes. */
class JsonStore {
  constructor(file, defaults) {
    this.file = file;
    this.timer = null;
    let data = {};
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
    this.data = { ...structuredClone(defaults), ...data };
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('store write failed', this.file, err);
    }
  }
}

const HISTORY_LIMIT = 500;

/**
 * App data: settings, trusted devices and transfer history.
 * Devices: { id, name, keyHash, addedAt, lastSeen, kind?: 'pc', pcId? }
 *   A PC that this one paired with has `link` ({ host, port, deviceId, key, seen }) in place of keyHash: see peers.js.
 * History: { id, kind:'file'|'text', direction:'in'|'out', deviceId, deviceName,
 *            name, size, path, text, time, status:'done'|'waiting'|'error' }
 */
class AppStore {
  constructor(dir, defaultSaveDir, defaultPcName) {
    this.settings = new JsonStore(path.join(dir, 'settings.json'), {
      saveDir: defaultSaveDir,
      pcName: defaultPcName,
      port: 8765,
      preferredIp: '',
      openAtLogin: false,
      showMedia: true,
      islandMinimized: false,
      autoHideFullscreen: true,
      translate: { source: 'auto', target: 'vi' },
      // provider '' = Ollama on this PC, model '' = its first one; cloud: { gemini: { model, vision }, … }
      ai: { provider: '', model: '', think: false, cloud: {} },
    });
    if (!this.s.pcId) this.setSetting('pcId', randomToken(12)); // how other PCs recognise this one
    this.devices = new JsonStore(path.join(dir, 'devices.json'), { list: [] });
    this.history = new JsonStore(path.join(dir, 'history.json'), { list: [] });
  }

  get s() { return this.settings.data; }
  setSetting(key, value) { this.settings.data[key] = value; this.settings.save(); }

  deviceList() { return this.devices.data.list; }
  getDevice(id) { return this.deviceList().find((d) => d.id === id); }
  addDevice(dev) { this.deviceList().push(dev); this.devices.save(); }
  updateDevice(id, patch) {
    const d = this.getDevice(id);
    if (d) { Object.assign(d, patch); this.devices.save(); }
    return d;
  }
  removeDevice(id) {
    this.devices.data.list = this.deviceList().filter((d) => d.id !== id);
    this.devices.save();
  }

  historyList() { return this.history.data.list; }
  getHistory(id) { return this.historyList().find((h) => h.id === id); }
  addHistory(entry) {
    const list = this.historyList();
    list.unshift(entry);
    if (list.length > HISTORY_LIMIT) list.length = HISTORY_LIMIT;
    this.history.save();
    return entry;
  }
  updateHistory(id, patch) {
    const h = this.getHistory(id);
    if (h) { Object.assign(h, patch); this.history.save(); }
    return h;
  }
  removeHistory(id) {
    this.history.data.list = this.historyList().filter((h) => h.id !== id);
    this.history.save();
  }
  clearHistory() { this.history.data.list = []; this.history.save(); }

  flush() { this.settings.flush(); this.devices.flush(); this.history.flush(); }
}

module.exports = { AppStore, JsonStore };
