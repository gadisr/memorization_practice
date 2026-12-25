/**
 * Tutorials screen: guide cards, search, and category filters.
 */

import { LESSON_SKILL_LABEL, getContinueLesson, readCourseProgress, skippedLessonNumbers } from '../services/learning-path.js';

type TutorialCategory = 'beginner' | 'memorization' | 'execution' | 'advanced';

type TutorialFilter = 'all' | TutorialCategory;

interface TutorialGuide {
  title: string;
  description: string;
  href: string;
  categories: TutorialCategory[];
  icon: string;
}

// The eight course lessons in order, then the reference pages
export const TUTORIAL_GUIDES: TutorialGuide[] = [
  {
    title: '1. How blind solving works',
    description: 'The buffer idea, the three phases, and what you need first.',
    href: 'intro.html',
    categories: ['beginner'],
    icon: 'school',
  },
  {
    title: '2. Letters',
    description: 'Stickers, buffers and how to hold the cube.',
    href: 'lettering-system.html',
    categories: ['beginner'],
    icon: 'abc',
  },
  {
    title: '3. Tracing edges',
    description: 'Follow cycles, start new ones, handle flipped edges.',
    href: 'guides/tracing-edges.html',
    categories: ['memorization'],
    icon: 'route',
  },
  {
    title: '4. Tracing corners',
    description: 'The same with three stickers, and twisted corners.',
    href: 'guides/tracing-corners.html',
    categories: ['memorization'],
    icon: 'route',
  },
  {
    title: '5. Memorizing',
    description: 'Letter pairs, pictures and stories.',
    href: 'guides/improve-visualization-memory.html',
    categories: ['memorization'],
    icon: 'psychology',
  },
  {
    title: '6. Solving edges',
    description: 'Setup, swap, undo.',
    href: 'guides/solving-edges.html',
    categories: ['execution'],
    icon: 'swap_horiz',
  },
  {
    title: '7. Solving corners and parity',
    description: 'The corner swap and when to fix parity.',
    href: 'guides/solving-corners.html',
    categories: ['execution'],
    icon: 'sync_alt',
  },
  {
    title: '8. Your first blind solve',
    description: 'One full solve, a checklist and troubleshooting.',
    href: 'guides/first-blind-solve.html',
    categories: ['beginner', 'execution'],
    icon: 'visibility_off',
  },
  {
    title: 'Speffz reference sheet',
    description: 'Letters, setup moves and algorithms on a printable page.',
    href: 'guides/speffz-notation.html',
    categories: ['beginner', 'advanced'],
    icon: 'grid_on',
  },
  {
    title: 'Progress tracking',
    description: 'Read your statistics and set goals.',
    href: 'guides/progress-tracking.html',
    categories: ['advanced'],
    icon: 'trending_up',
  },
  {
    title: 'Features',
    description: 'What the trainer offers and what you need to use it.',
    href: 'features.html',
    categories: ['beginner'],
    icon: 'info',
  },
];

const FILTER_BUTTON_IDS: Record<TutorialFilter, string> = {
  all: 'tutorials-filter-all',
  beginner: 'tutorials-filter-beginner',
  memorization: 'tutorials-filter-memorization',
  execution: 'tutorials-filter-execution',
  advanced: 'tutorials-filter-advanced',
};

const ACTIVE_FILTER_CLASSES = ['bg-primary/20', 'text-primary'];
const INACTIVE_FILTER_CLASSES = [
  'bg-[#161d2b]',
  'text-slate-300',
  'hover:bg-slate-700',
  'border',
  'border-white/10',
];

let currentFilter: TutorialFilter = 'all';
let currentSearch = '';
let listenersAttached = false;

function getCategoryLabel(category: TutorialCategory): string {
  switch (category) {
    case 'beginner':
      return 'Beginner';
    case 'memorization':
      return 'Memorization';
    case 'execution':
      return 'Execution';
    case 'advanced':
      return 'Advanced';
    default: {
      const _exhaustive: never = category;
      return _exhaustive;
    }
  }
}

function filterGuides(guides: TutorialGuide[]): TutorialGuide[] {
  const searchTerm = currentSearch.trim().toLowerCase();

  return guides.filter((guide) => {
    const lessonNumber = Number(guide.title.match(/^(\d+)\./)?.[1] ?? '');
    const isCourseLesson = Number.isInteger(lessonNumber) && lessonNumber >= 1 && lessonNumber <= 8;
    const matchesFilter =
      currentFilter === 'all' || isCourseLesson || guide.categories.includes(currentFilter);

    const matchesSearch =
      searchTerm.length === 0 ||
      guide.title.toLowerCase().includes(searchTerm) ||
      guide.description.toLowerCase().includes(searchTerm) ||
      guide.categories.some((category) =>
        getCategoryLabel(category).toLowerCase().includes(searchTerm)
      );

    return matchesFilter && matchesSearch;
  });
}

function renderCategoryBadges(categories: TutorialCategory[]): string {
  return categories
    .map(
      (category) =>
        `<span class="text-xs font-semibold uppercase tracking-wider text-primary bg-primary/20 px-2 py-1 rounded-full">${getCategoryLabel(category)}</span>`
    )
    .join('');
}

function renderGuideCard(guide: TutorialGuide): string {
  const progress = readCourseProgress(localStorage);
  const lessonNumber = Number(guide.title.match(/^(\d+)\./)?.[1] ?? '');
  const isCompleted = Number.isInteger(lessonNumber) && progress.completedLessons.includes(lessonNumber);
  const isSkipped = Number.isInteger(lessonNumber) && skippedLessonNumbers(progress).includes(lessonNumber);
  const isNext = getContinueLesson(progress)?.number === lessonNumber;
  const borderClass = isNext ? 'border-primary' : 'border-white/10';
  const status = isCompleted
    ? '<span class="text-xs font-semibold uppercase tracking-wider text-green-400">Completed</span>'
    : isSkipped
      ? '<span class="text-xs font-semibold uppercase tracking-wider text-amber-300">Skipped</span>'
      : isNext
        ? '<span class="text-xs font-semibold uppercase tracking-wider text-primary">Next</span>'
        : '';
  const skill = Number.isInteger(lessonNumber) ? LESSON_SKILL_LABEL[lessonNumber] : '';
  const skillBadge = skill
    ? `<span class="text-xs font-semibold uppercase tracking-wider text-white/70">${skill}</span>`
    : '';

  return `
    <a href="${guide.href}" class="bg-[#161d2b] rounded-lg p-6 flex flex-col gap-4 border ${borderClass} hover:border-primary/50 transition-all duration-300">
      <div class="flex items-center justify-center h-32 bg-slate-700 rounded-lg">
        <span class="material-symbols-outlined text-4xl text-slate-500">${guide.icon}</span>
      </div>
      <div class="flex flex-col gap-2 flex-1">
        <div class="flex flex-wrap gap-2">${skillBadge}${renderCategoryBadges(guide.categories)}${status}</div>
        <h3 class="text-lg font-bold text-white">${guide.title}</h3>
        <p class="text-sm text-white/60">${guide.description}</p>
      </div>
    </a>
  `;
}

function renderGuidesGrid(): void {
  const grid = document.getElementById('tutorials-guides-grid');
  if (!grid) return;

  const filteredGuides = filterGuides(TUTORIAL_GUIDES);

  if (filteredGuides.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full rounded-lg bg-[#161d2b] p-8 text-center border border-white/10">
        <span class="material-symbols-outlined text-4xl text-slate-500 mb-3">search_off</span>
        <p class="text-white font-medium">No guides match your search</p>
        <p class="text-white/60 text-sm mt-1">Try a different keyword or category filter.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filteredGuides.map(renderGuideCard).join('');
}

function setActiveFilterButton(filter: TutorialFilter): void {
  (Object.entries(FILTER_BUTTON_IDS) as [TutorialFilter, string][]).forEach(
    ([filterKey, buttonId]) => {
      const button = document.getElementById(buttonId);
      if (!button) return;

      button.classList.remove(...ACTIVE_FILTER_CLASSES, ...INACTIVE_FILTER_CLASSES);

      if (filterKey === filter) {
        button.classList.add(...ACTIVE_FILTER_CLASSES);
      } else {
        button.classList.add(...INACTIVE_FILTER_CLASSES);
      }
    }
  );
}

function attachTutorialListeners(): void {
  if (listenersAttached) return;

  const searchInput = document.getElementById('tutorials-search') as HTMLInputElement | null;
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      currentSearch = searchInput.value;
      renderGuidesGrid();
    });
  }

  (Object.entries(FILTER_BUTTON_IDS) as [TutorialFilter, string][]).forEach(
    ([filter, buttonId]) => {
      const button = document.getElementById(buttonId);
      if (!button) return;

      button.addEventListener('click', () => {
        currentFilter = filter;
        setActiveFilterButton(filter);
        renderGuidesGrid();
      });
    }
  );

  listenersAttached = true;
}

export function renderTutorialsGrid(): void {
  attachTutorialListeners();
  setActiveFilterButton(currentFilter);
  renderGuidesGrid();
}
