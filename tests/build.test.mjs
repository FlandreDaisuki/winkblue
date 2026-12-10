import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('ESM package entry exports the observer API', async () => {
  const api = await import('winkblue');
  assert.deepEqual(Object.keys(api).sort(), ['Winkblue', 'winkblue']);
  assert.ok(api.winkblue instanceof api.Winkblue);
  assert.ok(api.Winkblue.new() instanceof api.Winkblue);
});

test('UMD bundle exports the browser global', async () => {
  /** @type {{ Winkblue?: typeof import('winkblue') }} */
  const context = {};
  const code = await readFile(new URL('../dist/winkblue.umd.js', import.meta.url), 'utf8');
  runInNewContext(code, context);
  const api = context.Winkblue;
  assert.ok(api);
  assert.deepEqual(Object.keys(api).sort(), ['Winkblue', 'winkblue']);
  assert.ok(api.winkblue instanceof api.Winkblue);
  assert.ok(api.Winkblue.new() instanceof api.Winkblue);
});
