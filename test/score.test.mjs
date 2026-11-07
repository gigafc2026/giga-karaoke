import test from 'node:test';
import assert from 'node:assert/strict';

import { buildScore, starsText } from '../src/renderer/js/score.mjs';

test('skor acak berada pada rentang wajar', () => {
  const low = buildScore({ mode: 'random', random: () => 0 });
  const high = buildScore({ mode: 'random', random: () => 0.999 });
  assert.equal(low.value, 55);
  assert.ok(high.value >= 95 && high.value <= 100, `skor tinggi tidak wajar: ${high.value}`);
  assert.ok(low.stars >= 1 && low.stars <= 5);
});

test('mode mic memakai level mikrofon untuk skor', () => {
  const quiet = buildScore({
    mode: 'mic',
    micActive: true,
    samples: new Array(40).fill(0.002),
    random: () => 0.5,
  });
  const loud = buildScore({
    mode: 'mic',
    micActive: true,
    samples: new Array(40).fill(0.12),
    random: () => 0.5,
  });
  assert.ok(loud.value > quiet.value);
  assert.ok(loud.value <= 100);
  assert.ok(quiet.value >= 20);
});

test('mode mic jatuh ke skor acak saat mikrofon mati', () => {
  const score = buildScore({ mode: 'mic', micActive: false, samples: [], random: () => 0.5 });
  assert.ok(score.value >= 55 && score.value <= 99);
});

test('label mengikuti tingkatan skor', () => {
  const score = buildScore({ mode: 'random', random: () => 0.99 });
  assert.equal(score.label, 'Juara!');
  assert.equal(score.stars, 5);
  assert.equal(starsText(3), '★★★☆☆');
});
