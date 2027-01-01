#!/usr/bin/env python3
"""
Simple HTTP server for BLD Memory Trainer development.
Run: python serve.py
"""

import hashlib
import http.server
import os
import re
import socketserver
import sys
from urllib.parse import parse_qs, unquote, urljoin, urlsplit

# Force unbuffered output for Docker logs
sys.stdout.reconfigure(line_buffering=True)
sys.stderr.reconfigure(line_buffering=True)

PORT = int(os.environ.get('PORT', '3000'))
DIRECTORY = "."
ROOT = os.path.dirname(os.path.abspath(__file__))
_STAGING_OPS = os.path.join(ROOT, 'ops', 'staging')
if os.path.isdir(_STAGING_OPS) and _STAGING_OPS not in sys.path:
    sys.path.insert(0, _STAGING_OPS)
try:
    import site_gate
except ImportError:
    site_gate = None
SPA_ROUTES = frozenset({'/', '/drill', '/stats', '/tutorials', '/playground', '/settings'})
SPA_PAGE_META = {
    '/tutorials': {
        'description': 'Explore ten blindfold cubing lessons, Speffz lettering, tracing, memorization and execution guides.',
        'title': 'Tutorials &amp; Guides — Blindfold Cubing Training',
        'robots': 'index, follow',
    },
    '/drill': {
        'description': 'Practice Speffz letters, tracing and memorization with interactive blindfold cubing drills.',
        'title': 'Drills — Blindfold Cubing Training',
        'robots': 'noindex, follow',
    },
    '/stats': {
        'description': 'Review your saved practice sessions, drill accuracy and progress over time.',
        'title': 'History — Blindfold Cubing Training',
        'robots': 'noindex, follow',
    },
    '/playground': {
        'description': 'Explore cube moves and practice blindfold cubing techniques.',
        'title': 'Playground — Blindfold Cubing Training',
        'robots': 'noindex, follow',
    },
    '/settings': {
        'description': 'Manage your training and account preferences.',
        'title': 'Settings — Blindfold Cubing Training',
        'robots': 'noindex, follow',
    },
}
STATIC_EXTENSIONS = (
    '.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg',
    '.woff', '.woff2', '.ttf', '.eot', '.json', '.xml', '.txt', '.html', '.webp', '.map'
)

# HTML is rewritten so these files load from /v/<version>/..., which can be cached for a year.
VERSIONED_CSS = ('styles.css', 'course.css', 'tailwind.css', 'site.css')
VERSION_PREFIX = re.compile(r'^/v/[^/]+/')
ASSET_REF = re.compile(r'\b(src|href)=(["\'])([^"\']+)\2', re.IGNORECASE)
TALLY_FORM_ID_RE = re.compile(r'^[A-Za-z0-9]+$')


def public_tally_form_id():
    """Bare alphanumeric Tally form ID, or empty so product feedback stays hidden."""
    raw = (os.environ.get('TALLY_FORM_ID') or '').strip()
    return raw if TALLY_FORM_ID_RE.fullmatch(raw) else ''


def asset_files():
    """Compiled scripts and the two course stylesheets, relative to the project root."""
    files = [f'public/{name}' for name in VERSIONED_CSS]
    for folder, _, names in os.walk(os.path.join(ROOT, 'dist')):
        for name in names:
            if name.endswith('.js'):
                files.append(os.path.relpath(os.path.join(folder, name), ROOT))
    return sorted(files)


def asset_version():
    digest = hashlib.sha1()
    for relative in asset_files():
        path = os.path.join(ROOT, relative)
        try:
            stat = os.stat(path)
        except FileNotFoundError:
            continue
        digest.update(f'{relative}:{stat.st_size}:{stat.st_mtime_ns}\n'.encode())
    return digest.hexdigest()[:12]


def versioned_asset_path(page_path, reference):
    """Absolute path of a versioned asset, or None if this reference is not one."""
    parts = urlsplit(reference)
    if parts.scheme or parts.netloc or not parts.path:
        return None
    # A scheme is required: urljoin('/', '../dist/app.js') drops the leading slash
    absolute = urlsplit(urljoin('http://local' + page_path, parts.path)).path
    name = absolute.rsplit('/', 1)[-1]
    is_css = absolute.count('/') == 1 and name in VERSIONED_CSS
    is_script = absolute.startswith('/dist/') and absolute.endswith('.js')
    if not (is_css or is_script):
        return None
    return absolute


def with_site_navigation(content, file_path):
    """Use the offline app's native links on standalone pages without loading the app."""
    if file_path.startswith('public/admin/') or file_path == 'public/index.html' or 'http-equiv="refresh"' in content.lower():
        return content
    with open(os.path.join(ROOT, 'public/index.html'), encoding='utf-8') as source:
        shell = source.read()

    def fragment(name):
        return shell.split(f'<!-- site-{name} -->', 1)[1].split(f'<!-- /site-{name} -->', 1)[0]

    header = fragment('navigation')
    account = '' if file_path in ('public/login.html', 'public/register.html', 'public/reset-password.html') else (
        '<a class="site-primary" href="/login.html">Login/Sign Up</a>'
    )
    header = re.sub(r'<!-- app-account -->.*?<!-- /app-account -->', account, header, flags=re.S)
    if file_path.startswith('public/guides/') or file_path in ('public/intro.html', 'public/lettering-system.html'):
        header = header.replace('href="/tutorials"', 'href="/tutorials" aria-current="location"')
    elif file_path.startswith('public/practice/'):
        header = header.replace('href="/drill"', 'href="/drill" aria-current="location"')
    content = content.replace('</head>', '<link rel="stylesheet" href="/site.css">\n</head>', 1)
    content = content.replace('<body>', '<body class="site-page">' + header, 1)
    return content.replace('</body>', fragment('footer') + '</body>', 1)


def inject_public_settings(content):
    """Publish the Tally form ID and load the shared feedback module once per document."""
    tally_id = public_tally_form_id()
    tags = f'<script>window.TALLY_FORM_ID = "{tally_id}";</script>'
    if 'product-feedback.js' not in content:
        tags += '\n<script type="module" src="/dist/ui/product-feedback.js"></script>'
    if 'native-share.js' not in content:
        tags += '\n<script type="module" src="/dist/ui/native-share.js"></script>'
    if '</head>' in content:
        return content.replace('</head>', f'{tags}\n</head>', 1)
    return tags + '\n' + content


def apply_spa_seo(content, page_path):
    """Set route-specific titles, canonical URLs and indexing policy."""
    meta = SPA_PAGE_META.get(page_path)
    if not meta:
        return content
    canonical = f'https://blindfoldcubing.com{page_path}'
    content = re.sub(r'<title>.*?</title>', f'<title>{meta["title"]}</title>', content, count=1, flags=re.I | re.S)
    content = re.sub(
        r'<meta name="robots" content="[^"]*"',
        f'<meta name="robots" content="{meta["robots"]}"',
        content,
        count=1,
        flags=re.I,
    )
    content = re.sub(
        r'<link rel="canonical" href="[^"]*"',
        f'<link rel="canonical" href="{canonical}"',
        content,
        count=1,
        flags=re.I,
    )
    content = re.sub(
        r'<meta property="og:url" content="[^"]*"',
        f'<meta property="og:url" content="{canonical}"',
        content,
        count=1,
        flags=re.I,
    )
    # The shared shell contains the homepage's site and app metadata.
    content = re.sub(r'<!-- home-schema -->.*?<!-- /home-schema -->', '', content, flags=re.S)
    if page_path == '/tutorials':
        # Show the same course screen immediately, even before the app starts.
        content = content.replace('id="home-dashboard-screen" class="screen ', 'id="home-dashboard-screen" class="screen hidden ', 1)
        content = content.replace('id="tutorials-screen" class="screen hidden ', 'id="tutorials-screen" class="screen ', 1)
    for field in ('title', 'description'):
        pattern = rf'(<meta (?:name|property)="(?:og:|twitter:)?{field}" content=")[^"]*"'
        content = re.sub(pattern, lambda match: match[1] + meta[field] + '"', content)
    content = re.sub(r'<meta name="twitter:url" content="[^"]*"', f'<meta name="twitter:url" content="{canonical}"', content)
    return content


def rewrite_asset_urls(content, page_path, version):
    def replace(match):
        attribute, quote, reference = match.group(1), match.group(2), match.group(3)
        absolute = versioned_asset_path(page_path, reference)
        if not absolute:
            return match.group(0)
        return f'{attribute}={quote}/v/{version}{absolute}{quote}'

    return ASSET_REF.sub(replace, content)


class MyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def log_message(self, format, *args):
        """Override to ensure logs are flushed immediately"""
        message = format % args
        print(f"[{self.log_date_time_string()}] {message}", flush=True)

    def _request_path(self):
        path = unquote(urlsplit(self.path).path)
        return VERSION_PREFIX.sub('/', path, count=1)

    def _is_versioned_request(self):
        if getattr(self, 'versioned_request', False):
            return True
        return VERSION_PREFIX.match(unquote(urlsplit(self.path).path)) is not None

    def translate_path(self, path):
        path_only, separator, query = path.partition('?')
        stripped = VERSION_PREFIX.sub('/', path_only, count=1)
        return super().translate_path(stripped + separator + query)

    def send_error(self, *args, **kwargs):
        self.is_error_response = True
        super().send_error(*args, **kwargs)

    def _write_body(self, data):
        if getattr(self, 'head_only', False):
            return
        self.wfile.write(data)

    def do_HEAD(self):
        self.head_only = True
        self.do_GET()

    def _gate_enabled(self):
        return site_gate is not None and site_gate.gate_enabled()

    def _gate_allows_request(self):
        if not self._gate_enabled():
            return True
        return site_gate.cookie_matches(self.headers.get('Cookie'))

    def _request_is_secure(self):
        return site_gate.request_is_secure(self.headers)

    def _send_gate_page(self, next_path, error='', status=401):
        body = site_gate.gate_page(next_path, error)
        self.send_response(status)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Robots-Tag', 'noindex, nofollow, noarchive')
        self.end_headers()
        self._write_body(body)

    def _reject_gated_asset(self):
        body = b'Staging password required'
        self.send_response(401)
        self.send_header('Content-Type', 'text/plain; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self._write_body(body)

    def _enforce_site_gate(self):
        """Return True when the password page or a 401 was already sent."""
        if self._gate_allows_request():
            return False
        path = self._request_path()
        if site_gate.wants_html(self.headers.get('Accept'), path):
            self._send_gate_page(path)
        else:
            self._reject_gated_asset()
        return True

    def do_POST(self):
        if not self._gate_enabled() or self._request_path() != site_gate.FORM_PATH:
            if self._enforce_site_gate():
                return
            self.send_error(501, 'Unsupported method (%r)' % self.command)
            return
        length = int(self.headers.get('Content-Length') or '0')
        if length < 0 or length > 4096:
            self._send_gate_page('/', 'Enter the staging password.', 400)
            return
        password, next_path = site_gate.read_form_password(self.rfile.read(length))
        query_next = parse_qs(urlsplit(self.path).query).get('next', [''])[0]
        if query_next:
            next_path = site_gate.safe_next_path(query_next)
        client = self.client_address[0]
        if site_gate.too_many_failures(client):
            self._send_gate_page(next_path, 'Too many attempts. Try again later.', 429)
            return
        if not site_gate.password_matches(password):
            site_gate.record_failure(client)
            self._send_gate_page(next_path, 'That password is not correct.', 401)
            return
        site_gate.clear_failures(client)
        self.send_response(303)
        self.send_header('Location', site_gate.login_redirect(next_path))
        self.send_header('Set-Cookie', site_gate.cookie_header(self._request_is_secure()))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def end_headers(self):
        path_lower = self._request_path().lower()
        # Local ES module loads from another origin; keep CORS on static assets only
        if path_lower.endswith(('.js', '.mjs', '.css', '.map', '.woff', '.woff2', '.json')):
            self.send_header('Access-Control-Allow-Origin', '*')
        # Serve .ts files with JavaScript MIME type for development
        if path_lower.endswith('.ts'):
            self.send_header('Content-Type', 'application/javascript')
        # Serve XML files with proper MIME type for SEO
        elif path_lower.endswith('.xml'):
            self.send_header('Content-Type', 'application/xml; charset=utf-8')
        # Serve TXT files with proper MIME type for SEO
        elif path_lower.endswith('.txt'):
            self.send_header('Content-Type', 'text/plain; charset=utf-8')

        # Performance optimizations: Cache headers and compression hints
        if getattr(self, 'is_error_response', False):
            # A missing file must not stay missing for a year
            self.send_header('Cache-Control', 'no-store')
        elif path_lower.endswith(('.js', '.css')):
            if self._is_versioned_request():
                self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
            else:
                # Unversioned URLs must be rechecked, or a deploy can leave old scripts in place
                self.send_header('Cache-Control', 'no-cache')
        elif path_lower.endswith(('.png', '.jpg', '.jpeg', '.svg', '.woff', '.woff2', '.ico')):
            # Cache static assets for 1 year
            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        elif path_lower.startswith('/admin/') or path_lower.startswith('/public/admin/'):
            self.send_header('Cache-Control', 'no-store')
        elif path_lower.endswith('.html'):
            # Cache HTML for shorter period, allow revalidation
            self.send_header('Cache-Control', 'public, max-age=3600, must-revalidate')

        # Compression hint (actual compression would need middleware)
        if path_lower.endswith(('.js', '.css', '.html', '.json', '.xml')):
            self.send_header('Vary', 'Accept-Encoding')

        super().end_headers()

    def do_GET(self):
        if self._request_path() == '/__stage_health':
            body = b'window.API_BASE_URL = "/api/v1"'
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self._write_body(body)
            return
        if self._enforce_site_gate():
            return

        # Handle API routes - let them through (they should be handled by backend)
        if self.path.startswith('/api/') or self.path.startswith('/health'):
            super().do_GET()
            return

        query = ''
        if '?' in self.path:
            self.path, query = self.path.split('?', 1)
            query = '?' + query

        self.versioned_request = self._is_versioned_request()
        if self.versioned_request:
            self.path = VERSION_PREFIX.sub('/', self.path, count=1)

        request_path = self.path
        if request_path in ('/onboarding.html', '/onboarding', '/onboarding/'):
            self.send_response(301)
            self.send_header('Location', '/intro.html')
            self.send_header('Cache-Control', 'public, max-age=3600')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return

        # Redirect root and /index.html to the SPA, keeping ?route= and other query params
        page_path = request_path
        if request_path in ('/', '/public/', '/public/index.html', '/index.html'):
            self.path = '/public/index.html'
            page_path = '/'
        elif request_path in ('/tutorials/', '/tutorials.html', '/public/tutorials.html'):
            self.send_response(301)
            self.send_header('Location', '/tutorials' + query)
            self.send_header('Content-Length', '0')
            self.end_headers()
            return

        # Check if the requested path exists as a file
        resolved_path = self.translate_path(self.path)
        path_exists = os.path.exists(resolved_path) and os.path.isfile(resolved_path)

        # Fallback for assets under /public
        if not path_exists:
            fallback_path = f'/public{self.path}'
            fallback_resolved = self.translate_path(fallback_path)
            if os.path.exists(fallback_resolved) and os.path.isfile(fallback_resolved):
                self.path = fallback_path
                path_exists = True

        spa_path = request_path.rstrip('/') or '/'
        if not path_exists and spa_path in SPA_ROUTES:
            self.path = '/public/index.html'
            page_path = spa_path
            path_exists = True

        if not path_exists:
            asset_request = any(
                request_path.lower().endswith(ext)
                for ext in STATIC_EXTENSIONS
                if ext != '.html'
            )
            if asset_request:
                self.send_error(404, 'File not found')
                return
            not_found = 'public/404.html'
            try:
                with open(not_found, 'r', encoding='utf-8') as f:
                    content = f.read()
            except FileNotFoundError:
                content = '<!DOCTYPE html><title>Not found</title><h1>Not found</h1>'
            content = with_site_navigation(content, not_found)
            content = inject_public_settings(content)
            body = rewrite_asset_urls(content, page_path, asset_version()).encode('utf-8')
            self.send_response(404)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self._write_body(body)
            return

        # Check if this is an HTML file that needs API base URL injection
        if self.path.endswith('.html') or self.path == '/public/index.html':
            # Get the API base URL from environment variable
            api_base_url = os.environ.get('API_BASE_URL', 'http://localhost:8000/api/v1')

            # Read the HTML file
            file_path = 'public/index.html' if self.path == '/public/index.html' else self.path.lstrip('/')

            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    content = f.read()

                content = with_site_navigation(content, file_path)
                content = inject_public_settings(content)
                content = rewrite_asset_urls(content, page_path, asset_version())
                content = apply_spa_seo(content, page_path)

                # Inject the API base URL script
                script_tag = f'<script>window.API_BASE_URL = "{api_base_url}";</script>'

                # Insert the script tag before the closing head tag or at the beginning of body
                if '</head>' in content:
                    content = content.replace('</head>', f'{script_tag}\n</head>')
                elif '<body>' in content:
                    content = content.replace('<body>', f'<body>\n{script_tag}')
                else:
                    content = f'{script_tag}\n{content}'

                body = content.encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self._write_body(body)
                return

            except FileNotFoundError:
                # If file not found, fall back to default behavior
                pass

        self.path = self.path + query
        if getattr(self, 'head_only', False):
            super().do_HEAD()
            return
        super().do_GET()


class ThreadingServer(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    os.chdir(ROOT)

    with ThreadingServer(("", PORT), MyHTTPRequestHandler) as httpd:
        print("🧠 BLD Memory Trainer development server running...", flush=True)
        print(f"📍 Server listening on port {PORT}", flush=True)
        print(f"📍 Serving files from: {os.getcwd()}", flush=True)
        print("Press Ctrl+C to stop the server", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n🛑 Server stopped by user", flush=True)
