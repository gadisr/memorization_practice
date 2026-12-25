import assert from 'node:assert/strict';
import {
  COURSE_PROGRESS_KEY,
  DRILL_CTA_LABEL,
  FIRST_SOLVE_LESSON,
  LEGACY_COURSE_PROGRESS_KEY,
  PRACTICE_LESSON,
  SKILL_LESSONS,
  START_LEARNING_LABEL,
  getContinueLesson,
  getHomeStartCta,
  keepUnmigrated,
  markLessonComplete,
  markLessonVisited,
  markSkillKnown,
  migrateLegacyCourseProgress,
  parseCourseProgress,
  readCourseProgress,
  skippedLessonNumbers,
  startCourse,
  unmarkSkillKnown,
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

assert.deepEqual(SKILL_LESSONS.read, [3, 4, 5]);
assert.deepEqual(SKILL_LESSONS.remember, [6]);
assert.deepEqual(SKILL_LESSONS.execute, [7, 8]);

assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).label, START_LEARNING_LABEL);
assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).kind, 'learn');
assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).href, '/intro.html');
assert.equal(getHomeStartCta(1, 0, parseCourseProgress(null)).label, DRILL_CTA_LABEL);
assert.equal(getHomeStartCta(0, 1, parseCourseProgress(null)).kind, 'drills');

const store = memoryStore();
startCourse(store);
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).label, 'Continue: 1. Introduction');
assert.equal(store.getItem(LEGACY_COURSE_PROGRESS_KEY), null);

markLessonComplete(store, 1);
markLessonVisited(store, 2);
assert.equal(getContinueLesson(readCourseProgress(store))?.number, 2);
markLessonVisited(store, 3);
assert.equal(getContinueLesson(readCourseProgress(store))?.number, 3);
assert.equal(readCourseProgress(store).completedLessons.includes(2), false);

const readStore = memoryStore();
startCourse(readStore);
markSkillKnown(readStore, 'read');
assert.deepEqual(readCourseProgress(readStore).completedLessons, []);
assert.deepEqual(skippedLessonNumbers(readCourseProgress(readStore)), [3, 4, 5]);
assert.equal(getContinueLesson(readCourseProgress(readStore))?.number, 1);
markLessonComplete(readStore, 1);
markLessonComplete(readStore, 2);
assert.equal(getHomeStartCta(0, 0, readCourseProgress(readStore)).href, '/guides/improve-visualization-memory.html');
unmarkSkillKnown(readStore, 'read');
assert.equal(getContinueLesson(readCourseProgress(readStore))?.number, 3);

const migrated = migrateLegacyCourseProgress(JSON.stringify({
  started: true,
  completedLessons: [1, 2, 3, 4],
  knownSkills: ['read'],
  lastVisitedLesson: 4
}));
assert.deepEqual(migrated.completedLessons, [1, 2]);
assert.equal(migrated.lastVisitedLesson, 5);
assert.deepEqual(skippedLessonNumbers(migrated), [3, 4, 5]);

const legacyStore = memoryStore({
  [LEGACY_COURSE_PROGRESS_KEY]: JSON.stringify({
    started: true,
    completedLessons: [1, 2, 3],
    knownSkills: [],
    lastVisitedLesson: 4
  })
});
const converted = readCourseProgress(legacyStore);
assert.deepEqual(converted.completedLessons, [1, 2, 3, 4]);
assert.equal(converted.lastVisitedLesson, 5);
assert.ok(legacyStore.getItem(COURSE_PROGRESS_KEY));

legacyStore.setItem(LEGACY_COURSE_PROGRESS_KEY, JSON.stringify({
  started: true,
  completedLessons: [1, 2, 3, 4, 5, 6, 7, 8],
  knownSkills: [],
  lastVisitedLesson: 8
}));
assert.deepEqual(readCourseProgress(legacyStore).completedLessons, [1, 2, 3, 4]);
assert.equal(readCourseProgress(legacyStore).lastVisitedLesson, 5);

const alreadyCurrent = parseCourseProgress(JSON.stringify({
  started: true,
  completedLessons: [1, 2, 3],
  knownSkills: [],
  lastVisitedLesson: 3
}));
assert.deepEqual(alreadyCurrent.completedLessons, [1, 2, 3]);
assert.equal(alreadyCurrent.lastVisitedLesson, 3);

const allSkills = memoryStore();
markSkillKnown(allSkills, 'read');
markSkillKnown(allSkills, 'remember');
markSkillKnown(allSkills, 'execute');
markLessonComplete(allSkills, 1);
markLessonComplete(allSkills, 2);
assert.equal(getContinueLesson(readCourseProgress(allSkills))?.number, 9);

markLessonComplete(store, FIRST_SOLVE_LESSON);
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).label, 'Continue: 10. Practice and troubleshooting');
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).href, '/guides/practice-and-troubleshooting.html');
markLessonComplete(store, PRACTICE_LESSON);
assert.equal(getHomeStartCta(0, 0, readCourseProgress(store)).kind, 'drills');

assert.deepEqual(
  keepUnmigrated([{ id: 'a' }, { id: 'b' }], ['a']),
  [{ id: 'b' }]
);

console.log('learning-path tests passed');
