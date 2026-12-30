// Isolation: default-deny real telemetry, internal traffic, and fixture collectors

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyInternalTrafficSearch,
  canDispatchRealTelemetry,
  canFlushFirstPartyTelemetry,
  canLoadRealTelemetryScript,
  INTERNAL_TRAFFIC_KEY,
  isInternalTraffic,
  isLocalAnalyticsHost,
  setInternalTraffic
} from '../services/telemetry-policy.js';
import {
  initializeAnalytics,
  isAnalyticsEnabled,
  resetAnalyticsInitialization,
  setAnalyticsCollector,
  setAnalyticsEnabled,
  trackPageView,
  type AnalyticsCollectorEvent
} from '../services/analytics.js';
import {
  flushMeasurementQueue,
  isMeasurementPermitted,
  queuedMeasurementEvents,
  recordVisit,
  setMeasurementPermitted
} from '../services/measurement.js';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
const session = new MemoryStorage();
const requests: string[] = [];
const collected: AnalyticsCollectorEvent[] = [];
const appendedScripts: string[] = [];

function installBrowser(location: {
  protocol: string;
  hostname: string;
  origin: string;
  search?: string;
  pathname?: string;
}, apiBaseUrl?: string): void {
  storage.data.clear();
  session.data.clear();
  requests.length = 0;
  collected.length = 0;
  appendedScripts.length = 0;
  setAnalyticsCollector(null);
  resetAnalyticsInitialization();
  setAnalyticsEnabled(true);
  setMeasurementPermitted(true);

  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true });
  Object.assign(globalThis, {
    window: {
      localStorage: storage,
      sessionStorage: session,
      location: {
        protocol: location.protocol,
        hostname: location.hostname,
        origin: location.origin,
        search: location.search ?? '',
        pathname: location.pathname ?? '/'
      },
      API_BASE_URL: apiBaseUrl,
      dataLayer: [] as unknown[],
      gtag: (...args: unknown[]) => {
        const layer = (globalThis as { window: { dataLayer: unknown[] } }).window.dataLayer;
        layer.push(args);
      }
    },
    document: {
      title: 'Isolation fixture',
      querySelector: () => null,
      createElement: () => {
        const script = { async: false, src: '' };
        return script;
      },
      head: {
        appendChild: (script: { src: string }) => {
          appendedScripts.push(script.src);
        }
      }
    },
    fetch: async (url: string) => {
      requests.push(String(url));
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
  });
}

function htmlFiles(): string[] {
  return ['public', 'public/guides', 'public/practice'].flatMap(dir =>
    existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith('.html')).map(name => join(dir, name)) : []
  );
}

function checkHostPolicy(): void {
  assert.equal(isLocalAnalyticsHost('localhost'), true);
  assert.equal(isLocalAnalyticsHost('127.0.0.1'), true);
  assert.equal(isLocalAnalyticsHost('blindfoldcubing.com'), false);

  const allowed = [
    { protocol: 'https:', hostname: 'blindfoldcubing.com' },
    { protocol: 'https:', hostname: 'www.blindfoldcubing.com' }
  ];
  for (const location of allowed) {
    assert.equal(canLoadRealTelemetryScript(location), true, location.hostname);
    assert.equal(canDispatchRealTelemetry(location), true, location.hostname);
  }

  const denied = [
    { protocol: 'http:', hostname: 'localhost' },
    { protocol: 'http:', hostname: '127.0.0.1' },
    { protocol: 'http:', hostname: '192.168.1.20' },
    { protocol: 'https:', hostname: '192.168.1.20' },
    { protocol: 'https:', hostname: '10.0.0.8' },
    { protocol: 'https:', hostname: '[::1]' },
    { protocol: 'https:', hostname: 'preview.blindfoldcubing.com' },
    { protocol: 'https:', hostname: 'staging.blindfoldcubing.com' },
    { protocol: 'https:', hostname: 'test.blindfoldcubing.com' },
    { protocol: 'http:', hostname: 'blindfoldcubing.com' },
    { protocol: 'https:', hostname: 'blindfoldcubing.com.example' },
    { protocol: 'file:', hostname: '' }
  ];
  for (const location of denied) {
    assert.equal(canLoadRealTelemetryScript(location), false, `${location.protocol}//${location.hostname}`);
    assert.equal(canDispatchRealTelemetry(location), false, `${location.protocol}//${location.hostname}`);
  }
}

function checkInternalSwitchAndInboundLinks(): void {
  installBrowser({ protocol: 'https:', hostname: 'blindfoldcubing.com', origin: 'https://blindfoldcubing.com' });
  assert.equal(isInternalTraffic(), false);
  applyInternalTrafficSearch('?utm_source=reddit&utm_medium=social&internal=1&qa=1&analytics=0');
  assert.equal(isInternalTraffic(), false);
  assert.equal(storage.getItem('bld_measurement_opt_out'), null);
  assert.equal(storage.getItem(INTERNAL_TRAFFIC_KEY), null);

  setInternalTraffic(true);
  assert.equal(isInternalTraffic(), true);
  assert.equal(canLoadRealTelemetryScript({ protocol: 'https:', hostname: 'blindfoldcubing.com' }), false);
  assert.equal(storage.getItem(INTERNAL_TRAFFIC_KEY), '1');

  setInternalTraffic(false);
  assert.equal(isInternalTraffic(), false);
  assert.equal(canLoadRealTelemetryScript({ protocol: 'https:', hostname: 'blindfoldcubing.com' }), true);
}

function checkOptOutBeforeDispatch(): void {
  installBrowser({ protocol: 'https:', hostname: 'www.blindfoldcubing.com', origin: 'https://www.blindfoldcubing.com' });
  setAnalyticsEnabled(false);
  assert.equal(canDispatchRealTelemetry({ protocol: 'https:', hostname: 'www.blindfoldcubing.com' }), false);
  assert.equal(isMeasurementPermitted(), false);
}

async function checkLocalDoesNotLoadOrFlushProduction(): Promise<void> {
  installBrowser(
    { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:3000' },
    'https://blindfoldcubing.com/api/v1'
  );
  initializeAnalytics('G-0S54NJRN55');
  trackPageView('/');
  recordVisit();
  await flushMeasurementQueue();
  assert.equal(appendedScripts.some(src => src.includes('googletagmanager.com')), false);
  assert.equal(requests.some(url => /googletagmanager|google-analytics|blindfoldcubing\.com\/api/.test(url)), false);
  assert.equal(canFlushFirstPartyTelemetry({
    protocol: 'http:',
    hostname: 'localhost',
    apiBaseUrl: 'https://blindfoldcubing.com/api/v1'
  }), false);
}

async function checkLocalFixtureFlushStaysIndependent(): Promise<void> {
  installBrowser(
    { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:3000' },
    'http://localhost:8000/api/v1'
  );
  initializeAnalytics('test');
  recordVisit();
  await flushMeasurementQueue();
  assert.equal(requests.some(url => url.includes('localhost:8000/api/v1/measurement/events')), true);
  assert.equal(queuedMeasurementEvents(storage).length, 0);
}

async function checkPermittedMockedEmission(): Promise<void> {
  installBrowser({
    protocol: 'https:',
    hostname: 'blindfoldcubing.com',
    origin: 'https://blindfoldcubing.com'
  });
  setAnalyticsCollector((event: AnalyticsCollectorEvent) => collected.push(event));
  initializeAnalytics('G-0S54NJRN55');
  trackPageView('/intro.html', 'Lesson 1');
  assert.equal(collected.filter(event => event.name === 'page_view').length, 1);
  assert.equal(collected[0].parameters.page_path, '/intro.html');
  assert.equal(appendedScripts.length, 0);
  assert.equal(isAnalyticsEnabled(), true);

  setAnalyticsCollector(null);
  setInternalTraffic(true);
  collected.length = 0;
  trackPageView('/drill');
  assert.equal(collected.length, 0);
}

function checkEmittersAndStaticGuard(): void {
  const gaInit = readFileSync('public/ga-init.js', 'utf8');
  const analytics = readFileSync('src/services/analytics.ts', 'utf8');
  const staticAnalytics = readFileSync('src/analytics-static.ts', 'utf8');
  const measurement = readFileSync('src/services/measurement.ts', 'utf8');
  const serve = readFileSync('serve.py', 'utf8');
  const index = readFileSync('public/index.html', 'utf8');

  assert.match(gaInit, /localhost/);
  assert.match(gaInit, /https:/);
  assert.match(gaInit, /blindfoldcubing\.com/);
  assert.match(gaInit, /bld_internal_traffic|internal.?traffic/i);
  assert.match(analytics, /telemetry-policy/);
  assert.match(staticAnalytics, /initializeAnalytics/);
  assert.match(measurement, /canFlushFirstPartyTelemetry|telemetry-policy/);
  assert.equal(index.includes('googletagmanager.com'), false, 'index must not preconnect to GA before the host gate');
  assert.equal(serve.includes('googletagmanager.com/gtag'), false);

  for (const page of htmlFiles()) {
    const html = readFileSync(page, 'utf8');
    if (html.includes('/ga-init.js')) {
      const before = html.split('/ga-init.js')[0];
      assert.equal(before.includes('googletagmanager.com/gtag/js'), false, page);
    }
  }
}

async function run(): Promise<void> {
  checkHostPolicy();
  checkInternalSwitchAndInboundLinks();
  checkOptOutBeforeDispatch();
  await checkLocalDoesNotLoadOrFlushProduction();
  await checkLocalFixtureFlushStaysIndependent();
  await checkPermittedMockedEmission();
  checkEmittersAndStaticGuard();
  console.log('growth isolation tests passed');
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
