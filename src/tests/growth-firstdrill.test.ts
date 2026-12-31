// First-drill home variant: default control, reversible treatment, owner-safe assignment

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FIVE_STICKER_COUNT,
  FIVE_STICKER_HREF,
  HOME_VARIANT_CONFIG_KEY,
  applyHomeVariantQuery,
  assignSplitVariant,
  configuredHomeVariant,
  firstHomeExposure,
  fiveStickerIntroCopy,
  isEligibleHomeVisitor,
  readHomePreview,
  resolveHomeVariant,
  setHomeVariantConfig,
  storedHomeAssignment
} from '../services/home-variant.js';
import { recordHomeExposure } from '../services/journey.js';
import { queuedMeasurementEvents, setMeasurementPermitted } from '../services/measurement.js';
import { DrillType } from '../types.js';
import { recommendedPracticeStart } from '../services/drill-catalog.js';

class MemoryStorage {
  data = new Map<string, string>();
  blocked = false;
  getItem(key: string): string | null {
    if (this.blocked) throw new Error('blocked');
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.blocked) throw new Error('blocked');
    this.data.set(key, String(value));
  }
  removeItem(key: string): void {
    if (this.blocked) throw new Error('blocked');
    this.data.delete(key);
  }
}

const storage = new MemoryStorage();
const session = new MemoryStorage();

function installBrowser(search = ''): void {
  storage.data.clear();
  session.data.clear();
  storage.blocked = false;
  session.blocked = false;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true });
  Object.assign(globalThis, {
    window: {
      localStorage: storage,
      sessionStorage: session,
      location: {
        protocol: 'http:',
        hostname: 'localhost',
        origin: 'http://localhost:3000',
        pathname: '/',
        search
      }
    }
  });
  setMeasurementPermitted(true);
}

const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const homeMain = home.slice(home.indexOf('id="home-dashboard-screen"'), home.indexOf('id="setup-screen"'));

function checkDefaultControlMarkup(): void {
  assert.match(homeMain, /Start the course/);
  assert.match(homeMain, /id="home-try-daily"/);
  assert.match(homeMain, /Try today’s drill|Try today's drill/);
  assert.match(home, /id="home-learn-method"/);
  assert.match(home, /Learn the method/);
  assert.match(home, /id="notation-five-intro"/);
  assert.match(home, /id="home-variant-switch"/);
  assert.equal(FIVE_STICKER_COUNT, 5);
  assert.equal(FIVE_STICKER_HREF, '/drill?drill=EDGE_NOTATION_DRILL&count=5');
  const start = recommendedPracticeStart(FIVE_STICKER_HREF);
  assert.equal(start.kind, 'drill');
  assert.equal(start.drill, DrillType.EDGE_NOTATION_DRILL);
  assert.equal(start.count, 5);
}

function checkDefaultConfigAndPreview(): void {
  installBrowser();
  assert.equal(configuredHomeVariant(storage), 'control');
  assert.equal(resolveHomeVariant({
    returning: false,
    search: '',
    owner: null,
    storageBlocked: false
  }, storage), 'control');
  assert.equal(readHomePreview('?home_preview=treatment'), 'treatment');
  assert.equal(readHomePreview('?home_preview=control'), 'control');
  assert.equal(resolveHomeVariant({
    returning: false,
    search: '?home_preview=treatment',
    owner: null,
    storageBlocked: false
  }, storage), 'treatment');
  assert.equal(configuredHomeVariant(storage), 'control');
  assert.equal(storedHomeAssignment(null, storage), null);
  applyHomeVariantQuery('?home_config=treatment', storage);
  assert.equal(configuredHomeVariant(storage), 'treatment');
  applyHomeVariantQuery('?home_config=control', storage);
  assert.equal(configuredHomeVariant(storage), 'control');
  setHomeVariantConfig('split', storage);
  assert.equal(storage.getItem(HOME_VARIANT_CONFIG_KEY), 'split');
  setHomeVariantConfig('control', storage);
}

function checkEligibilityAndAssignment(): void {
  installBrowser();
  assert.equal(isEligibleHomeVisitor({ returning: false, storageBlocked: false }), true);
  assert.equal(isEligibleHomeVisitor({ returning: true, storageBlocked: false }), false);
  assert.equal(resolveHomeVariant({
    returning: true,
    search: '?home_preview=treatment',
    owner: null,
    storageBlocked: false
  }, storage), null);
  assert.equal(resolveHomeVariant({
    returning: false,
    search: '?home_preview=treatment',
    owner: null,
    storageBlocked: true
  }, storage), 'control');
  setHomeVariantConfig('treatment', storage);
  assert.equal(resolveHomeVariant({
    returning: false,
    search: '',
    owner: null,
    storageBlocked: false
  }, storage), 'treatment');
  setHomeVariantConfig('split', storage);
  const first = resolveHomeVariant({
    returning: false,
    search: '',
    owner: null,
    storageBlocked: false
  }, storage);
  const second = resolveHomeVariant({
    returning: false,
    search: '',
    owner: null,
    storageBlocked: false
  }, storage);
  assert.equal(first, second);
  assert.ok(first === 'control' || first === 'treatment');
  assert.equal(storedHomeAssignment(null, storage), first);
  assert.equal(assignSplitVariant('learner-a'), assignSplitVariant('learner-a'));
  resolveHomeVariant({
    returning: false,
    search: '',
    owner: 'learner-b',
    storageBlocked: false
  }, storage);
  assert.notEqual(storedHomeAssignment('learner-b', storage), null);
  assert.equal(storedHomeAssignment(null, storage), first);
}

function checkExposureOnceAndConsent(): void {
  installBrowser('/');
  recordHomeExposure('treatment', storage);
  recordHomeExposure('control', storage);
  recordHomeExposure('treatment', storage);
  const exposures = queuedMeasurementEvents(storage).filter(event => event.kind === 'home_exposure');
  assert.equal(exposures.length, 1);
  assert.equal(exposures[0].variant, 'treatment');
  assert.equal(firstHomeExposure(null, storage), 'treatment');
  setMeasurementPermitted(false);
  installBrowser('/');
  setMeasurementPermitted(false);
  recordHomeExposure('treatment', storage);
  assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'home_exposure').length, 0);
}

function checkChangedOwnerExposureIsolation(): void {
  installBrowser('/');
  recordHomeExposure('control', storage, null);
  recordHomeExposure('control', storage, 'learner-b');
  const exposures = queuedMeasurementEvents(storage).filter(event => event.kind === 'home_exposure');
  assert.equal(exposures.length, 2);
  assert.deepEqual(exposures.map(event => event.variant), ['control', 'control']);
  assert.equal(firstHomeExposure(null, storage), 'control');
  assert.equal(firstHomeExposure('learner-b', storage), 'control');
  recordHomeExposure('treatment', storage, 'learner-b');
  recordHomeExposure('control', storage, null);
  assert.equal(queuedMeasurementEvents(storage).filter(event => event.kind === 'home_exposure').length, 2);
  assert.equal(firstHomeExposure('learner-b', storage), 'control');
}

function checkIntroCopyHonorsConfiguredLetters(): void {
  const copy = fiveStickerIntroCopy({
    colors: ['white', 'blue'],
    letter: 'a',
    highlighted: 'white'
  });
  assert.match(copy.orientation, /orientation|highlighted/i);
  assert.match(copy.example, /\ba\b/);
  assert.match(copy.example, /white/i);
  assert.match(copy.hint, /letter/i);
  assert.doesNotMatch(`${copy.orientation} ${copy.example} ${copy.hint}`, /The first answer is the highlighted sticker/);
}

checkDefaultControlMarkup();
checkDefaultConfigAndPreview();
checkEligibilityAndAssignment();
checkExposureOnceAndConsent();
checkChangedOwnerExposureIsolation();
checkIntroCopyHonorsConfiguredLetters();
console.log('Growth firstdrill tests passed');
