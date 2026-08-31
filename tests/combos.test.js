import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, beats, SINGLE, PAIR, TRIPLE, STRAIGHT, FLUSH, FULL_HOUSE, FOUR_OF_A_KIND, STRAIGHT_FLUSH } from '../shared/bigtwo/combos.js';
import { hand, card } from './helpers.js';

test('classifies every combination type', () => {
  assert.equal(classify(hand('3d')).type, SINGLE);
  assert.equal(classify(hand('3d 3c')).type, PAIR);
  assert.equal(classify(hand('3d 3c 3h')).type, TRIPLE);
  assert.equal(classify(hand('3d 4c 5h 6s 7d')).type, STRAIGHT);
  assert.equal(classify(hand('3d 7d 9d Jd 2d')).type, FLUSH);
  assert.equal(classify(hand('3d 3c 3h Jd Jc')).type, FULL_HOUSE);
  assert.equal(classify(hand('3d 3c 3h 3s Jc')).type, FOUR_OF_A_KIND);
  assert.equal(classify(hand('3d 4d 5d 6d 7d')).type, STRAIGHT_FLUSH);
  assert.equal(classify(hand('10d Jd Qd Kd Ad')).type, STRAIGHT_FLUSH);
});

test('rejects illegal selections', () => {
  assert.equal(classify([]), null);
  assert.equal(classify(hand('3d 4c')), null, 'mismatched pair');
  assert.equal(classify(hand('3d 4c 5h')), null, 'mismatched triple');
  assert.equal(classify(hand('3d 3c 3h 3s')), null, 'four cards is not a play');
  assert.equal(classify(hand('3d 4c 9h Js 2d')), null, 'random five cards');
  assert.equal(classify([3, 3]), null, 'duplicate card');
  assert.equal(classify([99]), null, 'out of range');
});

test('a 2 may not sit inside a straight', () => {
  assert.equal(classify(hand('Jd Qc Kh As 2d')), null);
  assert.equal(classify(hand('2d 3c 4h 5s 6d')), null);
  assert.equal(classify(hand('10d Jc Qh Ks Ad')).type, STRAIGHT);
});

test('singles compare by rank then suit', () => {
  assert.ok(beats(classify([card('3s')]), classify([card('3h')])));
  assert.ok(beats(classify([card('2d')]), classify([card('As')])));
  assert.ok(!beats(classify([card('3d')]), classify([card('3c')])));
});

test('pairs and triples compare by their high card', () => {
  assert.ok(beats(classify(hand('4d 4c')), classify(hand('3h 3s'))));
  assert.ok(beats(classify(hand('3h 3s')), classify(hand('3d 3c'))), 'suit breaks the tie');
  assert.ok(beats(classify(hand('4d 4c 4h')), classify(hand('3d 3c 3h'))));
});

test('five-card categories are ordered straight < flush < full house < quads < straight flush', () => {
  const straight = classify(hand('3d 4c 5h 6s 7d'));
  const flush = classify(hand('3d 5d 7d 9d Jd'));
  const full = classify(hand('3d 3c 3h 4d 4c'));
  const quads = classify(hand('3d 3c 3h 3s 4c'));
  const sf = classify(hand('3d 4d 5d 6d 7d'));
  const ordered = [straight, flush, full, quads, sf];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = 0; j < ordered.length; j++) {
      assert.equal(beats(ordered[i], ordered[j]), i > j, `${ordered[i].type} vs ${ordered[j].type}`);
    }
  }
});

test('flushes compare by suit first, then by high card', () => {
  const lowSuitHighCard = classify(hand('3d 5d 7d 9d 2d'));
  const highSuitLowCard = classify(hand('3c 5c 7c 9c Jc'));
  assert.ok(beats(highSuitLowCard, lowSuitHighCard));
  const sameSuitLower = classify(hand('3d 5d 7d 9d Ad'));
  assert.ok(beats(lowSuitHighCard, sameSuitLower), 'same suit falls back to the high card');
  assert.ok(!beats(sameSuitLower, lowSuitHighCard));
});

test('full houses compare by the triple, quads by the four', () => {
  assert.ok(beats(classify(hand('4d 4c 4h 3d 3c')), classify(hand('3d 3c 3h Ad Ac'))));
  assert.ok(beats(classify(hand('4d 4c 4h 4s 3d')), classify(hand('3d 3c 3h 3s Ad'))));
});

test('combinations of different sizes never beat each other', () => {
  assert.ok(!beats(classify(hand('3d 4d 5d 6d 7d')), classify([card('2s')])));
  assert.ok(!beats(classify([card('2s')]), classify(hand('3d 4d 5d 6d 7d'))));
});
