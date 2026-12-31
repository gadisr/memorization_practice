// Independent follow-up gate. Run from the product checkout root.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const order = ['feedback', 'physical-solve', 'guest-weekly', 'acceptance']
const item = process.argv[2]
const index = order.indexOf(item)
assert(index >= 0, 'Unknown follow-up item')
const final = item === 'acceptance'
const through = order.slice(0, index + 1)
const subjects = through.filter(id => id !== 'acceptance')
const env = {
  ...process.env, CI: '1', FIREBASE_PROJECT_ID: 'test',
  DATABASE_URL: 'postgresql+psycopg2://unused@127.0.0.1:1/no_database',
  FIREBASE_CREDENTIALS_PATH: '', RESEND_API_KEY: '', BREVO_API_KEY: '',
  MAIL_SEQUENCE_ENABLED: 'false', COACHING_ENABLED: 'true',
  API_BASE_URL: 'http://localhost:8000/api/v1', PORT: '0'
}
for (const key of ['TEST_DATABASE_URL', 'GOOGLE_APPLICATION_CREDENTIALS', 'CURSOR_API_KEY', 'LEADS_EXPORT_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key]

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { env, stdio: 'inherit', ...options })
  if (result.error) throw result.error
  assert.equal(result.status, 0, cmd + ' failed: ' + (result.status ?? result.signal))
}
function requireFile(path) {
  assert(existsSync(path) && readFileSync(path, 'utf8').trim(), 'Missing or empty ' + path)
}
requireFile('docs/retention-ux-followup.md')
requireFile('workflows/retention/verify.mjs')
run('git', ['diff', '--check', 'HEAD'])
const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts
for (const id of subjects) {
  requireFile('src/tests/retention-ux-' + id + '.test.ts')
  requireFile('backend/tests/test_retention_ux_' + id.replaceAll('-', '_') + '.py')
  const script = 'test:retention-ux-' + id
  assert(scripts[script]?.includes('dist/tests/retention-ux-' + id + '.test.js'), 'Missing test script ' + script)
  assert(scripts.test?.split(/\s*&&\s*/).includes('npm run ' + script), 'npm test must invoke ' + script)
}
const newJourneys = through.map(id => 'tests/e2e/retention-ux-' + id + '.spec.ts')
for (const path of newJourneys) requireFile(path)

if (final) {
  requireFile('docs/retention-ux-release.md')
  // The proven original acceptance gate runs full npm test, PostgreSQL migrations/tests,
  // every original retention journey, and all browser tests (including the new ones).
  run('node', ['workflows/retention/verify.mjs', 'acceptance'])
} else {
  run('npm', ['run', 'build'])
  for (const id of subjects) run('node', ['dist/tests/retention-ux-' + id + '.test.js'])
  // Test the prior TypeScript contracts affected by each change, too.
  for (const id of ['trust', 'activity', 'review', 'attempts', 'coach', 'habits', 'mail']) {
    run('node', ['dist/tests/retention-' + id + '.test.js'])
  }
  // Named runs also reject an empty collection in an individual new test module.
  for (const id of subjects) {
    run('poetry', ['run', 'python', '-m', 'pytest', '-q', '-rs',
      'tests/test_retention_ux_' + id.replaceAll('-', '_') + '.py'], { cwd: 'backend' })
  }
  run('poetry', ['run', 'python', '-m', 'pytest', '-q', '-rs'], { cwd: 'backend' })
  const previous = ['tests/e2e/retention-coach.spec.ts', 'tests/e2e/retention-review.spec.ts']
  if (index >= 1) previous.push('tests/e2e/retention-attempts.spec.ts', 'tests/e2e/retention-acceptance.spec.ts')
  if (index >= 2) previous.push('tests/e2e/retention-habits.spec.ts')
  run('python3', ['workflows/retention/browser_gate.py', '--workers=1', ...newJourneys, ...previous])
}
console.log('Retention UX checks passed for', item)
