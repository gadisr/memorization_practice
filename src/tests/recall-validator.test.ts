import assert from 'node:assert/strict';
import { DrillType } from '../types.js';
import { parseLetterRecallInput, validateLetterRecall } from '../services/recall-validator.js';

const productionEdgeLetters = ['a', 'h', 'r', 'c', 's', 'e', 'p', 'q', 'f', 'i', 't', 'l'];

assert.deepEqual(parseLetterRecallInput('A H R C'), ['A', 'H', 'R', 'C']);
assert.deepEqual(parseLetterRecallInput('ahrc'), ['a', 'h', 'r', 'c']);
assert.deepEqual(parseLetterRecallInput('a,h;r|c'), ['a', 'h', 'r', 'c']);

const productionUppercase = validateLetterRecall(
  'A H R C S E P Q F I T L',
  productionEdgeLetters,
  DrillType.EDGE_MEMORIZATION
);
assert.equal(productionUppercase.accuracy, 100);
assert.deepEqual(productionUppercase.correctPairs, productionEdgeLetters);
assert.deepEqual(productionUppercase.incorrectPairs, []);
assert.deepEqual(productionUppercase.missedPairs, []);
assert.deepEqual(productionUppercase.extraPairs, []);

const lowercaseEdges = validateLetterRecall(
  'a h r c s e p q f i t l',
  productionEdgeLetters,
  DrillType.EDGE_MEMORIZATION
);
assert.equal(lowercaseEdges.accuracy, 100);
assert.deepEqual(lowercaseEdges.correctPairs, productionEdgeLetters);

const compactMixedEdges = validateLetterRecall(
  'AhRcSePqFiTl',
  productionEdgeLetters,
  DrillType.EDGE_MEMORIZATION
);
assert.equal(compactMixedEdges.accuracy, 100);

const wrongEdgeLetter = validateLetterRecall(
  'A H R C S E P Q F I T X',
  productionEdgeLetters,
  DrillType.EDGE_MEMORIZATION
);
assert.equal(wrongEdgeLetter.accuracy, (11 / 12) * 100);
assert.deepEqual(wrongEdgeLetter.correctPairs, productionEdgeLetters.slice(0, 11));
assert.deepEqual(wrongEdgeLetter.incorrectPairs, ['l']);
assert.deepEqual(wrongEdgeLetter.missedPairs, []);

const missedEdgeLetter = validateLetterRecall(
  'A H R C S E P Q F I T',
  productionEdgeLetters,
  DrillType.EDGE_MEMORIZATION
);
assert.equal(missedEdgeLetter.accuracy, (11 / 12) * 100);
assert.deepEqual(missedEdgeLetter.missedPairs, ['l']);

const extraEdgeLetter = validateLetterRecall(
  'A H R C S E P Q F I T L X',
  productionEdgeLetters,
  DrillType.EDGE_MEMORIZATION
);
assert.equal(extraEdgeLetter.accuracy, 100);
assert.deepEqual(extraEdgeLetter.extraPairs, ['X']);

const cornerLetters = ['A', 'B', 'C', 'D'];

const lowercaseCorners = validateLetterRecall(
  'a b c d',
  cornerLetters,
  DrillType.CORNER_MEMORIZATION
);
assert.equal(lowercaseCorners.accuracy, 100);
assert.deepEqual(lowercaseCorners.correctPairs, cornerLetters);
assert.deepEqual(lowercaseCorners.incorrectPairs, []);
assert.deepEqual(lowercaseCorners.missedPairs, []);

const uppercaseCorners = validateLetterRecall(
  'ABCD',
  cornerLetters,
  DrillType.CORNER_MEMORIZATION
);
assert.equal(uppercaseCorners.accuracy, 100);
assert.deepEqual(uppercaseCorners.correctPairs, cornerLetters);

const mixedCorners = validateLetterRecall(
  'a B c D',
  cornerLetters,
  DrillType.CORNER_MEMORIZATION
);
assert.equal(mixedCorners.accuracy, 100);

const wrongCornerLetter = validateLetterRecall(
  'a b c x',
  cornerLetters,
  DrillType.CORNER_MEMORIZATION
);
assert.equal(wrongCornerLetter.accuracy, 75);
assert.deepEqual(wrongCornerLetter.incorrectPairs, ['D']);

console.log('recall-validator tests passed');
