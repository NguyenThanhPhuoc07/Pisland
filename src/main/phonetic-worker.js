'use strict';

// in:  { id, text, lang }
// out: { id, said } ('' when there is nothing to show)

const { parentPort } = require('node:worker_threads');
const { phonetic } = require('./phonetic-core');

parentPort.on('message', async ({ id, text, lang }) => {
  const said = await phonetic(text, lang).catch((err) => { console.error('[phonetic]', err); return ''; });
  parentPort.postMessage({ id, said });
});
