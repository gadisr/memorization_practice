import assert from 'node:assert/strict';
import { ACTIVE_ACCOUNT_KEY, COURSE_PROGRESS_KEY, accountProgressKey } from '../services/learning-path.js';
import {
  markActiveLessonVisited,
  readActiveCourseProgress,
  writeActiveAccountId
} from '../storage/course-progress-local.js';
import type { KeyValueStore } from '../services/learning-path.js';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: key => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    }
  };
}

const store = memoryStore();
markActiveLessonVisited(2, store);
assert.equal(readActiveCourseProgress(store).lastVisitedLesson, 2);
assert.ok(store.getItem(COURSE_PROGRESS_KEY));

writeActiveAccountId('learner-a', store);
markActiveLessonVisited(3, store);
assert.equal(readActiveCourseProgress(store).lastVisitedLesson, 3);
assert.equal(JSON.parse(store.getItem(COURSE_PROGRESS_KEY) ?? '{}').lastVisitedLesson, 2);
assert.equal(JSON.parse(store.getItem(accountProgressKey('learner-a')) ?? '{}').lastVisitedLesson, 3);

writeActiveAccountId('learner-b', store);
assert.equal(readActiveCourseProgress(store).lastVisitedLesson, null);
assert.equal(store.getItem(ACTIVE_ACCOUNT_KEY), 'learner-b');

console.log('course progress local tests passed');
