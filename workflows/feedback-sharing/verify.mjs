// Run from the product checkout root. No third-party credentials are required.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const order = ['tally', 'native', 'cards', 'acceptance'];
const stage = process.argv[2];
const preflight = stage === 'preflight';
assert(preflight || order.includes(stage), 'Expected preflight, tally, native, cards or acceptance');
const env = { ...process.env, CI: '1', PORT: '0', TALLY_FORM_ID: '',
  API_BASE_URL: 'http://localhost:8000/api/v1', FIREBASE_PROJECT_ID: 'test',
  FIREBASE_CREDENTIALS_PATH: '', MAIL_SEQUENCE_ENABLED: 'false' };
for (const key of ['CURSOR_API_KEY', 'GH_TOKEN', 'GITHUB_TOKEN', 'GOOGLE_APPLICATION_CREDENTIALS',
  'RESEND_API_KEY', 'BREVO_API_KEY', 'LEADS_EXPORT_TOKEN', 'TEST_DATABASE_URL']) delete env[key];
function run(cmd, ...args) {
  console.log('>', cmd, ...args);
  const result = spawnSync(cmd, args, { stdio: 'inherit', env });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, cmd + ' failed ' + (result.signal || result.status));
}
function read(file) {
  const body = readFileSync(file, 'utf8').trim();
  assert(body, 'Empty file ' + file);
  return body;
}
const scripts = JSON.parse(read('package.json')).scripts;
const browser = 'workflows/retention/browser_gate.py';
read(browser);
read('docs/feedback-sharing.md');
read('public/site.css');
assert(read('public/index.html').includes('id="main-footer"'), 'Shared footer missing');
const journeys = [];
for (const id of order.slice(0, order.indexOf(stage) + 1)) {
  const name = 'feedback-sharing-' + id;
  read('src/tests/' + name + '.test.ts');
  const spec = 'tests/e2e/' + name + '.spec.ts';
  read(spec);
  journeys.push(spec);
  assert(scripts['test:' + name]?.includes('dist/tests/' + name + '.test.js'), 'Missing test:' + name);
  assert(scripts.test.split(/\s*&&\s*/).includes('npm run test:' + name), 'Register ' + name + ' in npm test');
}
if (stage === 'acceptance') read('docs/feedback-sharing-release.md');
run('npm', 'run', 'build');
if (preflight) {
  // Catch a broken browser installation or port binding before spending agent time.
  run('python3', browser, '--workers=1', 'tests/e2e/site-health.spec.ts');
} else {
  for (const id of order.slice(0, order.indexOf(stage) + 1)) {
    run('node', 'dist/tests/feedback-sharing-' + id + '.test.js');
  }
  for (const suite of ['retention-ux-feedback', 'course-pages', 'drill-catalog', 'attribution']) {
    run('node', 'dist/tests/' + suite + '.test.js');
  }
  if (stage === 'acceptance') run('npm', 'test');
  // Each new spec must collect tests on its own. Final pass also runs the full browser suite.
  for (const spec of journeys) run('python3', browser, '--workers=1', spec);
  if (stage === 'acceptance') run('python3', browser, '--workers=1');
  else run('python3', browser, '--workers=1', 'tests/e2e/tutorial.spec.ts', 'tests/e2e/retention-ux-feedback.spec.ts');
}
console.log('Feedback and sharing gate passed', stage);
