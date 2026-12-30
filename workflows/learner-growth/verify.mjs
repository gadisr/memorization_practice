import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const order = ['isolation', 'journey', 'reporting', 'firstdrill', 'landings', 'returnpath', 'acceptance'];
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
for (const key of ['TEST_DATABASE_URL','GOOGLE_APPLICATION_CREDENTIALS','CURSOR_API_KEY','LEADS_EXPORT_TOKEN','GITHUB_TOKEN','GH_TOKEN','UX_CAPTURE_DIR','GROWTH_CAPTURE_DIR']) delete env[key];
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
for (const file of ['docs/learner-growth.md','docs/ux-consolidation-release.md','docs/retention-measurement.md','src/services/measurement.ts','src/services/daily-plan.ts','src/ui/share-dialog.ts','backend/alembic/versions/017_add_result_discard.py','backend/scripts/retention_report.py','tests/e2e/ux-acceptance.spec.ts']) read(file);
read('docs/ux-consolidation.md');
read('src/ui/result-card.ts');
assert(read('src/types.ts').includes('ALGORITHM_DRILL'), 'Apply the Algorithms with sharing patch first');
const stages = order.slice(0, index + 1);
const units = stages.filter(id => id !== 'acceptance');
for (const id of stages) {
  const path = 'tests/e2e/growth-' + id + '.spec.ts';
  assert(!/\btest\.(skip|fixme|only)\s*\(/.test(read(path)), 'Disabled or focused test in ' + path);
}
for (const id of units) {
  read('src/tests/growth-' + id + '.test.ts');
  assert(scripts['test:growth-' + id]?.includes('dist/tests/growth-' + id + '.test.js'), 'Register test:growth-' + id);
  assert(scripts.test.split(/\s*&&\s*/).includes('npm run test:growth-' + id), 'Missing from npm test: ' + id);
}
for (const id of ['journey','reporting']) if(stages.includes(id)) read('backend/tests/test_growth_' + id + '.py');
if (final) read('docs/learner-growth-release.md');
run('npm',['run','build']);
if (stage === 'preflight') {
  run('poetry',['run','python','-c','import pytest, sqlalchemy, fastapi, httpx'], 'backend');
  browser('site-health');
  console.log('Growth preflight passed');
  process.exit(0);
}
for (const id of [...units.map(k => 'growth-' + k), 'learning-path','drill-catalog','execution-tracker',
  'retention-activity','retention-review','retention-ux-feedback','feedback-sharing-cards']) {
  run('node',['dist/tests/' + id + '.test.js']);
}
const regressions = {
  isolation: ['analytics','site-health'],
  journey: ['analytics','retention-activity','ux-entry','ux-results'],
  reporting: ['retention-activity','retention-habits','ux-progress'],
  firstdrill: ['ux-home','ux-entry','ux-mobile','ux-results','retention-coach'],
  landings: ['practice-landings','seo-status','course-path','ux-entry'],
  returnpath: ['ux-home','ux-results','ux-progress','ux-sharing','retention-ux-guest-weekly','retention-habits']
};
if (!final) {
  if (index >= 1) pytest('tests/test_retention_metrics.py','tests/test_retention_activity.py','tests/test_growth_journey.py',...(index>=2 ? ['tests/test_growth_reporting.py'] : []));
  browser('growth-' + stage);
  browser(...units.slice(0,-1).map(k => 'growth-' + k), ...regressions[stage]);
} else {
  run('npm',['test']);
  pytest();
  const root = resolve('.attractor/growth-captures');
  mkdirSync(root, { recursive: true });
  env.GROWTH_CAPTURE_DIR = mkdtempSync(root + '/run-');
  console.log('Visual evidence:', env.GROWTH_CAPTURE_DIR);
  browser('growth-acceptance');
  for (const [width,height] of [[360,760],[1440,900]]) {
    for (const view of ['control','treatment','question','result','guide','return']) {
      const path = resolve(env.GROWTH_CAPTURE_DIR, view + '-' + width + '.png');
      const bytes = readFileSync(path);
      assert.equal(bytes.subarray(0,8).toString('hex'), '89504e470d0a1a0a', path);
      assert.equal(bytes.readUInt32BE(16), width, path);
      assert.equal(bytes.readUInt32BE(20), height, path);
    }
  }
  delete env.GROWTH_CAPTURE_DIR;
  browser();
}
console.log('Growth verification passed', stage);
