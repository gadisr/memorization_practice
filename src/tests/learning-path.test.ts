import assert from 'node:assert/strict';
import {
  COURSE_PROGRESS_KEY,
  DRILL_CTA_LABEL,
  FIRST_SOLVE_LESSON,
  LEGACY_COURSE_PROGRESS_KEY,
  PRACTICE_LESSON,
  PREVIOUS_COURSE_PROGRESS_KEY,
  START_LEARNING_LABEL,
  getContinueLesson,
  getHomeStartCta,
  FIND_LESSON_LABEL,
  accountProgressKey,
  keepUnmigrated,
  markLessonComplete,
  mergeCourseProgress,
  markLessonVisited,
  migrateLegacyCourseProgress,
  migratePreviousCourseProgress,
  parseCourseProgress,
  readCourseProgress,
  startCourse,
  type KeyValueStore
} from '../services/learning-path.js';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = { ...initial };
  return {
    getItem: key => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    }
  };
}

assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).label, START_LEARNING_LABEL);
assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).kind, 'learn');
assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).href, '/intro.html');
assert.equal(getHomeStartCta(1, 0, parseCourseProgress(null)).label, DRILL_CTA_LABEL);
assert.equal(getHomeStartCta(0, 1, parseCourseProgress(null)).kind, 'drills');
assert.equal(getHomeStartCta(0, 1, parseCourseProgress(null), true).label, FIND_LESSON_LABEL);
assert.equal(getHomeStartCta(0, 1, parseCourseProgress(null), true).kind, 'find-lesson');

const store = memoryStore();
startCourse(store);
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).label, 'Continue: 1. Solving the cube piece by piece');
assert.equal(store.getItem(LEGACY_COURSE_PROGRESS_KEY), null);

markLessonComplete(store, 1);
markLessonVisited(store, 2);
assert.equal(getContinueLesson(readCourseProgress(store))?.number, 2);
markLessonVisited(store, 3);
assert.equal(getContinueLesson(readCourseProgress(store))?.number, 3);
assert.equal(readCourseProgress(store).completedLessons.includes(2), false);

const jumpStore = memoryStore();
markLessonVisited(jumpStore, 5);
assert.equal(getContinueLesson(readCourseProgress(jumpStore))?.number, 5);
markLessonComplete(jumpStore, 5);
assert.equal(getContinueLesson(readCourseProgress(jumpStore))?.number, 6);

const withOldSkills = parseCourseProgress(JSON.stringify({
  started: true,
  completedLessons: [1],
  knownSkills: ['read'],
  lastVisitedLesson: 1
}));
assert.deepEqual(withOldSkills.completedLessons, [1]);
assert.equal(withOldSkills.lastVisitedLesson, 1);
assert.equal('knownSkills' in withOldSkills, false);

const migrated = migrateLegacyCourseProgress(JSON.stringify({
  started: true,
  completedLessons: [1, 2, 3, 4],
  knownSkills: ['read'],
  lastVisitedLesson: 4
}));
assert.deepEqual(migrated.completedLessons, [1, 2, 3, 4]);
assert.equal(migrated.lastVisitedLesson, 4);

const previous = migratePreviousCourseProgress(JSON.stringify({
  started: true,
  completedLessons: [1, 2, 3, 8],
  knownSkills: [],
  lastVisitedLesson: 8
}));
assert.deepEqual(previous.completedLessons, [1, 2, 7, 8]);
assert.equal(previous.lastVisitedLesson, 7);

const previousStore = memoryStore({
  [PREVIOUS_COURSE_PROGRESS_KEY]: JSON.stringify({
    started: true,
    completedLessons: [1, 2, 3],
    knownSkills: [],
    lastVisitedLesson: 4
  })
});
const convertedPrevious = readCourseProgress(previousStore);
assert.deepEqual(convertedPrevious.completedLessons, [1, 2]);
assert.equal(convertedPrevious.lastVisitedLesson, 3);
assert.ok(previousStore.getItem(COURSE_PROGRESS_KEY));

const legacyStore = memoryStore({
  [LEGACY_COURSE_PROGRESS_KEY]: JSON.stringify({
    started: true,
    completedLessons: [1, 2, 3],
    knownSkills: [],
    lastVisitedLesson: 4
  })
});
const converted = readCourseProgress(legacyStore);
assert.deepEqual(converted.completedLessons, [1, 2, 3]);
assert.equal(converted.lastVisitedLesson, 4);
assert.ok(legacyStore.getItem(COURSE_PROGRESS_KEY));

legacyStore.setItem(LEGACY_COURSE_PROGRESS_KEY, JSON.stringify({
  started: true,
  completedLessons: [1, 2, 3, 4, 5, 6, 7, 8],
  knownSkills: [],
  lastVisitedLesson: 8
}));
assert.deepEqual(readCourseProgress(legacyStore).completedLessons, [1, 2, 3]);
assert.equal(readCourseProgress(legacyStore).lastVisitedLesson, 4);

const oldestComplete = migrateLegacyCourseProgress(JSON.stringify({
  started: true,
  completedLessons: [7, 8],
  knownSkills: [],
  lastVisitedLesson: 8
}));
assert.deepEqual(oldestComplete.completedLessons, [7, 8, 9]);
assert.equal(oldestComplete.lastVisitedLesson, 9);

const alreadyCurrent = parseCourseProgress(JSON.stringify({
  started: true,
  completedLessons: [1, 2, 3],
  knownSkills: [],
  lastVisitedLesson: 3
}));
assert.deepEqual(alreadyCurrent.completedLessons, [1, 2, 3]);
assert.equal(alreadyCurrent.lastVisitedLesson, 3);

markLessonComplete(store, FIRST_SOLVE_LESSON);
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).label, 'Continue: 10. Practice and troubleshooting');
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).href, '/guides/practice-and-troubleshooting.html');
markLessonComplete(store, PRACTICE_LESSON);
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).kind, 'drills');

assert.deepEqual(
  keepUnmigrated([{ id: 'a' }, { id: 'b' }], ['a']),
  [{ id: 'b' }]
);

const merged = mergeCourseProgress(
  { started: true, completedLessons: [1], lastVisitedLesson: 2, lastVisitedAt: '2026-12-01T00:00:00.000Z' },
  { started: true, completedLessons: [3], lastVisitedLesson: 3, lastVisitedAt: '2026-12-02T00:00:00.000Z' }
);
assert.deepEqual(merged.completedLessons, [1, 3]);
assert.equal(merged.lastVisitedLesson, 3);
assert.equal(merged.completedLessons.includes(2), false);

const guestStore = memoryStore();
const accountA = memoryStore();
markLessonVisited(guestStore, 2);
markLessonVisited(accountA, 4);
assert.equal(readCourseProgress(guestStore).lastVisitedLesson, 2);
assert.equal(accountA.getItem(accountProgressKey('learner-a')), null);

console.log('learning-path tests passed');
