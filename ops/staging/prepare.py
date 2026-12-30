"""Prepare a fresh staging archive only. Never edit either Git checkout."""
import json
import re
import sys
from pathlib import Path


def replace(file, before, after):
    path = Path(file)
    body = path.read_text()
    if before not in body:
        raise SystemExit(f'Staging build contract changed in {file}')
    path.write_text(body.replace(before, after))


def prepare(config, expected):
    if not Path('.stage-archive').is_file() or Path('.git').exists():
        raise SystemExit('Run through ops/staging/deploy.sh on a fresh archive')
    keys = ['projectId', 'authDomain', 'appId', 'apiKey', 'messagingSenderId']
    web = {key: config[key] for key in keys}
    if (not all(isinstance(v, str) and v for v in web.values())
            or web['projectId'] != expected or expected == 'cube-trainer-ce95a'
            or web['authDomain'] != expected + '.firebaseapp.com'):
        raise SystemExit('Use a separate Firebase web app matching STAGE_FIREBASE_PROJECT')
    web['measurementId'] = ''
    path = Path('src/config/firebase-config.ts')
    source, count = re.subn(r'const firebaseConfig = \{.*?\};',
                            lambda _: 'const firebaseConfig = ' + json.dumps(web) + ';',
                            path.read_text(), flags=re.S)
    if count != 1:
        raise SystemExit('Unexpected Firebase configuration')
    path.write_text(source)
    replace('src/services/analytics.ts', 'export function initializeAnalytics(measurementId: string): void {',
            'export function initializeAnalytics(measurementId: string): void {\n  measurementId = ""; // staging')
    Path('public/ga-init.js').write_text('window.dataLayer = []; window.gtag = function () {};\n')
    for file in ('src/services/api-client.ts', 'src/services/measurement.ts',
                 'src/services/leads-api.ts', 'public/unsubscribe.html'):
        if file == 'src/services/measurement.ts' and not Path(file).exists():
            continue  # The retention branch introduces this service.
        replace(file, 'https://blindfoldcubing.com/api/v1', '/api/v1')
    replace('src/services/leads-api.ts', 'http://localhost:8000/api/v1', '/api/v1')
    replace('public/index.html', 'class="nav-logo">', 'class="nav-logo" aria-label="Staging home"><small>STAGE</small>')
    Path('public/robots.txt').write_text('User-agent: *\nDisallow: /\n')


if __name__ == '__main__':
    prepare(json.loads(Path(sys.argv[1]).read_text()), sys.argv[2])
