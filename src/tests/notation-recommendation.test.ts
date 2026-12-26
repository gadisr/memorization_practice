import assert from 'node:assert/strict';
import { DrillType } from '../types.js';
import { pickTransferEdge, recommendNextAction } from '../services/notation-recommendation.js';
import { collectPagedRecords } from '../services/session-paging.js';

assert.equal(recommendNextAction(0, 5, DrillType.EDGE_NOTATION_DRILL).action, 'review');
assert.equal(recommendNextAction(2, 5, DrillType.EDGE_NOTATION_DRILL).action, 'review');
assert.equal(recommendNextAction(3, 5, DrillType.EDGE_NOTATION_DRILL).action, 'retry');
assert.equal(recommendNextAction(4, 5, DrillType.EDGE_NOTATION_DRILL).action, 'continue');
assert.equal(recommendNextAction(5, 5, DrillType.EDGE_NOTATION_DRILL).action, 'continue');
assert.equal(recommendNextAction(0, 5, DrillType.CORNER_NOTATION_DRILL).action, 'retry');
assert.equal(recommendNextAction(14, 24, DrillType.EDGE_NOTATION_DRILL).action, 'review');
assert.equal(recommendNextAction(15, 24, DrillType.EDGE_NOTATION_DRILL).action, 'retry');
assert.equal(recommendNextAction(20, 24, DrillType.EDGE_NOTATION_DRILL).action, 'continue');

const transfer = pickTransferEdge(
  [
    { colors: ['white', 'green'] as [string, string], notation: 'c' },
    { colors: ['white', 'blue'] as [string, string], notation: 'a' }
  ],
  ['white', 'green']
);
assert.equal(transfer?.notation, 'a');

const pages = [
  [{ id: 'a' }, { id: 'b' }],
  [{ id: 'b' }, { id: 'c' }],
  [{ id: 'd' }]
];

async function checkPaging(): Promise<void> {
  const collected = await collectPagedRecords(async (skip, limit) => {
    const index = skip / limit;
    return pages[index] ?? [];
  }, 2);
  assert.deepEqual(collected.map(record => record.id), ['a', 'b', 'c', 'd']);
  console.log('notation recommendation and paging tests passed');
}

void checkPaging();
