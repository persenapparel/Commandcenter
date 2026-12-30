// Invoice and estimate number letters (doc-prefix.js). Default stays PA; only new numbers change.
// Run: node --test tests/doc-prefix.test.mjs   (no browser, no database)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const D = require('../doc-prefix.js');

test('nothing saved means PA-INV and PA-EST, exactly as before', () => {
  for (const content of [undefined, null, [], {}, [{ key: 'hero_title', value: 'x' }]]) {
    assert.equal(D.prefix('Invoice', content), 'PA-INV-');
    assert.equal(D.prefix('Estimate', content), 'PA-EST-');
  }
  assert.equal(D.prefix(undefined, []), 'PA-INV-', 'no type is an invoice, as before');
});

test('saved letters are used for new numbers only, from the content row', () => {
  const rows = [{ key: D.KEY, value: JSON.stringify({ letters: 'SPC' }) }];
  assert.equal(D.prefix('Invoice', rows), 'SPC-INV-');
  assert.equal(D.prefix('estimate', rows), 'SPC-EST-');
  assert.equal(D.example('Invoice', 'SPC'), 'SPC-INV-48271');
  assert.equal(D.example('Estimate', 'SPC'), 'SPC-EST-73914');
});

test('bad or broken saved values fall back to PA, never to a strange number', () => {
  for (const v of ['', 'x', '1AB', 'TOOLONG', 'S P', '<b>', '{"letters":"a-b"}', '{bad json', JSON.stringify({ letters: 7 })])
    assert.equal(D.prefix('Invoice', [{ key: D.KEY, value: v }]), 'PA-INV-', v);
});

test('letters are cleaned: capitals, 2 to 5, starting with a letter', () => {
  assert.equal(D.clean(' spc '), 'SPC');
  assert.equal(D.clean('S2'), 'S2');
  assert.equal(D.clean('ABCDE'), 'ABCDE');
  assert.equal(D.clean('A'), null);
  assert.equal(D.clean('2AB'), null);
  assert.equal(D.clean('AB-C'), null);
  assert.equal(D.value('spc'), '{"letters":"SPC"}');
  assert.throws(() => D.value('-'), /2 to 5 letters/);
});

test('the settings card shows what is in use and a preview, escaped', () => {
  const h = D.card([]);
  assert.match(h, /In use now: <b>PA-INV-48271<\/b> · <b>PA-EST-73914<\/b> \(the default\)/);
  assert.match(h, /Nothing changes until you press Save/);
  assert.doesNotMatch(h, /data-dp="reset"/, 'no reset button while on the default');
  assert.match(D.card([{ key: D.KEY, value: '{"letters":"SPC"}' }]), /data-dp="reset"/);
  assert.match(D.previewText('spc'), /SPC-INV-48271.*SPC-EST-73914/);
  assert.match(D.previewText('<x>'), /2 to 5 letters/);
});
