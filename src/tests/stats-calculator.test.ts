import assert from 'node:assert/strict';
import { calculateDrillGroupStats } from '../services/stats-calculator.js';

const empty = calculateDrillGroupStats([]);
assert.deepEqual(empty, { sessionCount: 0, avgTime: 0, avgAccuracy: 0, bestTime: 0 });

const notationOnly = calculateDrillGroupStats([
  { averageTime: 0.54, accuracy: 0 },
  { averageTime: 1.2, accuracy: 50 }
]);
assert.equal(notationOnly.sessionCount, 2);
assert.equal(notationOnly.avgTime, (0.54 + 1.2) / 2);
assert.equal(notationOnly.avgAccuracy, 25);
assert.equal(notationOnly.bestTime, 0.54);

const mixedSolve = calculateDrillGroupStats([{ averageTime: 2, accuracy: 80 }]);
const mixedNotation = calculateDrillGroupStats([{ averageTime: 0.4, accuracy: 90 }]);
assert.equal(mixedSolve.sessionCount, 1);
assert.equal(mixedSolve.avgTime, 2);
assert.equal(mixedSolve.avgAccuracy, 80);
assert.equal(mixedSolve.bestTime, 2);
assert.equal(mixedNotation.avgTime, 0.4);
assert.equal(mixedNotation.avgAccuracy, 90);

console.log('stats-calculator tests passed');
