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

export const COURSE_PROGRESS_KEY = 'bld_course_progress';
export const ACTIVE_LESSON_KEY = 'bld_active_lesson';
export const DRILL_CTA_LABEL = 'Start Your Drills Now';
export const START_LEARNING_LABEL = 'Start learning';
export const BLIND_SOLVER_DRILLS_LABEL = 'I already solve blind: go to drills';
export const GO_TO_DRILLS_LABEL = 'Go to drills';

export const COURSE_LESSONS: CourseLesson[] = [
  { number: 1, title: 'How blind solving works', href: '/intro.html' },
  { number: 2, title: 'Letters', href: '/lettering-system.html' },
  { number: 3, title: 'Tracing edges', href: '/guides/tracing-edges.html' },
  { number: 4, title: 'Tracing corners', href: '/guides/tracing-corners.html' },
  { number: 5, title: 'Memorizing', href: '/guides/improve-visualization-memory.html' },
  { number: 6, title: 'Solving edges', href: '/guides/solving-edges.html' },
  { number: 7, title: 'Solving corners and parity', href: '/guides/solving-corners.html' },
  { number: 8, title: 'Your first blind solve', href: '/guides/first-blind-solve.html' }
];

/** Lessons taught by each skill. Lesson 1 is the idea; lesson 8 combines them. */
export const SKILL_LESSONS: Record<CourseSkill, number[]> = {
  read: [2, 3, 4],
  remember: [5],
  execute: [6, 7]
};

export const LESSON_SKILL_LABEL: Record<number, string> = {
  1: 'The idea',
  2: 'Read',
  3: 'Read',
  4: 'Read',
  5: 'Remember',
  6: 'Execute',
  7: 'Execute',
  8: 'Combine'
};

const COURSE_SKILLS: CourseSkill[] = ['read', 'remember', 'execute'];

function isCourseSkill(value: unknown): value is CourseSkill {
  return value === 'read' || value === 'remember' || value === 'execute';
}

function uniqueLessons(lessons: number[]): number[] {
  return [...new Set(lessons)].sort((a, b) => a - b);
}

function isLessonNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 8;
}

export function skippedLessonNumbers(progress: CourseProgress): number[] {
  return uniqueLessons(progress.knownSkills.flatMap(skill => SKILL_LESSONS[skill]));
}

export function lessonIsOpen(progress: CourseProgress, lessonNumber: number): boolean {
  return !progress.completedLessons.includes(lessonNumber) && !skippedLessonNumbers(progress).includes(lessonNumber);
}

export function parseCourseProgress(raw: string | null): CourseProgress {
  if (!raw) return { started: false, completedLessons: [], knownSkills: [], lastVisitedLesson: null };
  try {
    const parsed = JSON.parse(raw) as Partial<CourseProgress> & { level?: unknown };
    const knownSkills = Array.isArray(parsed.knownSkills)
      ? parsed.knownSkills.filter(isCourseSkill)
      : [];
    const skipped = uniqueLessons(knownSkills.flatMap(skill => SKILL_LESSONS[skill]));
    const completedLessons = Array.isArray(parsed.completedLessons)
      ? parsed.completedLessons.filter((lesson): lesson is number => isLessonNumber(lesson) && !skipped.includes(lesson))
      : [];
    const lastVisitedLesson = isLessonNumber(parsed.lastVisitedLesson) ? parsed.lastVisitedLesson : null;
    return {
      started: parsed.started === true || parsed.level != null || completedLessons.length > 0 || knownSkills.length > 0 || lastVisitedLesson != null,
      completedLessons: uniqueLessons(completedLessons),
      knownSkills: COURSE_SKILLS.filter(skill => knownSkills.includes(skill)),
      lastVisitedLesson
    };
  } catch {
    return { started: false, completedLessons: [], knownSkills: [], lastVisitedLesson: null };
  }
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
    if (progress.completedLessons.includes(8)) return { label: DRILL_CTA_LABEL, kind: 'drills' };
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
  return parseCourseProgress(store.getItem(COURSE_PROGRESS_KEY));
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
