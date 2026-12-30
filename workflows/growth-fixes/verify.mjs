import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const order = ['order', 'variants', 'summaries', 'intro', 'migration', 'acceptance'];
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
delete env.FIX_CAPTURE_DIR;
delete env.PYTHONOPTIMIZE;
const python = (...args) => run('poetry',['run','python',...args], 'backend');
const probe = (file,...args) => python('../workflows/growth-fixes/' + file + '.py',...args);
const browser = (...ids) => run('python3',['workflows/retention/browser_gate.py','--workers=1',...ids.map(id=>'tests/e2e/'+id+'.spec.ts')]);
const scripts = JSON.parse(read('package.json')).scripts;
for(const p of ['docs/learner-growth-release.md','backend/src/services/growth_report.py','backend/alembic/versions/018_add_journey_measurement.py','src/services/home-variant.ts','src/services/return-path.ts','workflows/retention/browser_gate.py','tests/e2e/growth-acceptance.spec.ts']) read(p);
if(stage === 'preflight'){
  probe('postgres','--check');
  python('-c','import pytest, sqlalchemy, psycopg2, fastapi, httpx');
  run('npm',['run','build']);
  browser('site-health');
  console.log('Preflight passed');
  process.exit(0);
}
const done = order.slice(0,index+1);
const focused = ['order','variants','migration'].filter(k=>done.includes(k)).map(k=>'tests/test_fix_'+k+'.py');
const ui = ['variants','summaries','intro','acceptance'].filter(k=>done.includes(k));
for (const file of focused) {
  const body = read('backend/'+file);
  assert(/def test_/.test(body) && !/pytest\.(?:mark\.)?(?:skip|xfail)/.test(body),file);
}
for (const k of ui) {
  const path = 'tests/e2e/fix-'+k+'.spec.ts';
  assert(!/\b(?:test|describe)\.(skip|fixme|only)\s*\(/.test(read(path)),path);
}
for(const k of ['summaries','intro'].filter(id=>done.includes(id))){
  read('src/tests/fix-'+k+'.test.ts');
  assert(scripts['test:fix-'+k]?.includes('dist/tests/fix-'+k+'.test.js') && scripts.test.split(/\s*&&\s*/).includes('npm run test:fix-'+k),'Register '+k);
}
if(index>=4) read('docs/growth-fixes-migration.md');
if(final) read('docs/growth-fixes-release.md');
probe('regression','order');
if(index>=1) probe('regression','variants');
python('-m','pytest','-q','-rs',...focused,'tests/test_growth_reporting.py','tests/test_growth_journey.py','tests/test_retention_metrics.py');
if(index>=4) probe('postgres');
if(final){
  run('npm',['test']);
  python('-m','pytest','-q','-rs');
  const root=resolve('.attractor/growth-fixes-captures');
  mkdirSync(root,{recursive:true});
  env.FIX_CAPTURE_DIR=mkdtempSync(root+'/run-');
  console.log('Screenshots:',env.FIX_CAPTURE_DIR);
  browser('fix-acceptance');
  for(const [w,h] of [[360,760],[1440,900]]) for(const view of ['intro','hint','result','returning']){
    const file=resolve(env.FIX_CAPTURE_DIR,view+'-'+w+'.png');
    const b=readFileSync(file);
    assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a',file);
    assert.equal(b.readUInt32BE(16),w,file);
    assert.equal(b.readUInt32BE(20),h,file);
  }
  delete env.FIX_CAPTURE_DIR;
  browser();
} else if(index>=1 && index<=3){
  run('npm',['run','build']);
  for(const k of ['summaries','intro'].filter(id=>done.includes(id))) run('node',['dist/tests/fix-'+k+'.test.js']);
  const prior={variants:['growth-firstdrill','growth-journey','growth-reporting'],summaries:['growth-returnpath','ux-results','ux-progress','retention-coach'],intro:['growth-firstdrill','ux-mobile','notation-input','growth-acceptance']};
  browser(...ui.map(k=>'fix-'+k),...prior[stage]);
}
console.log('Growth fixes verified:',stage);
