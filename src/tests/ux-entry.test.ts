import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getDrillConfig, isSmartCubeDrill } from '../config/drill-config.js';
import {
  catalogDrillLabel,
  DAILY_DRILL_HREF,
  dailyDrillChoice,
  dailyPreviewActionLabel,
  DRILL_GROUPS,
  drillHref,
  drillView,
  homePracticeActionLabel,
  planActionLabel,
  recommendedPracticeStart
} from '../services/drill-catalog.js';
import { DrillType } from '../types.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';

const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const catalogUi = readFileSync(new URL('../../src/ui/drill-catalog.ts', import.meta.url), 'utf8');
const planUi = readFileSync(new URL('../../src/ui/daily-plan.ts', import.meta.url), 'utf8');
const cubeUi = readFileSync(new URL('../../src/ui/smart-cube-renderer.ts', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
const site = readFileSync(new URL('../../public/site.css', import.meta.url), 'utf8');

const lesson = { id: 'lesson', label: 'Start Lesson 1', kind: 'lesson', status: 'pending', minutes: 3,
  reason: '', href: '/intro.html' } as const;
const drill = { id: 'pairs', label: 'Pairs', kind: 'drill', status: 'pending', minutes: 2,
  reason: '', href: '/drill?drill=FLASH_PAIRS&count=4' } as const;
const review = { id: 'review', label: 'Review edges', kind: 'review', status: 'pending', minutes: 2,
  reason: '', href: '/drill?review=edge' } as const;
const cube = { id: 'cube', label: 'Algorithms', kind: 'drill', status: 'pending', minutes: 5,
  reason: '', href: '/drill?drill=ALGORITHM_DRILL' } as const;

function checkRecommendedStartSkipsLessonsAndHardware(): void {
  assert.equal(dailyDrillChoice([lesson, drill]).href, '/drill?drill=FLASH_PAIRS&count=4');
  assert.equal(dailyDrillChoice([lesson, review]).href, '/drill?review=edge');
  assert.equal(dailyDrillChoice([lesson, cube]).href, '/drill?drill=EDGE_NOTATION_DRILL&count=5');
  assert.equal(dailyDrillChoice([lesson]).href.includes('intro.html'), false);
  assert.equal(homePracticeActionLabel(dailyDrillChoice([lesson, drill])), 'Start daily drill');
  assert.equal(homePracticeActionLabel(dailyDrillChoice([review])), 'Start sticker review');
  assert.equal(dailyPreviewActionLabel(dailyDrillChoice([drill])), 'Start');
  assert.equal(dailyPreviewActionLabel(dailyDrillChoice([review])), 'Start sticker review');
  assert.equal(planActionLabel({ href: '/intro.html', kind: 'lesson', label: 'Start Lesson 1' }), 'Open Lesson 1');
  assert.equal(planActionLabel({ href: '/guides/parity.html', kind: 'lesson', label: 'Continue Lesson 8' }), 'Open Lesson 8');
  const start = recommendedPracticeStart('/drill?drill=EDGE_NOTATION_DRILL&count=5');
  assert.equal(start.kind, 'drill');
  assert.equal(start.drill, DrillType.EDGE_NOTATION_DRILL);
  assert.equal(start.count, 5);
  assert.equal(recommendedPracticeStart('/drill?review=corner').kind, 'review');
  assert.equal(recommendedPracticeStart('/intro.html').kind, 'unsupported');
  assert.equal(recommendedPracticeStart('/drill?drill=ALGORITHM_DRILL').kind, 'setup');
}

function checkCatalogNamesAndDailyRoutes(): void {
  const smart = DRILL_GROUPS.find(group => group.title === 'Smart cube');
  assert.ok(smart);
  for (const type of smart.drills) {
    assert.equal(isSmartCubeDrill(type), true);
    assert.doesNotMatch(catalogDrillLabel(type), /smart cube/i);
    assert.match(formatDrillName(type), /./);
  }
  assert.equal(catalogDrillLabel(DrillType.ALGORITHM_DRILL), 'Algorithms');
  assert.equal(catalogDrillLabel(DrillType.LETTER_EXECUTION), 'Letter Execution');
  assert.equal(catalogDrillLabel(DrillType.BLIND_SEQUENCE), 'Blind Sequence');
  assert.equal(catalogDrillLabel(DrillType.EDGE_NOTATION_DRILL), 'Edge Notation');
  assert.equal(getDrillConfig(DrillType.ALGORITHM_DRILL)?.defaultPairCount, 6);
  assert.equal(drillView(new URL(DAILY_DRILL_HREF, 'http://localhost').search), 'daily');
  assert.equal(drillView('?activity=daily-plan'), 'plan');
  assert.equal(drillHref(DrillType.ALGORITHM_DRILL), '/drill?drill=ALGORITHM_DRILL');
}

function checkOneClickAndSmartCubeSetupContracts(): void {
  assert.match(home, /id="home-daily-action"/);
  assert.match(home, /id="daily-drill-view"/);
  assert.match(home, /id="daily-drill-choice"/);
  assert.match(catalogUi, /catalogDrillLabel/);
  assert.match(planUi, /Start daily drill|homePracticeActionLabel|actionLabel/);
  assert.match(planUi, /dailyPreviewActionLabel|daily-drill-start/);
  assert.match(planUi, /startRecommendedPractice|recommendedPracticeStart/);
  assert.match(planUi, /readLocalCoachInput/);
  assert.match(planUi, /fullPlanOpen\(\) && isCoachingEnabled\(\)/);
  assert.match(planUi, /placement === 'drill' && isCoachingEnabled\(\)/);
  assert.match(app, /startRecommendedPractice|handleStartSession/);
  assert.match(app, /view === 'plan'[\s\S]*mountDailyPlan\('drill'\)/);
  assert.match(app, /isSmartCubeDrill/);
  assert.match(cubeUi, /Start practice/);
  assert.match(cubeUi, /Connect cube/);
  assert.match(cubeUi, /algorithm-choice/);
  assert.match(cubeUi, /smart-cube-count|pair-count/);
  assert.match(cubeUi, /Show moves during practice/);
  assert.match(cubeUi, /White up, green front/);
  assert.match(cubeUi, /smart-cube-pieces/);
  assert.doesNotMatch(cubeUi, /Start \$\{current\.letterCount\}/);
  assert.match(cubeUi, /Disconnect/);
  assert.match(cubeUi, /Chrome or Edge/);
  assert.match(site, /#smart-cube-notice:empty/);
  assert.match(site, /data-practice-phase="ready"/);
  assert.match(site, /min-height: 48px/);
}

checkRecommendedStartSkipsLessonsAndHardware();
checkCatalogNamesAndDailyRoutes();
checkOneClickAndSmartCubeSetupContracts();
console.log('UX entry tests passed');
