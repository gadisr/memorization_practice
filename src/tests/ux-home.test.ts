import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasCourseProgress } from '../services/learning-path.js';
import { hasCoachHistory, type DailyPlanInput } from '../services/daily-plan.js';
import { CONSENT_TEXT, CONSENT_VERSION } from '../ui/lead-capture.js';
import { DrillType } from '../types.js';

const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../../public/styles.css', import.meta.url), 'utf8');
const site = readFileSync(new URL('../../public/site.css', import.meta.url), 'utf8');
const planUi = readFileSync(new URL('../../src/ui/daily-plan.ts', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
const weekly = readFileSync(new URL('../../src/ui/weekly-practice.ts', import.meta.url), 'utf8');

const homeMain = home.slice(home.indexOf('id="home-dashboard-screen"'), home.indexOf('id="setup-screen"'));
const tutorials = home.slice(home.indexOf('id="tutorials-screen"'), home.indexOf('id="notification"'));
const settings = home.slice(home.indexOf('id="settings-screen"'), home.indexOf('id="tutorials-screen"'));
const stats = home.slice(home.indexOf('id="stats-screen"'), home.indexOf('id="tracing-screen"'));

function emptyInput(overrides: Partial<DailyPlanInput> = {}): DailyPlanInput {
  return {
    owner: null,
    localDate: '2026-06-10',
    progress: { started: false, completedLessons: [], lastVisitedLesson: null, lastVisitedAt: null },
    sessions: [],
    notationSessions: [],
    reviewRecords: [],
    attempts: [],
    skillEvidence: [],
    tracingResults: [],
    activities: [],
    ...overrides
  };
}

function checkUnifiedHomeMarkup(): void {
  assert.match(homeMain, /id="home-card"/);
  assert.match(homeMain, /Learn to solve a Rubik(?:'|’)s Cube blindfolded/);
  assert.match(homeMain, /free course/i);
  assert.match(homeMain, /no account/i);
  assert.match(homeMain, /Start the course/);
  assert.match(homeMain, /id="home-try-daily"/);
  assert.match(homeMain, /href="\/drill\?activity=daily-drill"[^>]*id="home-try-daily"|id="home-try-daily"[^>]*href="\/drill\?activity=daily-drill"/);
  assert.match(homeMain, /Explore drills/);
  assert.match(homeMain, /id="home-course"/);
  assert.match(homeMain, /href="\/intro\.html"/);
  assert.match(homeMain, /href="\/lettering-system\.html"/);
  assert.match(homeMain, /href="\/guides\/practice-and-troubleshooting\.html"/);
  assert.equal((homeMain.match(/<h1\b/g) ?? []).length, 1, 'home keeps one main heading');
  assert.doesNotMatch(homeMain, /unsplash\.com/);
  assert.doesNotMatch(homeMain, /min-h-\[480px\]/);
  assert.doesNotMatch(homeMain, /What This Platform Offers/);
  assert.doesNotMatch(homeMain, /id="home-marketing"/);
  assert.doesNotMatch(homeMain, /id="home-lead-capture"/);
  assert.doesNotMatch(homeMain, /data-placement="homepage"/);
  assert.doesNotMatch(homeMain, /id="course-map-start"/);
  assert.doesNotMatch(homeMain, /id="coaching-switch"/);
  assert.doesNotMatch(homeMain, /id="personal-challenge"/);
  assert.match(home, /id="main-navigation"/);
  assert.match(home, /id="main-footer"/);
  assert.match(home, /data-native-share="site"/);
  assert.match(home, /offline-app\.js/);
  assert.match(home, /home-boot/);
  assert.match(home, /storageBlocked/);
  assert.match(home, /revealCourseFallback/);
}

function checkLeadOfferMovedToTutorials(): void {
  assert.match(tutorials, /data-lead-capture/);
  assert.match(tutorials, /data-placement="tutorials"/);
  assert.equal(CONSENT_TEXT.includes('Unsubscribe anytime'), true);
  assert.equal(CONSENT_VERSION, 'lc1-v1');
}

function checkSecondaryPreferencesMoved(): void {
  assert.match(home, /id="settings-screen"[\s\S]*id="coaching-switch"/);
  assert.match(settings, /id="settings-signed-out"/);
  assert.match(stats, /id="personal-challenge-stats"/);
  assert.match(homeMain, /href="\/stats"[^>]*>[^<]*challenge|id="home-challenge-link"/i);
  assert.match(planUi, /settings-screen|coaching-switch/);
  assert.doesNotMatch(planUi, /ensureSwitch/);
}

function checkSharedCardStyles(): void {
  const css = styles + site + home;
  assert.match(css, /#home-card/);
  assert.match(css, /#home-dashboard-screen\s*>\s*div[^{]*\{[^}]*max-width:\s*48rem/);
  assert.doesNotMatch(styles, /data-mode="returning"[^{]*max-width:\s*48rem/);
  assert.match(home, /home-boot/);
}

function checkReturningCriteriaIgnorePageViews(): void {
  assert.equal(hasCourseProgress({
    started: false, completedLessons: [], lastVisitedLesson: null, lastVisitedAt: null
  }), false);
  assert.equal(hasCoachHistory(emptyInput()), false);
  const discarded = emptyInput({
    activities: [{
      version: 1,
      id: 'view-only',
      kind: 'drill',
      occurredAt: '2026-06-10T16:00:00.000Z',
      timeZone: 'UTC',
      isTimeZoneFallback: false,
      localDate: '2026-06-10',
      outcome: 'discarded',
      drillType: DrillType.EDGE_NOTATION_DRILL
    }]
  });
  assert.equal(hasCoachHistory({
    ...discarded,
    activities: discarded.activities.filter(activity => activity.kind !== 'drill' || activity.outcome !== 'discarded')
  }), false);
  assert.match(planUi, /outcome !== 'discarded'/);
  assert.equal(hasCourseProgress({
    started: true, completedLessons: [], lastVisitedLesson: 1, lastVisitedAt: '2026-06-10T16:00:00.000Z'
  }), true);
  assert.equal(hasCoachHistory(emptyInput({
    notationSessions: [{
      id: 'guest-set',
      date: '2026-06-10T16:00:00.000Z',
      drillType: DrillType.EDGE_NOTATION_DRILL,
      attempts: [],
      totalPieces: 5,
      correctCount: 4,
      accuracy: 80,
      averageTime: 1
    }]
  })), true);
  assert.match(planUi, /hasCourseProgress/);
  assert.match(planUi, /hasCoachHistory/);
  assert.match(app, /resetHomePractice/);
  assert.match(weekly, /personal-challenge-stats/);
}

checkUnifiedHomeMarkup();
checkLeadOfferMovedToTutorials();
checkSecondaryPreferencesMoved();
checkSharedCardStyles();
checkReturningCriteriaIgnorePageViews();
console.log('UX home tests passed');
