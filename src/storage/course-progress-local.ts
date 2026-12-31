/**
 * Browser storage for course progress. Guest progress stays on the shared key.
 * A signed-in learner uses a separate key, so two accounts on one browser do not share a lesson.
 * This module does not load Firebase, so lesson pages can record a visit before syncing.
 */

import {
  ACTIVE_ACCOUNT_KEY,
  COURSE_PROGRESS_KEY,
  accountProgressKey,
  markLessonComplete,
  markLessonVisited,
  parseCourseProgress,
  readCourseProgress,
  startCourse,
  writeCourseProgress,
  type CourseProgress,
  type KeyValueStore
} from '../services/learning-path.js';
import { recordActivity } from './practice-activity-local.js';
import { recordMeasurementFromActivity } from '../services/measurement.js';

export function readActiveAccountId(store: KeyValueStore = localStorage): string | null {
  try {
    const uid = store.getItem(ACTIVE_ACCOUNT_KEY);
    return uid ? uid : null;
  } catch {
    return null;
  }
}

export function writeActiveAccountId(uid: string | null, store: KeyValueStore = localStorage): void {
  if (!uid) {
    store.setItem(ACTIVE_ACCOUNT_KEY, '');
    return;
  }
  store.setItem(ACTIVE_ACCOUNT_KEY, uid);
}

function accountStore(uid: string, store: KeyValueStore): KeyValueStore {
  const key = accountProgressKey(uid);
  return {
    getItem: requested => (requested === COURSE_PROGRESS_KEY ? store.getItem(key) : store.getItem(requested)),
    setItem: (requested, value) => {
      store.setItem(requested === COURSE_PROGRESS_KEY ? key : requested, value);
    }
  };
}

export function activeProgressStore(store: KeyValueStore = localStorage): KeyValueStore {
  const uid = readActiveAccountId(store);
  return uid ? accountStore(uid, store) : store;
}

export function readActiveCourseProgress(store: KeyValueStore = localStorage): CourseProgress {
  const uid = readActiveAccountId(store);
  if (!uid) return readCourseProgress(store);
  try {
    return parseCourseProgress(store.getItem(accountProgressKey(uid)));
  } catch {
    return parseCourseProgress(null);
  }
}

export function writeActiveCourseProgress(progress: CourseProgress, store: KeyValueStore = localStorage): void {
  const uid = readActiveAccountId(store);
  if (!uid) {
    writeCourseProgress(store, progress);
    return;
  }
  store.setItem(accountProgressKey(uid), JSON.stringify(progress));
}

export function readGuestCourseProgress(store: KeyValueStore = localStorage): CourseProgress {
  return readCourseProgress(store);
}

export function startActiveCourse(store: KeyValueStore = localStorage): CourseProgress {
  return startCourse(activeProgressStore(store));
}

export function markActiveLessonVisited(lessonNumber: number, store: KeyValueStore = localStorage): CourseProgress {
  return markLessonVisited(activeProgressStore(store), lessonNumber);
}

export function markActiveLessonComplete(lessonNumber: number, store: KeyValueStore = localStorage): CourseProgress {
  const isRepeat = readActiveCourseProgress(store).completedLessons.includes(lessonNumber);
  const progress = markLessonComplete(activeProgressStore(store), lessonNumber);
  // Lessons finished before dates were recorded stay undated
  if (!isRepeat) {
    const owner = readActiveAccountId(store);
    const { activity } = recordActivity(owner, { kind: 'lesson', lesson: lessonNumber }, { id: `lesson-${lessonNumber}` }, store);
    recordMeasurementFromActivity(activity, owner);
  }
  return progress;
}
