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

export function parseCourseProgress(raw: string | null): CourseProgress {
  if (!raw) return { started: false, completedLessons: [], knownSkills: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<CourseProgress> & { level?: unknown };
    const completedLessons = Array.isArray(parsed.completedLessons)
      ? parsed.completedLessons.filter((lesson): lesson is number => Number.isInteger(lesson) && lesson >= 1 && lesson <= 8)
      : [];
    const knownSkills = Array.isArray(parsed.knownSkills)
      ? parsed.knownSkills.filter(isCourseSkill)
      : [];
    return {
      started: parsed.started === true || parsed.level != null || completedLessons.length > 0 || knownSkills.length > 0,
      completedLessons: uniqueLessons(completedLessons),
      knownSkills: COURSE_SKILLS.filter(skill => knownSkills.includes(skill))
    };
  } catch {
    return { started: false, completedLessons: [], knownSkills: [] };
  }
}

export function hasCourseProgress(progress: CourseProgress): boolean {
  return progress.started || progress.completedLessons.length > 0 || progress.knownSkills.length > 0;
}

export function getLesson(number: number): CourseLesson | undefined {
  return COURSE_LESSONS.find(lesson => lesson.number === number);
}

export function getNextLesson(number: number): CourseLesson | undefined {
  return getLesson(number + 1);
}

export function getContinueLesson(progress: CourseProgress): CourseLesson | undefined {
  return COURSE_LESSONS.find(lesson => !progress.completedLessons.includes(lesson.number));
}

export function getHomeStartCta(
  sessionCount: number,
  notationSessionCount: number,
  progress: CourseProgress
): HomeStartCta {
  if (hasCourseProgress(progress)) {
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

export function markLessonComplete(store: KeyValueStore, lessonNumber: number): CourseProgress {
  const current = readCourseProgress(store);
  const completedLessons = current.completedLessons.includes(lessonNumber)
    ? current.completedLessons
    : uniqueLessons([...current.completedLessons, lessonNumber]);
  const progress: CourseProgress = {
    started: true,
    completedLessons,
    knownSkills: current.knownSkills
  };
  writeCourseProgress(store, progress);
  return progress;
}

export function markSkillKnown(store: KeyValueStore, skill: CourseSkill): CourseProgress {
  const current = readCourseProgress(store);
  const progress: CourseProgress = {
    started: true,
    completedLessons: uniqueLessons([...current.completedLessons, ...SKILL_LESSONS[skill]]),
    knownSkills: current.knownSkills.includes(skill) ? current.knownSkills : [...current.knownSkills, skill]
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
