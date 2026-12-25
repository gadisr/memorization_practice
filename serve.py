#!/usr/bin/env python3
"""
Simple HTTP server for BLD Memory Trainer development.
Run: python serve.py
"""

import http.server
import socketserver
import os
import sys

# Force unbuffered output for Docker logs
sys.stdout.reconfigure(line_buffering=True)
sys.stderr.reconfigure(line_buffering=True)

PORT = int(os.environ.get('PORT', '3000'))
DIRECTORY = "."

class MyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)
    
    def log_message(self, format, *args):
        """Override to ensure logs are flushed immediately"""
        message = format % args
        print(f"[{self.log_date_time_string()}] {message}", flush=True)
    
    def end_headers(self):
        # Allow ES modules
        self.send_header('Access-Control-Allow-Origin', '*')
        # Serve .ts files with JavaScript MIME type for development
        if self.path.endswith('.ts'):
            self.send_header('Content-Type', 'application/javascript')
        # Serve XML files with proper MIME type for SEO
        elif self.path.endswith('.xml'):
            self.send_header('Content-Type', 'application/xml; charset=utf-8')
        # Serve TXT files with proper MIME type for SEO
        elif self.path.endswith('.txt'):
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
        
        # Performance optimizations: Cache headers and compression hints
        path_lower = self.path.lower()
        if any(path_lower.endswith(ext) for ext in ['.js', '.css', '.png', '.jpg', '.jpeg', '.svg', '.woff', '.woff2', '.ico']):
            # Cache static assets for 1 year
            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        elif path_lower.endswith('.html'):
            # Cache HTML for shorter period, allow revalidation
            self.send_header('Cache-Control', 'public, max-age=3600, must-revalidate')
        
        # Compression hint (actual compression would need middleware)
        if any(path_lower.endswith(ext) for ext in ['.js', '.css', '.html', '.json', '.xml']):
            self.send_header('Vary', 'Accept-Encoding')
        
        super().end_headers()
    
    def do_GET(self):
        # Handle API routes - let them through (they should be handled by backend)
        if self.path.startswith('/api/') or self.path.startswith('/health'):
            super().do_GET()
            return
        
        # Redirect root and /index.html to the SPA, keeping ?route= and other query params
        request_path = self.path.split('?', 1)[0]
        if request_path in ('/', '/public/', '/public/index.html', '/index.html'):
            self.path = '/public/index.html'
        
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
        
        # If path doesn't exist and it's not a static file request, serve index.html for SPA routing
        if not path_exists and not any(self.path.endswith(ext) for ext in ['.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg', '.woff', '.woff2', '.ttf', '.eot', '.json', '.xml', '.txt']):
            # This is likely an SPA route - serve index.html
            self.path = '/public/index.html'
        
        # Check if this is an HTML file that needs API base URL injection
        if self.path.endswith('.html') or self.path == '/public/index.html':
            # Get the API base URL from environment variable
            api_base_url = os.environ.get('API_BASE_URL', 'http://localhost:8000/api/v1')
            
            # Read the HTML file
            file_path = 'public/index.html' if self.path == '/public/index.html' else self.path.lstrip('/')
            
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    content = f.read()
                
                # Inject the API base URL script
                script_tag = f'<script>window.API_BASE_URL = "{api_base_url}";</script>'
                
                # Insert the script tag before the closing head tag or at the beginning of body
                if '</head>' in content:
                    content = content.replace('</head>', f'{script_tag}\n</head>')
                elif '<body>' in content:
                    content = content.replace('<body>', f'<body>\n{script_tag}')
                else:
                    content = f'{script_tag}\n{content}'
                
                # Send the modified content
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.end_headers()
                self.wfile.write(content.encode('utf-8'))
                return
                
            except FileNotFoundError:
                # If file not found, fall back to default behavior
                pass
        
        # For all other files, use the default behavior
        super().do_GET()

if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    
    with socketserver.TCPServer(("", PORT), MyHTTPRequestHandler) as httpd:
        print("🧠 BLD Memory Trainer development server running...", flush=True)
        print(f"📍 Server listening on port {PORT}", flush=True)
        print(f"📍 Serving files from: {os.getcwd()}", flush=True)
        print("Press Ctrl+C to stop the server", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n🛑 Server stopped by user", flush=True)


