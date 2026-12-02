'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { MediaBridge } = require('../src/main/media');

const line = (o) => JSON.stringify({ type: 'state', available: true, title: 'Song', artist: 'A', status: 'playing',
  position: 10, duration: 200, updatedAt: 1000, volume: 0.5, canToggle: true, canNext: true, canPrev: true,
  canSeek: true, isSpotify: true, artKey: 'k1', ...o });

test('parses state lines and keeps album art across updates', () => {
  const m = new MediaBridge();
  const seen = [];
  m.on('change', (s) => seen.push(s));
  m.onLine(line({ art: 'data:image/png;base64,AAA' }));
  m.onLine(line({ position: 14 })); // no art field: same track keeps its art
  m.onLine(line({ title: 'Other', artKey: 'k2' })); // new track without art yet: art cleared
  m.onLine('not json');
  m.onLine(JSON.stringify({ type: 'state', available: false }));
  assert.equal(seen.length, 4);
  assert.equal(seen[0].art, 'data:image/png;base64,AAA');
  assert.equal(seen[1].art, 'data:image/png;base64,AAA');
  assert.equal(seen[1].position, 14);
  assert.equal(seen[2].art, '');
  assert.deepEqual(seen[3], { available: false });
});

test('commands are validated before reaching the helper', () => {
  const m = new MediaBridge();
  const written = [];
  m.proc = { stdin: { write: (s) => written.push(s) } };
  assert.equal(m.command('toggle'), true);
  assert.equal(m.command('volume', 1.7), true);
  assert.equal(m.command('seek', 42.123), true);
  assert.equal(m.command('seek', -1), false);
  assert.equal(m.command('rm -rf'), false);
  assert.equal(m.command('volume', 'abc'), false);
  assert.deepEqual(written, ['toggle\n', 'volume 1.000\n', 'seek 42.12\n']);
});

test('flags media sessions as unsupported on old Windows', () => {
  const m = new MediaBridge();
  m.onLine(JSON.stringify({ type: 'unsupported', message: 'old' }));
  assert.equal(m.unsupported, true);
});

test('reports full-screen apps and can switch media off', () => {
  const m = new MediaBridge();
  const env = [];
  const changes = [];
  const written = [];
  m.proc = { stdin: { write: (s) => written.push(s) } };
  m.on('env', (e) => env.push(e));
  m.on('change', (s) => changes.push(s));
  m.onLine(JSON.stringify({ type: 'env', fullscreen: true }));
  m.onLine(JSON.stringify({ type: 'env', fullscreen: false }));
  assert.deepEqual(env, [{ fullscreen: true }, { fullscreen: false }]);

  m.setEnabled(false);
  assert.deepEqual(written, ['media off\n']);
  assert.deepEqual(changes.pop(), { available: false });
  m.onLine(line({})); // late state from the helper is ignored while off
  assert.equal(changes.length, 0);
  m.setEnabled(true);
  assert.equal(written[1], 'media on\n');
  assert.equal(m.command('media', false), true);
  assert.equal(written[2], 'media off\n');
});
