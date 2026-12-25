'use strict';

// Offline translation with Mozilla's Firefox models. Text never leaves the machine: the only thing
// fetched from the Internet is a language pack, once, when the user asks for it.
// Every model goes to or from English, so a pack is the two directions of one language, and
// Vietnamese -> Japanese runs through English using two packs.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { Worker } = require('node:worker_threads');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { detectLanguage } = require('./translate-detect');
const { translateStyled } = require('./translate-style');
const CATALOG = require('./translate-models.json'); // pinned files with size and md5

const MAX_CHARS = 10000;
const IDLE_MS = 90_000; // the engine holds a few hundred MB while loaded, so it doesn't stay
const REPLY_MS = 120_000;
const STALL_MS = 30_000;
const CACHE_SIZE = 400; // lines; while typing, only the line that changed is translated again

const PACKS = Object.keys(CATALOG.pairs).filter((k) => k.endsWith('-en')).map((k) => k.slice(0, -3));
const isLang = (id) => id === 'en' || PACKS.includes(id);
const pairsOf = (lang) => [`${lang}-en`, `en-${lang}`];
const filesOf = (pair) => {
  const p = CATALOG.pairs[pair];
  return [['model.bin', p.model], ['lex.bin', p.lex], ...p.vocabs.map((v, i) => [`vocab${i}.spm`, v])];
};
const packBytes = (lang) => pairsOf(lang).flatMap(filesOf).reduce((sum, [, f]) => sum + f.size, 0);

/** An error whose message can be shown to the user as it is. */
class TranslateError extends Error {}

/** Emits 'progress' ({ langs, done, total }) while packs download and 'change' when they come or go. */
class Translator extends EventEmitter {
  constructor(dir, base = CATALOG.base) {
    super();
    this.dir = dir;
    this.base = base;
    this.worker = null;
    this.jobs = new Map();
    this.nextId = 1;
    this.cache = new Map(); // "pair\ntext" -> translation, oldest first
    this.download = null; // { langs, done, total, ctrl }
    this.scan();
  }

  // ---------- packs ----------

  /** Looks up which packs are on disk (kept, because the app's state is sent around often). */
  scan() {
    this.packs = PACKS.filter((l) => pairsOf(l).every((pair) => filesOf(pair).every(([name]) => fs.existsSync(path.join(this.dir, pair, name)))));
  }

  has(lang) { return lang === 'en' || this.packs.includes(lang); }

  state() {
    const d = this.download;
    return {
      packs: this.packs,
      sizes: Object.fromEntries(PACKS.map((l) => [l, packBytes(l)])),
      download: d && { langs: d.langs, done: d.done, total: d.total },
    };
  }

  /** Downloads the packs of these languages. Resolves to false when cancelled. */
  async install(langs) {
    if (this.download) throw new TranslateError('Đang tải gói ngôn ngữ khác, hãy chờ xong');
    langs = [...new Set(langs)].filter((l) => PACKS.includes(l) && !this.has(l));
    if (!langs.length) return true;
    const ctrl = new AbortController();
    const d = { langs, done: 0, total: langs.reduce((s, l) => s + packBytes(l), 0), ctrl };
    this.download = d;
    this.emit('change');
    try {
      await Promise.allSettled(langs.flatMap(pairsOf).map((pair) => this.installPair(pair, d)));
      if (ctrl.signal.aborted) throw ctrl.signal.reason; // the first thing that went wrong
      return true;
    } catch (err) {
      if (err === 'cancel') return false;
      if (err instanceof TranslateError) throw err;
      console.error('[translate] download failed:', err && err.message);
      if (err && err.code === 'ENOSPC') throw new TranslateError('Ổ đĩa không đủ chỗ cho gói ngôn ngữ');
      throw new TranslateError('Không tải được gói ngôn ngữ, hãy kiểm tra Internet rồi thử lại');
    } finally {
      this.download = null;
      this.scan();
      this.emit('change');
    }
  }

  cancel() { if (this.download) this.download.ctrl.abort('cancel'); }

  // Files land in "<pair>.part" and the folder is renamed once all of them are complete and
  // correct, so an interrupted download never looks like an installed pack.
  async installPair(pair, d) {
    const final = path.join(this.dir, pair);
    const part = `${final}.part`;
    const { rm, mkdir, rename } = fs.promises;
    try {
      await rm(part, { recursive: true, force: true });
      await mkdir(part, { recursive: true });
      // one failure stops everything; wait for all files to be closed before touching the folder
      await Promise.allSettled(filesOf(pair).map(([name, f]) => this.fetchFile(f, path.join(part, name), d).catch((err) => d.ctrl.abort(err))));
      if (!d.ctrl.signal.aborted) {
        await rm(final, { recursive: true, force: true });
        await rename(part, final);
        return;
      }
    } catch (err) { d.ctrl.abort(err); }
    await rm(part, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }

  async fetchFile(f, file, d) {
    const stall = new AbortController();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stall.abort(new Error('stalled')), STALL_MS); };
    const signal = AbortSignal.any([d.ctrl.signal, stall.signal]);
    try {
      alive();
      const res = await fetch(`${this.base}/${f.path}`, { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${f.path}`);
      const md5 = createHash('md5');
      const count = new Transform({
        transform: (chunk, _enc, cb) => {
          alive();
          md5.update(chunk);
          d.done += chunk.length;
          this.emit('progress', { langs: d.langs, done: d.done, total: d.total });
          cb(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body), count, zlib.createGunzip(), fs.createWriteStream(file), { signal });
      if (md5.digest('base64') !== f.md5) throw new TranslateError('Gói ngôn ngữ tải về bị lỗi, hãy thử lại');
    } finally { clearTimeout(timer); }
  }

  async remove(lang) {
    if (!PACKS.includes(lang)) return;
    this.stop(); // the engine may have the files in use
    for (const pair of pairsOf(lang)) await fs.promises.rm(path.join(this.dir, pair), { recursive: true, force: true, maxRetries: 5 });
    this.scan();
    this.emit('change');
  }

  // ---------- translating ----------

  /** Returns { text, source }, or { need: [languages whose pack is missing], source }. */
  async translate({ text, source, target }) {
    text = String(text || '').trim();
    if (!text) throw new TranslateError('Chưa có văn bản để dịch');
    if (text.length > MAX_CHARS) {
      throw new TranslateError(`Văn bản dài ${text.length.toLocaleString('vi-VN')} ký tự, mỗi lần dịch tối đa ${MAX_CHARS.toLocaleString('vi-VN')}`);
    }
    if (!isLang(target) || (source !== 'auto' && !isLang(source))) throw new TranslateError('Ngôn ngữ này chưa được hỗ trợ');
    if (source === 'auto') source = detectLanguage(text);
    if (source === target) return { text, source };
    const need = [source, target].filter((l) => !this.has(l));
    if (need.length) return { need, source };
    text = text.normalize('NFC');
    const step = (t, from, to) => translateStyled(t, from, to, (texts) => this.run(`${from}-${to}`, texts));
    if (source !== 'en') text = await step(text, source, 'en');
    if (target !== 'en') text = await step(text, 'en', target);
    return { text, source };
  }

  /** Translates a list of texts with one model, remembering recent ones. */
  async run(pair, texts) {
    const key = (t) => `${pair}\n${t}`;
    const todo = [...new Set(texts)].filter((t) => !this.cache.has(key(t)));
    const fresh = new Map();
    if (todo.length) {
      const out = await this.send(pair, todo);
      todo.forEach((t, i) => { fresh.set(t, out[i]); this.cache.set(key(t), out[i]); });
    }
    const result = texts.map((t) => fresh.get(t) ?? this.cache.get(key(t)));
    for (const old of this.cache.keys()) { if (this.cache.size <= CACHE_SIZE) break; this.cache.delete(old); }
    return result;
  }

  send(pair, texts) {
    const at = (name) => path.join(this.dir, pair, name);
    const model = { key: pair, model: at('model.bin'), lex: at('lex.bin'), vocabs: CATALOG.pairs[pair].vocabs.map((_, i) => at(`vocab${i}.spm`)) };
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => this.stop(new TranslateError('Dịch quá lâu, hãy thử đoạn ngắn hơn')), REPLY_MS);
      this.jobs.set(id, { resolve, reject, timer });
      this.start().postMessage({ id, model, texts });
    });
  }

  start() {
    clearTimeout(this.idle);
    if (this.worker) return this.worker;
    const worker = new Worker(path.join(__dirname, 'translate-worker.js'));
    this.worker = worker;
    worker.on('message', (m) => {
      const job = this.jobs.get(m.id);
      if (!job) return;
      this.jobs.delete(m.id);
      clearTimeout(job.timer);
      if (m.error !== undefined) {
        console.error('[translate]', m.error);
        job.reject(new TranslateError('Không dịch được đoạn này, hãy thử lại'));
        this.stop(); // the engine may be in a bad state: start afresh next time
        return;
      }
      job.resolve(m.texts);
      if (!this.jobs.size) { this.idle = setTimeout(() => this.stop(), IDLE_MS); this.idle.unref(); }
    });
    const died = (err) => { if (this.worker === worker) { console.error('[translate] engine stopped:', err); this.stop(); } };
    worker.on('error', died);
    worker.on('exit', died);
    return worker;
  }

  /** Ends the engine, which frees its memory. Unfinished jobs fail. */
  stop(err = new TranslateError('Không dịch được, hãy thử lại')) {
    clearTimeout(this.idle);
    const worker = this.worker;
    this.worker = null;
    for (const job of this.jobs.values()) { clearTimeout(job.timer); job.reject(err); }
    this.jobs.clear();
    if (worker) worker.terminate();
  }
}

module.exports = { Translator, TranslateError, PACKS, MAX_CHARS, isLang, filesOf };
