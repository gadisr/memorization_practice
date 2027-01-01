/**
 * Course onboarding: saved progress and the homepage CTA.
 */

export interface CourseLesson {
  number: number;
  title: string;
  href: string;
}

export interface CourseProgress {
  started: boolean;
  completedLessons: number[];
  lastVisitedLesson: number | null;
  lastVisitedAt: string | null;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface HomeStartCta {
  label: string;
  kind: 'learn' | 'continue' | 'drills' | 'find-lesson';
  href?: string;
}

/** Previous releases saved 8-lesson progress here. New progress uses COURSE_PROGRESS_KEY. */
export const LEGACY_COURSE_PROGRESS_KEY = 'bld_course_progress';
/** The 10-lesson course that included the tiny blind solve. */
export const PREVIOUS_COURSE_PROGRESS_KEY = 'bld_course_progress_v2';
export const COURSE_PROGRESS_KEY = 'bld_course_progress_v3';
export const ACTIVE_LESSON_KEY = 'bld_active_lesson';
export const DRILL_CTA_LABEL = 'Start Your Drills Now';
export const FIND_LESSON_LABEL = 'Find my lesson';
export const CHOOSE_DRILL_LABEL = 'Choose a drill';
export const START_LEARNING_LABEL = 'Start the course';
export const ACTIVE_ACCOUNT_KEY = 'bld_active_account';
export const COURSE_PROGRESS_VERSION = 3;
export const BLIND_SOLVER_DRILLS_LABEL = 'I already solve blind: go to drills';
export const GO_TO_DRILLS_LABEL = 'Go to drills';

export const FIRST_SOLVE_LESSON = 9;
export const PRACTICE_LESSON = 10;

export const COURSE_LESSONS: CourseLesson[] = [
  { number: 1, title: 'Solving the cube piece by piece', href: '/intro.html' },
  { number: 2, title: 'Letters', href: '/lettering-system.html' },
  { number: 3, title: 'Tracing edges', href: '/guides/tracing-edges.html' },
  { number: 4, title: 'Tracing corners', href: '/guides/tracing-corners.html' },
  { number: 5, title: 'Memorization', href: '/guides/improve-visualization-memory.html' },
  { number: 6, title: 'Executing edges', href: '/guides/solving-edges.html' },
  { number: 7, title: 'Executing corners', href: '/guides/solving-corners.html' },
  { number: 8, title: 'Parity', href: '/guides/parity.html' },
  { number: 9, title: 'Your first blind solve', href: '/guides/first-blind-solve.html' },
  { number: 10, title: 'Practice and troubleshooting', href: '/guides/practice-and-troubleshooting.html' }
];

export const COURSE_LESSON_SUMMARY: Record<number, string> = {
  1: 'Find each piece’s home and plan the swaps, edges first and corners second.',
  2: 'Name every sticker with the Speffz lettering scheme.',
  3: 'Follow edge cycles from a scramble into letters.',
  4: 'Trace corner cycles, including twists.',
  5: 'Turn letters into pictures and a story you can recall.',
  6: 'Set up, swap, and undo Old Pochmann edges.',
  7: 'Set up, swap, and undo Old Pochmann corners.',
  8: 'When one extra algorithm sits between edges and corners.',
  9: 'One full 3BLD walkthrough from scramble to solved.',
  10: 'A practice plan and how to debug a failed solve.'
};

export const LESSON_SKILL_LABEL: Record<number, string> = {
  1: 'How it works',
  2: 'Letters',
  3: 'Tracing',
  4: 'Tracing',
  5: 'Memorization',
  6: 'Execution',
  7: 'Execution',
  8: 'Parity',
  9: 'First solve',
  10: 'Practice'
};

/** 8-lesson numbers → current numbers. Old lesson 7 covered corners and parity. */
const OLDEST_TO_NEW_LESSON: Record<number, number[]> = {
  1: [1],
  2: [2],
  3: [3],
  4: [4],
  5: [5],
  6: [6],
  7: [7, 8],
  8: [9]
};

/** Previous 10-lesson numbers → current numbers. Lessons 1 and 2 both become lesson 1. */
const PREVIOUS_TO_NEW_LESSON: Record<number, number[]> = {
  1: [1],
  2: [1],
  3: [2],
  4: [3],
  5: [4],
  6: [5],
  7: [6],
  8: [7, 8],
  9: [9],
  10: [10]
};

function uniqueLessons(lessons: number[]): number[] {
  return [...new Set(lessons)].sort((a, b) => a - b);
}

function isLessonNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= COURSE_LESSONS.length;
}

function currentLessonNumbers(lessons: unknown): number[] {
  if (!Array.isArray(lessons)) return [];
  return lessons.filter((lesson): lesson is number => isLessonNumber(lesson));
}

function migrateLessonNumbers(lessons: unknown, map: Record<number, number[]>): number[] {
  if (!Array.isArray(lessons)) return [];
  const numbers = lessons.filter((lesson): lesson is number => Number.isInteger(lesson));
  return uniqueLessons(numbers.flatMap(lesson => map[lesson] ?? []));
}

function migrateLastVisited(value: unknown, map: Record<number, number[]>): number | null {
  if (!Number.isInteger(value)) return null;
  const mapped = map[value as number];
  return mapped ? mapped[0] : null;
}

export function lessonIsOpen(progress: CourseProgress, lessonNumber: number): boolean {
  return !progress.completedLessons.includes(lessonNumber);
}

function readProgressFields(raw: string, lessonMap: Record<number, number[]> | null): CourseProgress {
  const empty: CourseProgress = { started: false, completedLessons: [], lastVisitedLesson: null, lastVisitedAt: null };
  try {
    const parsed = JSON.parse(raw) as Partial<CourseProgress> & { level?: unknown; courseVersion?: unknown };
    const completedLessons = lessonMap
      ? migrateLessonNumbers(parsed.completedLessons, lessonMap)
      : currentLessonNumbers(parsed.completedLessons);
    const lastVisitedLesson = lessonMap
      ? migrateLastVisited(parsed.lastVisitedLesson, lessonMap)
      : (isLessonNumber(parsed.lastVisitedLesson) ? parsed.lastVisitedLesson : null);
    const lastVisitedAt = typeof parsed.lastVisitedAt === 'string' ? parsed.lastVisitedAt : null;
    return {
      started: parsed.started === true || parsed.level != null || completedLessons.length > 0 || lastVisitedLesson != null,
      completedLessons: uniqueLessons(completedLessons),
      lastVisitedLesson,
      lastVisitedAt
    };
  } catch {
    return empty;
  }
}

export function parseCourseProgress(raw: string | null): CourseProgress {
  if (!raw) return { started: false, completedLessons: [], lastVisitedLesson: null, lastVisitedAt: null };
  return readProgressFields(raw, null);
}

/** Convert progress saved under the oldest key. Lesson numbers follow the 8-lesson course. */
export function migrateLegacyCourseProgress(raw: string): CourseProgress {
  return readProgressFields(raw, OLDEST_TO_NEW_LESSON);
}

/** Convert progress saved by the course that included the tiny blind solve. */
export function migratePreviousCourseProgress(raw: string): CourseProgress {
  return readProgressFields(raw, PREVIOUS_TO_NEW_LESSON);
}

export function hasCourseProgress(progress: CourseProgress): boolean {
  return progress.started || progress.completedLessons.length > 0 || progress.lastVisitedLesson != null;
}

export function getLesson(number: number): CourseLesson | undefined {
  return COURSE_LESSONS.find(lesson => lesson.number === number);
}

export function getNextLesson(number: number): CourseLesson | undefined {
  return getLesson(number + 1);
}

export function getContinueLesson(progress: CourseProgress): CourseLesson | undefined {
  const last = progress.lastVisitedLesson;
  if (last && lessonIsOpen(progress, last)) return getLesson(last);
  if (last) {
    const after = COURSE_LESSONS.find(lesson => lesson.number > last && lessonIsOpen(progress, lesson.number));
    if (after) return after;
  }
  return COURSE_LESSONS.find(lesson => lessonIsOpen(progress, lesson.number));
}

export function getHomeStartCta(
  sessionCount: number,
  notationSessionCount: number,
  progress: CourseProgress,
  isAuthenticated = false
): HomeStartCta {
  if (hasCourseProgress(progress)) {
    if (progress.completedLessons.includes(PRACTICE_LESSON)) return { label: DRILL_CTA_LABEL, kind: 'drills' };
    if (progress.completedLessons.includes(FIRST_SOLVE_LESSON)) {
      const practice = getLesson(PRACTICE_LESSON);
      if (practice) {
        return {
          label: `Continue: ${practice.number}. ${practice.title}`,
          kind: 'continue',
          href: practice.href
        };
      }
    }
    const nextLesson = getContinueLesson(progress);
    if (!nextLesson) return { label: DRILL_CTA_LABEL, kind: 'drills' };
    return {
      label: `Continue: ${nextLesson.number}. ${nextLesson.title}`,
      kind: 'continue',
      href: nextLesson.href
    };
  }

  if (sessionCount > 0 || notationSessionCount > 0) {
    if (isAuthenticated) return { label: FIND_LESSON_LABEL, kind: 'find-lesson', href: '/tutorials' };
    return { label: DRILL_CTA_LABEL, kind: 'drills' };
  }

  return { label: START_LEARNING_LABEL, kind: 'learn', href: '/intro.html' };
}

export function readCourseProgress(store: KeyValueStore): CourseProgress {
  try {
    const current = store.getItem(COURSE_PROGRESS_KEY);
    if (current) return parseCourseProgress(current);

    const previous = store.getItem(PREVIOUS_COURSE_PROGRESS_KEY);
    if (previous) {
      const progress = migratePreviousCourseProgress(previous);
      writeCourseProgress(store, progress);
      return progress;
    }

    const legacy = store.getItem(LEGACY_COURSE_PROGRESS_KEY);
    if (!legacy) return parseCourseProgress(null);

    const progress = migrateLegacyCourseProgress(legacy);
    writeCourseProgress(store, progress);
    return progress;
  } catch {
    return parseCourseProgress(null);
  }
}

export function writeCourseProgress(store: KeyValueStore, progress: CourseProgress): void {
  try {
    store.setItem(COURSE_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Keep the in-memory course path when the browser blocks storage.
  }
}

export function startCourse(store: KeyValueStore): CourseProgress {
  const current = readCourseProgress(store);
  const progress: CourseProgress = { ...current, started: true };
  writeCourseProgress(store, progress);
  return progress;
}

export function markLessonVisited(store: KeyValueStore, lessonNumber: number, visitedAt = new Date().toISOString()): CourseProgress {
  const current = readCourseProgress(store);
  const progress: CourseProgress = {
    ...current,
    started: true,
    lastVisitedLesson: lessonNumber,
    lastVisitedAt: visitedAt
  };
  writeCourseProgress(store, progress);
  return progress;
}

export function markLessonComplete(store: KeyValueStore, lessonNumber: number): CourseProgress {
  const current = readCourseProgress(store);
  const completedLessons = current.completedLessons.includes(lessonNumber)
    ? current.completedLessons
    : uniqueLessons([...current.completedLessons, lessonNumber]);
  const progress: CourseProgress = {
    ...current,
    started: true,
    completedLessons
  };
  writeCourseProgress(store, progress);
  return progress;
}

export function readActiveLesson(store: KeyValueStore): number | null {
  const raw = store.getItem(ACTIVE_LESSON_KEY);
  const lessonNumber = raw ? Number(raw) : NaN;
  return Number.isInteger(lessonNumber) && getLesson(lessonNumber) ? lessonNumber : null;
}

export function writeActiveLesson(store: KeyValueStore, lessonNumber: number | null): void {
  if (lessonNumber === null) {
    store.setItem(ACTIVE_LESSON_KEY, '');
    return;
  }
  store.setItem(ACTIVE_LESSON_KEY, String(lessonNumber));
}

export function lessonPracticeHref(drill: string, lessonNumber: number): string {
  return `/drill?drill=${encodeURIComponent(drill)}&lesson=${lessonNumber}`;
}

export function keepUnmigrated<T extends { id: string }>(items: T[], uploadedIds: Iterable<string>): T[] {
  const uploaded = new Set(uploadedIds);
  return items.filter(item => !uploaded.has(item.id));
}

export function accountProgressKey(uid: string): string {
  return `${COURSE_PROGRESS_KEY}:${uid}`;
}

export function guestProgressOfferKey(uid: string): string {
  return `bld_guest_progress_offer:${uid}`;
}

function visitTime(value: string | null): number {
  if (!value) return 0;
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

/** Keep every completed lesson and the later intentional visit. A visit is not completion. */
export function mergeCourseProgress(left: CourseProgress, right: CourseProgress): CourseProgress {
  const completedLessons = uniqueLessons([...left.completedLessons, ...right.completedLessons]);
  const leftTime = visitTime(left.lastVisitedAt);
  const rightTime = visitTime(right.lastVisitedAt);
  const chosen = rightTime > leftTime || (rightTime === leftTime && right.lastVisitedLesson != null) ? right : left;
  const fallback = chosen.lastVisitedLesson != null ? chosen : (left.lastVisitedLesson != null ? left : right);
  return {
    started: left.started || right.started || completedLessons.length > 0 || fallback.lastVisitedLesson != null,
    completedLessons,
    lastVisitedLesson: fallback.lastVisitedLesson,
    lastVisitedAt: fallback.lastVisitedAt
  };
}

export function progressFromApi(payload: {
  started?: boolean;
  completed_lessons?: number[];
  last_visited_lesson?: number | null;
  last_visited_at?: string | null;
}): CourseProgress {
  return parseCourseProgress(JSON.stringify({
    started: payload.started === true,
    completedLessons: payload.completed_lessons ?? [],
    lastVisitedLesson: payload.last_visited_lesson ?? null,
    lastVisitedAt: payload.last_visited_at ?? null
  }));
}

export function progressToApi(progress: CourseProgress): {
  course_version: number;
  started: boolean;
  completed_lessons: number[];
  last_visited_lesson: number | null;
  last_visited_at: string | null;
} {
  return {
    course_version: COURSE_PROGRESS_VERSION,
    started: progress.started,
    completed_lessons: progress.completedLessons,
    last_visited_lesson: progress.lastVisitedLesson,
    last_visited_at: progress.lastVisitedAt
  };
}

export function lessonNumberForHref(href: string): number | undefined {
  return COURSE_LESSONS.find(lesson => lesson.href === href)?.number;
}
