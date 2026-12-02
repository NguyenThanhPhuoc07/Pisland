'use strict';
const fs = require('fs');
const path = require('path');
const { makePng } = require('../src/main/icon');

const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, makePng(256));
console.log('wrote', out);
