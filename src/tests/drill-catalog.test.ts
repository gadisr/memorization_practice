import assert from 'node:assert/strict';
import { DAILY_DRILL_HREF, dailyDrillChoice, PLAN_HREF, planActionLabel, DRILL_GROUPS, drillHref, drillView, showCatalogRecommendation } from '../services/drill-catalog.js';
import { getAllDrillConfigs } from '../config/drill-config.js';
import { DrillType } from '../types.js';

const drills = DRILL_GROUPS.flatMap(group => [...group.drills]);
assert.equal(new Set(drills).size, drills.length);
assert.deepEqual([...drills].sort(), getAllDrillConfigs().map(config => config.type).sort());
for (const drill of drills) assert.equal(drillView(new URL(drillHref(drill), 'http://localhost').search), 'setup');
assert.equal(drillView(''), 'catalog');
assert.equal(drillView('?utm_source=campaign'), 'catalog');
assert.equal(drillView('?drill=UNKNOWN'), 'catalog');
assert.equal(drillView('?drill=' + DrillType.EDGE_NOTATION_DRILL + '&lesson=2&count=5'), 'setup');
assert.equal(drillView('?activity=blindfold-solve&drill=FLASH_PAIRS'), 'solve');
assert.equal(drillView('?activity=sticker-review'), 'review');
assert.equal(drillView('?review=edge'), 'review');
assert.equal(drillView('?review=unknown'), 'catalog');
assert.equal(showCatalogRecommendation('/drill/', ''), true);
assert.equal(showCatalogRecommendation('/drill', '?drill=FLASH_PAIRS'), false);
assert.equal(showCatalogRecommendation('/stats', ''), false);
assert.equal(drillView(new URL(PLAN_HREF, 'http://localhost').search), 'plan');
assert.equal(showCatalogRecommendation('/drill', '?activity=daily-plan'), false);
for (const [href, kind, label, action] of [
  ['/intro.html', 'lesson', 'Start Lesson 1', 'Open Lesson 1'],
  ['/guides/parity.html', 'lesson', 'Continue Lesson 8', 'Open Lesson 8'],
  ['/guides/parity.html', 'physical', 'Parity', 'Open guide'],
  ['/drill?drill=FLASH_PAIRS&lesson=5', 'drill', 'Recall four pairs', 'Set up drill'],
  ['/drill?review=edge', 'review', 'Review edges', 'Start sticker review'],
  ['/drill?activity=blindfold-solve', 'journal', 'Solve', 'Open solve practice']
]) assert.equal(planActionLabel({ href, kind, label }), action);
assert.equal(drillView(new URL(DAILY_DRILL_HREF, 'http://localhost').search), 'daily');
assert.equal(drillView('?activity=daily-drill&drill=FLASH_PAIRS'), 'setup');
const sample = { id: 'sample', label: 'Pairs', kind: 'drill', status: 'pending', minutes: 2,
  reason: '', href: '/drill?drill=FLASH_PAIRS&lesson=5&count=4' } as const;
const lesson = { ...sample, kind: 'lesson', href: '/intro.html' } as const;
assert.equal(dailyDrillChoice([lesson, sample]).href, '/drill?drill=FLASH_PAIRS&count=4');
assert.equal(dailyDrillChoice([{ ...sample, kind: 'review', href: '/drill?review=corner' }, sample]).href, '/drill?review=corner');
assert.equal(dailyDrillChoice([lesson, { ...sample, status: 'completed' }, { ...sample, status: 'skipped' },
  { ...sample, href: '/drill?drill=BLIND_SEQUENCE' }, { ...sample, href: 'https://example.com/' }]).href,
  '/drill?drill=EDGE_NOTATION_DRILL&count=5');
console.log('Drill catalog tests passed');
