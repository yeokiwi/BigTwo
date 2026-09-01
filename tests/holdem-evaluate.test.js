import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluate,
  evaluateFive,
  HIGH_CARD,
  PAIR,
  TWO_PAIR,
  THREE_OF_A_KIND,
  STRAIGHT,
  FLUSH,
  FULL_HOUSE,
  FOUR_OF_A_KIND,
  STRAIGHT_FLUSH,
  CATEGORY_NAMES,
} from '../shared/holdem/evaluate.js';
import { phand } from './holdem-helpers.js';

const cat = (codes) => evaluate(phand(codes)).category;
const best = (codes) => evaluate(phand(codes));

test('every category is recognised from seven cards', () => {
  assert.equal(cat('As Ks Qs Js 10s 2d 3c'), STRAIGHT_FLUSH);
  assert.equal(cat('7d 7c 7h 7s 2d 3c 9h'), FOUR_OF_A_KIND);
  assert.equal(cat('Ah Ad Ac Kh Kd 2c 3s'), FULL_HOUSE);
  assert.equal(cat('2h 5h 9h Jh Kh 3d 4c'), FLUSH);
  assert.equal(cat('5d 6c 7h 8s 9d Kc 2h'), STRAIGHT);
  assert.equal(cat('9d 9c 9h 2s 5d Kc 7h'), THREE_OF_A_KIND);
  assert.equal(cat('9d 9c 5h 5s 2d Kc 7h'), TWO_PAIR);
  assert.equal(cat('9d 9c 5h 2s 3d Kc 7h'), PAIR);
  assert.equal(cat('9d 4c 5h 2s 3d Kc 7h'), HIGH_CARD);
});

test('the wheel is a five-high straight', () => {
  const wheel = best('Ad 5c 4h 3s 2d 9c Kh');
  assert.equal(wheel.category, STRAIGHT);
  assert.equal(wheel.name, 'Straight, 5 high');
  // ...and it loses to any higher straight.
  assert.ok(best('6d 5c 4h 3s 2d 9c Kh').score > wheel.score);
});

test('a steel wheel is a straight flush', () => {
  const hand = best('Ad 5d 4d 3d 2d 9c Kh');
  assert.equal(hand.category, STRAIGHT_FLUSH);
  assert.equal(hand.name, 'Straight Flush, 5 high');
});

test('an ace-high straight flush is a royal flush', () => {
  assert.equal(best('Ah Kh Qh Jh 10h 2c 3d').name, 'Royal Flush');
});

test('categories rank in the standard order', () => {
  const ladder = [
    '9d 4c 5h 2s 3d',   // high card
    '9d 9c 5h 2s 3d',   // pair
    '9d 9c 5h 5s 3d',   // two pair
    '9d 9c 9h 5s 3d',   // trips
    '5d 6c 7h 8s 9d',   // straight
    '2h 5h 9h Jh Kh',   // flush
    '9d 9c 9h 5s 5d',   // full house
    '9d 9c 9h 9s 5d',   // quads
    '5h 6h 7h 8h 9h',   // straight flush
  ];
  const scores = ladder.map((codes) => evaluateFive(phand(codes)).score);
  for (let i = 1; i < scores.length; i++) {
    assert.ok(scores[i] > scores[i - 1], `${CATEGORY_NAMES[i]} must beat ${CATEGORY_NAMES[i - 1]}`);
  }
});

test('hands in the same category are separated by their kickers', () => {
  assert.ok(best('Ad Ac 9h 8s 2d').score > best('Ad Ac 9h 7s 2d').score, 'better kicker wins');
  assert.ok(best('Ad Ac Kh Ks 2d').score > best('Ad Ac Qh Qs 2d').score, 'higher second pair wins');
  assert.ok(best('Ad Ac Ah Ks Kd').score > best('Kd Kc Kh As Ad').score, 'the trips decide a full house');
  assert.ok(best('Ah Qh 9h 5h 3h').score > best('Ah Jh 9h 5h 3h').score, 'flushes compare card by card');
  assert.equal(best('Ad Ac 9h 8s 2d').score, best('Ah As 9d 8c 2h').score, 'suits never break a tie');
});

test('the best five of seven are picked, not the first five', () => {
  const hand = best('2c 3d Ah Ad As Kh Kd');
  assert.equal(hand.category, FULL_HOUSE);
  assert.equal(hand.name, 'Full House, Aces over Kings');
  assert.equal(hand.cards.length, 5);
  assert.ok(!hand.cards.includes(phand('2c')[0]), 'the junk cards are left out');
});

test('evaluate refuses fewer than five cards', () => {
  assert.throws(() => evaluate(phand('Ah Kh')), /at least five/);
});
