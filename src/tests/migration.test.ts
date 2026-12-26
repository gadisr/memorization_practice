import assert from 'node:assert/strict';
import { keepUnmigrated } from '../services/learning-path.js';

const local = [
  { id: 'kept-because-upload-failed' },
  { id: 'uploaded' }
];

assert.deepEqual(keepUnmigrated(local, ['uploaded']), [{ id: 'kept-because-upload-failed' }]);
assert.deepEqual(keepUnmigrated(local, []), local);
assert.deepEqual(keepUnmigrated(local, ['kept-because-upload-failed', 'uploaded']), []);

console.log('migration tests passed');
