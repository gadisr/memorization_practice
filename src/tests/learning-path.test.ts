import assert from 'node:assert/strict';
import {
  DRILL_CTA_LABEL,
  SKILL_LESSONS,
  START_LEARNING_LABEL,
  getContinueLesson,
  getHomeStartCta,
  keepUnmigrated,
  markLessonComplete,
  markSkillKnown,
  parseCourseProgress,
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

assert.deepEqual(SKILL_LESSONS.read, [2, 3, 4]);
assert.deepEqual(SKILL_LESSONS.remember, [5]);
assert.deepEqual(SKILL_LESSONS.execute, [6, 7]);

assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).label, START_LEARNING_LABEL);
assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).kind, 'learn');
assert.equal(getHomeStartCta(0, 0, parseCourseProgress(null)).href, '/intro.html');
assert.equal(getHomeStartCta(1, 0, parseCourseProgress(null)).label, DRILL_CTA_LABEL);
assert.equal(getHomeStartCta(0, 1, parseCourseProgress(null)).kind, 'drills');

const store = memoryStore();
startCourse(store);
assert.equal(getHomeStartCta(0, 0, JSON.parse(store.getItem('bld_course_progress')!)).label, 'Continue: 1. How blind solving works');

markLessonComplete(store, 1);
assert.equal(getContinueLesson(JSON.parse(store.getItem('bld_course_progress')!))?.number, 2);

const readStore = memoryStore();
startCourse(readStore);
markSkillKnown(readStore, 'read');
assert.deepEqual(JSON.parse(readStore.getItem('bld_course_progress')!).completedLessons, [2, 3, 4]);
assert.equal(getContinueLesson(JSON.parse(readStore.getItem('bld_course_progress')!))?.number, 1);
markLessonComplete(readStore, 1);
assert.equal(getHomeStartCta(0, 0, JSON.parse(readStore.getItem('bld_course_progress')!)).href, '/guides/improve-visualization-memory.html');

const allSkills = memoryStore();
markSkillKnown(allSkills, 'read');
markSkillKnown(allSkills, 'remember');
markSkillKnown(allSkills, 'execute');
markLessonComplete(allSkills, 1);
assert.equal(getContinueLesson(JSON.parse(allSkills.getItem('bld_course_progress')!))?.number, 8);

assert.deepEqual(
  keepUnmigrated([{ id: 'a' }, { id: 'b' }], ['a']),
  [{ id: 'b' }]
);

console.log('learning-path tests passed');
