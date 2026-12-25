'use strict';

// Asks phonetic-worker.js how a text is pronounced. The worker ends when it has been idle, which
// gives back the memory of its dictionaries (the Japanese one takes the most).

const { Worker } = require('node:worker_threads');
const path = require('node:path');

const IDLE_MS = 90_000;
const REPLY_MS = 10_000;
const MAX_CHARS = 80;

class Phonetics {
  constructor(file = path.join(__dirname, 'phonetic-worker.js')) {
    this.file = file;
    this.worker = null;
    this.jobs = new Map();
    this.nextId = 1;
    this.idle = null;
  }

  /** Resolves to '' when the language has none, the text is too long or something went wrong. */
  get(text, lang) {
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_CHARS) return Promise.resolve('');
    return new Promise((resolve) => {
      const id = this.nextId++;
      this.jobs.set(id, { resolve, timer: setTimeout(() => this.stop(), REPLY_MS) });
      this.start().postMessage({ id, text, lang: String(lang) });
    });
  }

  start() {
    clearTimeout(this.idle);
    if (this.worker) return this.worker;
    const worker = new Worker(this.file);
    this.worker = worker;
    worker.on('message', ({ id, said }) => {
      const job = this.jobs.get(id);
      if (!job) return;
      this.jobs.delete(id);
      clearTimeout(job.timer);
      job.resolve(said);
      if (!this.jobs.size) { this.idle = setTimeout(() => this.stop(), IDLE_MS); this.idle.unref(); }
    });
    const died = (err) => { if (this.worker === worker) { console.error('[phonetic] worker stopped:', err); this.stop(); } };
    worker.on('error', died);
    worker.on('exit', died);
    return worker;
  }

  stop() {
    clearTimeout(this.idle);
    const worker = this.worker;
    this.worker = null;
    for (const job of this.jobs.values()) { clearTimeout(job.timer); job.resolve(''); }
    this.jobs.clear();
    if (worker) worker.terminate();
  }
}

module.exports = { Phonetics };
