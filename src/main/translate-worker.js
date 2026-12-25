'use strict';

// Runs Mozilla's Bergamot translation engine (WebAssembly) in a worker thread, so translating
// never freezes Pisland and ending the thread gives all its memory back.
// in:  { id, model: { key, model, lex, vocabs: [file, …] }, texts }
// out: { id, texts } or { id, error }

const { parentPort } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Entry points the engine imports under one name and exports under another: Firefox has faster
// built-in versions, elsewhere its own are used.
const GEMM = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};

const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;

function loadEngine() {
  const dir = path.join(path.dirname(require.resolve('@browsermt/bergamot-translator/package.json')), 'worker');
  return new Promise((resolve, reject) => {
    const Module = {
      print: () => {},
      printErr: (line) => console.error('[translate engine]', line),
      onAbort: (why) => reject(new Error(`engine aborted: ${why}`)),
      onRuntimeInitialized: () => resolve(Module),
      instantiateWasm: (info, accept) => {
        const gemm = Object.fromEntries(Object.entries(GEMM).map(([name, own]) => [name, (...a) => Module.asm[own](...a)]));
        WebAssembly.instantiate(fs.readFileSync(path.join(dir, 'bergamot-translator-worker.wasm')), { ...info, wasm_gemm: gemm })
          .then(({ instance }) => accept(instance)).catch(reject);
        return {};
      },
    };
    // the generated glue script expects to run in a browser worker, with a global Module
    globalThis.Module = Module;
    globalThis.self = globalThis;
    globalThis.importScripts = () => {};
    globalThis.location = { href: '' };
    vm.runInThisContext(fs.readFileSync(path.join(dir, 'bergamot-translator-worker.js'), 'utf8'));
  });
}

let engine = null; // Promise<{ M, service }>
const models = new Map(); // key -> TranslationModel, least recently used first

async function getEngine() {
  if (!engine) engine = loadEngine().then((M) => ({ M, service: new M.BlockingService({ cacheSize: 0 }) }));
  return engine;
}

function memory(M, file, align) {
  const bytes = fs.readFileSync(file);
  const mem = new M.AlignedMemory(bytes.length, align);
  mem.getByteArrayView().set(bytes);
  return mem;
}

function getModel(M, step) {
  let model = models.get(step.key);
  if (model) models.delete(step.key); // re-added below as the most recent
  else {
    const vocabs = new M.AlignedMemoryList();
    step.vocabs.forEach((f) => vocabs.push_back(memory(M, f, 64)));
    model = new M.TranslationModel(CONFIG, memory(M, step.model, 256), memory(M, step.lex, 64), vocabs, null);
  }
  models.set(step.key, model);
  return model;
}

async function translate({ model: step, texts }) {
  const { M, service } = await getEngine();
  const model = getModel(M, step);
  while (models.size > 2) { // two cover a translation that runs through English; free the rest
    const [key, old] = models.entries().next().value;
    models.delete(key);
    old.delete();
  }
  const input = new M.VectorString();
  const options = new M.VectorResponseOptions();
  texts.forEach((t) => {
    input.push_back(t);
    options.push_back({ qualityScores: false, alignment: false, html: false });
  });
  const out = service.translate(model, input, options);
  const result = texts.map((_, i) => out.get(i).getTranslatedText());
  input.delete(); options.delete(); out.delete();
  return result;
}

let queue = Promise.resolve();
parentPort.on('message', (job) => {
  queue = queue.then(async () => {
    try { parentPort.postMessage({ id: job.id, texts: await translate(job) }); } catch (err) {
      parentPort.postMessage({ id: job.id, error: String((err && err.message) || err) });
    }
  });
});
