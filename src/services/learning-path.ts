/**
 * Course onboarding: skills, saved progress, and the homepage CTA.
 */

export type CourseSkill = 'read' | 'remember' | 'execute';

export interface CourseLesson {
  number: number;
  title: string;
  href: string;
}

export interface CourseProgress {
  started: boolean;
  completedLessons: number[];
  knownSkills: CourseSkill[];
  lastVisitedLesson: number | null;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface HomeStartCta {
  label: string;
  kind: 'learn' | 'continue' | 'drills';
  href?: string;
}

/** Previous releases saved 8-lesson progress here. New progress uses COURSE_PROGRESS_KEY. */
export const LEGACY_COURSE_PROGRESS_KEY = 'bld_course_progress';
export const COURSE_PROGRESS_KEY = 'bld_course_progress_v2';
export const ACTIVE_LESSON_KEY = 'bld_active_lesson';
export const DRILL_CTA_LABEL = 'Start Your Drills Now';
export const START_LEARNING_LABEL = 'Start learning';
export const BLIND_SOLVER_DRILLS_LABEL = 'I already solve blind: go to drills';
export const GO_TO_DRILLS_LABEL = 'Go to drills';

export const FIRST_SOLVE_LESSON = 9;
export const PRACTICE_LESSON = 10;

export const COURSE_LESSONS: CourseLesson[] = [
  { number: 1, title: 'Introduction', href: '/intro.html' },
  { number: 2, title: 'Try a tiny blind solve', href: '/try-blind-solve.html' },
  { number: 3, title: 'Fundamentals', href: '/lettering-system.html' },
  { number: 4, title: 'Tracing edges', href: '/guides/tracing-edges.html' },
  { number: 5, title: 'Tracing corners', href: '/guides/tracing-corners.html' },
  { number: 6, title: 'Memorization', href: '/guides/improve-visualization-memory.html' },
  { number: 7, title: 'Executing edges', href: '/guides/solving-edges.html' },
  { number: 8, title: 'Parity and corners', href: '/guides/solving-corners.html' },
  { number: 9, title: 'Your first blind solve', href: '/guides/first-blind-solve.html' },
  { number: 10, title: 'Practice and troubleshooting', href: '/guides/practice-and-troubleshooting.html' }
];

/** Lessons taught by each skill. Lessons 1–2 introduce; 9–10 combine and practice. */
export const SKILL_LESSONS: Record<CourseSkill, number[]> = {
  read: [3, 4, 5],
  remember: [6],
  execute: [7, 8]
};

export const LESSON_SKILL_LABEL: Record<number, string> = {
  1: 'Introduction',
  2: 'Try it',
  3: 'Fundamentals',
  4: 'Tracing',
  5: 'Tracing',
  6: 'Memorization',
  7: 'Execution',
  8: 'Execution',
  9: 'First solve',
  10: 'Practice'
};

/** Old 8-lesson numbers → current numbers. Old lesson 1 also completed the new try lesson. */
const OLD_TO_NEW_LESSON: Record<number, number[]> = {
  1: [1, 2],
  2: [3],
  3: [4],
  4: [5],
  5: [6],
  6: [7],
  7: [8],
  8: [9]
};

const COURSE_SKILLS: CourseSkill[] = ['read', 'remember', 'execute'];

function isCourseSkill(value: unknown): value is CourseSkill {
  return value === 'read' || value === 'remember' || value === 'execute';
}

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

function migrateLessonNumbers(lessons: unknown): number[] {
  if (!Array.isArray(lessons)) return [];
  const numbers = lessons.filter((lesson): lesson is number => Number.isInteger(lesson));
  return uniqueLessons(numbers.flatMap(lesson => OLD_TO_NEW_LESSON[lesson] ?? []));
}

function migrateLastVisited(value: unknown): number | null {
  if (!Number.isInteger(value)) return null;
  const mapped = OLD_TO_NEW_LESSON[value as number];
  return mapped ? mapped[0] : null;
}

export function skippedLessonNumbers(progress: CourseProgress): number[] {
  return uniqueLessons(progress.knownSkills.flatMap(skill => SKILL_LESSONS[skill]));
}

export function lessonIsOpen(progress: CourseProgress, lessonNumber: number): boolean {
  return !progress.completedLessons.includes(lessonNumber) && !skippedLessonNumbers(progress).includes(lessonNumber);
}

function readProgressFields(raw: string, migrateOldLessons: boolean): CourseProgress {
  const empty: CourseProgress = { started: false, completedLessons: [], knownSkills: [], lastVisitedLesson: null };
  try {
    const parsed = JSON.parse(raw) as Partial<CourseProgress> & { level?: unknown; courseVersion?: unknown };
    const knownSkills = Array.isArray(parsed.knownSkills)
      ? parsed.knownSkills.filter(isCourseSkill)
      : [];
    const skipped = uniqueLessons(knownSkills.flatMap(skill => SKILL_LESSONS[skill]));
    // courseVersion 2 was written only by this unreleased branch, already in current numbers
    const alreadyCurrent = !migrateOldLessons || parsed.courseVersion === 2;
    const completedLessons = (alreadyCurrent
      ? currentLessonNumbers(parsed.completedLessons)
      : migrateLessonNumbers(parsed.completedLessons)
    ).filter(lesson => !skipped.includes(lesson));
    const lastVisitedLesson = alreadyCurrent
      ? (isLessonNumber(parsed.lastVisitedLesson) ? parsed.lastVisitedLesson : null)
      : migrateLastVisited(parsed.lastVisitedLesson);
    return {
      started: parsed.started === true || parsed.level != null || completedLessons.length > 0 || knownSkills.length > 0 || lastVisitedLesson != null,
      completedLessons: uniqueLessons(completedLessons),
      knownSkills: COURSE_SKILLS.filter(skill => knownSkills.includes(skill)),
      lastVisitedLesson
    };
  } catch {
    return empty;
  }
}

export function parseCourseProgress(raw: string | null): CourseProgress {
  if (!raw) return { started: false, completedLessons: [], knownSkills: [], lastVisitedLesson: null };
  return readProgressFields(raw, false);
}

/** Convert progress saved under the old key. Lesson numbers follow the previous 8-lesson course. */
export function migrateLegacyCourseProgress(raw: string): CourseProgress {
  return readProgressFields(raw, true);
}

export function hasCourseProgress(progress: CourseProgress): boolean {
  return progress.started || progress.completedLessons.length > 0 || progress.knownSkills.length > 0 || progress.lastVisitedLesson != null;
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
  progress: CourseProgress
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
    return { label: DRILL_CTA_LABEL, kind: 'drills' };
  }

  return { label: START_LEARNING_LABEL, kind: 'learn', href: '/intro.html' };
}

export function readCourseProgress(store: KeyValueStore): CourseProgress {
  const current = store.getItem(COURSE_PROGRESS_KEY);
  if (current) return parseCourseProgress(current);

  const legacy = store.getItem(LEGACY_COURSE_PROGRESS_KEY);
  if (!legacy) return parseCourseProgress(null);

  const progress = migrateLegacyCourseProgress(legacy);
  writeCourseProgress(store, progress);
  return progress;
}

export function writeCourseProgress(store: KeyValueStore, progress: CourseProgress): void {
  store.setItem(COURSE_PROGRESS_KEY, JSON.stringify(progress));
}

export function startCourse(store: KeyValueStore): CourseProgress {
  const current = readCourseProgress(store);
  const progress: CourseProgress = { ...current, started: true };
  writeCourseProgress(store, progress);
  return progress;
}

export function markLessonVisited(store: KeyValueStore, lessonNumber: number): CourseProgress {
  const current = readCourseProgress(store);
  const progress: CourseProgress = {
    ...current,
    started: true,
    lastVisitedLesson: lessonNumber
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

export function markSkillKnown(store: KeyValueStore, skill: CourseSkill): CourseProgress {
  const current = readCourseProgress(store);
  const progress: CourseProgress = {
    ...current,
    started: true,
    knownSkills: current.knownSkills.includes(skill) ? current.knownSkills : [...current.knownSkills, skill]
  };
  writeCourseProgress(store, progress);
  return progress;
}

export function unmarkSkillKnown(store: KeyValueStore, skill: CourseSkill): CourseProgress {
  const current = readCourseProgress(store);
  const progress: CourseProgress = {
    ...current,
    knownSkills: current.knownSkills.filter(known => known !== skill)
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
