import test from 'node:test';
import assert from 'node:assert/strict';
import { legalMoves, hasLegalMove, validatePlay, allCombos, combinations } from '../shared/bigtwo/rules.js';
import { classify } from '../shared/bigtwo/combos.js';
import { THREE_OF_DIAMONDS } from '../shared/bigtwo/cards.js';
import { hand } from './helpers.js';

test('combinations enumerates every subset of the requested size', () => {
  assert.equal([...combinations([1, 2, 3, 4, 5], 2)].length, 10);
  assert.equal([...combinations([1, 2, 3], 4)].length, 0);
  assert.deepEqual([...combinations([1, 2, 3], 3)], [[1, 2, 3]]);
});

test('allCombos finds every playable combination in a hand', () => {
  // The diamonds run 3-4-5-6-7 (a straight flush) plus a loose 9 that makes a
  // plain flush possible too.
  const h = hand('3d 3c 3h 4d 5d 6d 7d 9d');
  const types = new Set(allCombos(h).map((c) => c.type));
  assert.ok(types.has('single'));
  assert.ok(types.has('pair'));
  assert.ok(types.has('triple'));
  assert.ok(types.has('straight'));
  assert.ok(types.has('flush'));
  assert.ok(types.has('straightFlush'));
  assert.ok(allCombos(h, 5).every((c) => c.size === 5), 'size filter is respected');
});

test('answers to a trick are the same size and strictly stronger', () => {
  const h = hand('3d 3c 4h 4s 2d 2c');
  const trick = classify(hand('4d 4c'));
  const moves = legalMoves(h, trick);
  assert.ok(moves.length > 0);
  assert.ok(moves.every((m) => m.size === 2));
  assert.ok(moves.every((m) => m.key > trick.key));
  assert.ok(!moves.some((m) => m.cards.includes(hand('3d')[0])), 'a lower pair is not offered');
});

test('a hand with nothing stronger has no legal move', () => {
  const h = hand('3d 3c 4h 5s');
  const trick = classify(hand('2d 2c'));
  assert.equal(hasLegalMove(h, trick), false);
  assert.deepEqual(legalMoves(h, trick), []);
});

test('the opening play is restricted to combinations holding the 3 of diamonds', () => {
  const h = hand('3d 3c 4h 5s 9d');
  const moves = legalMoves(h, null, THREE_OF_DIAMONDS);
  assert.ok(moves.length > 0);
  assert.ok(moves.every((m) => m.cards.includes(THREE_OF_DIAMONDS)));
});

test('validatePlay reports a usable error for each kind of illegal play', () => {
  const h = hand('3d 3c 4h 5s');
  assert.match(validatePlay(h, [], null).error, /at least one card/);
  assert.match(validatePlay(h, hand('2s'), null).error, /do not hold/);
  assert.match(validatePlay(h, hand('3d 4h'), null).error, /valid combination/);
  assert.match(validatePlay(h, hand('4h'), null, THREE_OF_DIAMONDS).error, /3 of diamonds/);
  assert.match(validatePlay(h, hand('4h'), classify(hand('5d 5c'))).error, /must play 2 cards/i);
  assert.match(validatePlay(h, hand('4h'), classify(hand('9d'))).error, /does not beat/);
  assert.equal(validatePlay(h, hand('3d 3c'), null).ok, true);
});
