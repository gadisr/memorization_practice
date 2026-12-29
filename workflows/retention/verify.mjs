// Invoked by Attractor in the product checkout. No Cursor credentials needed.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const order = 'trust activity metrics review attempts coach habits mail acceptance'.split(' ')
const item = process.argv[2]
const index = order.indexOf(item)
assert(index >= 0, 'Unknown retention item')
const final = item === 'acceptance'
const through = order.slice(0, index + 1)
const env = { ...process.env, CI: '1', FIREBASE_PROJECT_ID: 'test',
  DATABASE_URL: 'postgresql+psycopg2://unused@127.0.0.1:1/no_database',
  RESEND_API_KEY: '', BREVO_API_KEY: '', FIREBASE_CREDENTIALS_PATH: '',
  PLAYWRIGHT_BASE_URL: 'http://localhost:3000', USE_DOCKER: 'false',
  PLAYWRIGHT_SKIP_WEBSERVER: '0' }
for (const key of ['TEST_DATABASE_URL', 'GOOGLE_APPLICATION_CREDENTIALS', 'CURSOR_API_KEY',
  'LEADS_EXPORT_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key]

function run(cmd, args, options = {}) {
  const child = spawnSync(cmd, args, { env, stdio: 'inherit', ...options })
  if (child.error) throw child.error
  if (child.status !== 0) {
    if (child.stderr) console.error(child.stderr.toString().slice(-1500))
    throw new Error(cmd + ' failed with ' + (child.status ?? child.signal))
  }
  return child.stdout?.toString().trim()
}
function requireFile(path) {
  assert(existsSync(path) && readFileSync(path, 'utf8').trim(), 'Missing or empty ' + path)
}
function pytest(args, overrides = {}) {
  run('poetry', ['run', 'python', '-m', 'pytest', '-q', ...args],
    { cwd: 'backend', env: { ...env, ...overrides } })
}

async function migrationGate() {
  // Ephemeral, no host mounts, no registry access, random loopback port.
  const name = 'retention-test-' + randomUUID()
  const pass = randomUUID()
  const docker = (...args) => run('docker', args, { stdio: 'pipe' })
  docker('run', '--pull=never', '--rm', '-d', '--name', name,
    '-e', 'POSTGRES_PASSWORD=' + pass, '-e', 'POSTGRES_DB=retention_test',
    '-p', '127.0.0.1::5432', 'postgres:15-alpine')
  try {
    const port = docker('port', name, '5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]
    assert(port, 'Expected a loopback-only Postgres port')
    let ready = false
    for (let i = 0; i < 60; i++) {
      const probe = spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1',
        '-U', 'postgres', '-d', 'retention_test'], { env, stdio: 'ignore' })
      if (probe.status === 0) { ready = true; break }
      await sleep(1000)
    }
    assert(ready, 'Postgres did not become ready')
    const url = 'postgresql+psycopg2://postgres:' + pass + '@127.0.0.1:' + port + '/retention_test'
    // Alembic env.py gives DATABASE_URL priority over its Config.
    pytest(['-rs'], { DATABASE_URL: url, TEST_DATABASE_URL: url })
  } finally {
    docker('stop', '--time', '2', name)
  }
}

requireFile('docs/retention-habits-plan.md')
requireFile('package.json')
run('git', ['diff', '--check', 'HEAD'])
const subjects = through.filter(id => id !== 'acceptance')
for (const id of subjects) {
  requireFile('src/tests/retention-' + id + '.test.ts')
  requireFile('backend/tests/test_retention_' + id + '.py')
}
if (through.includes('activity')) requireFile('backend/tests/test_alembic_retention.py')
if (through.includes('metrics')) requireFile('docs/retention-measurement.md')
if (through.includes('mail')) requireFile('docs/retention-mail.md')
if (final) requireFile('docs/retention-release.md')
const journeys = through.filter(id => !['trust', 'metrics'].includes(id))
  .map(id => 'tests/e2e/retention-' + id + '.spec.ts')
for (const file of journeys) requireFile(file)

run('npm', final ? ['test'] : ['run', 'build'])
for (const id of subjects) run('node', ['dist/tests/retention-' + id + '.test.js'])
if (final) await migrationGate()
else {
  // Run each named suite explicitly so empty collection fails.
  pytest(['tests/test_retention_' + item + '.py'])
  pytest([])
}
if (journeys.length) run('npm', ['run', 'test:e2e', '--', '--workers=1', ...journeys])
if (final) run('npm', ['run', 'test:e2e', '--', '--workers=2'])
console.log('Retention checks passed for', item)
