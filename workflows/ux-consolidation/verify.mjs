import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const order = ['home', 'entry', 'mobile', 'results', 'sharing', 'progress', 'acceptance'];
const stage = process.argv[2];
const index = order.indexOf(stage);
const final = stage === 'acceptance';
assert(index >= 0 || stage === 'preflight', 'Unknown stage');
const env = {
  ...process.env, CI: '1', PORT: '0', API_BASE_URL: 'http://localhost:8000/api/v1',
  TALLY_FORM_ID: '', FIREBASE_PROJECT_ID: 'test', FIREBASE_CREDENTIALS_PATH: '',
  DATABASE_URL: 'postgresql+psycopg2://unused@127.0.0.1:1/no_database',
  RESEND_API_KEY: '', BREVO_API_KEY: '', MAIL_SEQUENCE_ENABLED: 'false', COACHING_ENABLED: 'true'
};
for (const key of ['TEST_DATABASE_URL','GOOGLE_APPLICATION_CREDENTIALS','CURSOR_API_KEY','LEADS_EXPORT_TOKEN','GITHUB_TOKEN','GH_TOKEN','UX_CAPTURE_DIR']) delete env[key];
const run = (cmd, args, cwd = '.') => {
  console.log('>', cmd, ...args);
  const result = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, cmd + ' failed ' + (result.signal ?? result.status));
};
function read(file) {
  const data = readFileSync(file, 'utf8').trim();
  assert(data, 'Empty ' + file);
  return data;
}
const scripts = JSON.parse(read('package.json')).scripts;
const helper = 'workflows/retention/browser_gate.py';
const browser = (...names) => run('python3', [helper, '--workers=1', ...names.map(n => 'tests/e2e/' + n + '.spec.ts')]);
const pytest = (...files) => run('poetry', ['run','python','-m','pytest','-q','-rs',...files], 'backend');
read(helper);
read('docs/ux-consolidation.md');
read('src/ui/result-card.ts');
assert(read('src/types.ts').includes('ALGORITHM_DRILL'), 'Apply the Algorithms with sharing patch first');
const stages = order.slice(0, index + 1);
const units = stages.filter(id => id !== 'acceptance');
for (const id of stages) {
  const path = 'tests/e2e/ux-' + id + '.spec.ts';
  assert(!/\btest\.(skip|fixme|only)\s*\(/.test(read(path)), 'Disabled or focused test in ' + path);
}
for (const id of units) {
  read('src/tests/ux-' + id + '.test.ts');
  assert(scripts['test:ux-' + id]?.includes('dist/tests/ux-' + id + '.test.js'), 'Register test:ux-' + id);
  assert(scripts.test.split(/\s*&&\s*/).includes('npm run test:ux-' + id), 'Missing from npm test: ' + id);
}
if (index >= 3) read('backend/tests/test_ux_results.py');
if (final) read('docs/ux-consolidation-release.md');
run('npm',['run','build']);
if (stage === 'preflight') {
  run('poetry',['run','python','-c','import pytest, sqlalchemy, fastapi, httpx'], 'backend');
  browser('site-health');
  console.log('UX preflight passed');
  process.exit(0);
}
for (const id of [...units.map(k => 'ux-' + k), 'learning-path','drill-catalog','execution-tracker',
  'retention-activity','retention-review','retention-ux-feedback','feedback-sharing-cards']) {
  run('node',['dist/tests/' + id + '.test.js']);
}
const regressions = {
  home: ['homepage-course-map','learning-path','retention-coach','leads','onboarding-polish'],
  entry: ['drill-catalog','course-path','retention-coach','feedback-sharing-native'],
  mobile: ['notation-input','navigation','tracing-complete'],
  results: ['retention-activity','retention-review','retention-ux-feedback','signed-in-practice','tracing-complete'],
  sharing: ['feedback-sharing-tally','feedback-sharing-native','feedback-sharing-cards','feedback-sharing-acceptance','retention-ux-feedback'],
  progress: ['stats-page','retention-habits','retention-ux-guest-weekly','signed-in-identity','retention-coach']
};
if (index >= 3) pytest('tests/test_ux_results.py','tests/test_retention_activity.py','tests/test_retention_ux_feedback.py');
if (!final) {
  browser('ux-' + stage);
  browser(...units.slice(0,-1).map(k => 'ux-' + k), ...regressions[stage]);
} else {
  run('npm',['test']);
  pytest();
  const root = resolve('.attractor/ux-captures');
  mkdirSync(root, { recursive: true });
  env.UX_CAPTURE_DIR = mkdtempSync(root + '/run-');
  console.log('Visual evidence:', env.UX_CAPTURE_DIR);
  browser('ux-acceptance');
  for (const [width,height] of [[360,760],[1440,900]]) {
    for (const view of ['new-home','return-home','daily','algorithm','active','result','share','history']) {
      const path = resolve(env.UX_CAPTURE_DIR, view + '-' + width + '.png');
      const bytes = readFileSync(path);
      assert.equal(bytes.subarray(0,8).toString('hex'), '89504e470d0a1a0a', path);
      assert.equal(bytes.readUInt32BE(16), width, path);
      assert.equal(bytes.readUInt32BE(20), height, path);
    }
  }
  delete env.UX_CAPTURE_DIR;
  browser();
}
console.log('UX verification passed', stage);
