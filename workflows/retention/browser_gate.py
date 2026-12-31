"""Run Playwright against this checkout while holding a unique loopback port."""

import os
from pathlib import Path
import subprocess
import sys
from threading import Thread

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from serve import MyHTTPRequestHandler, ThreadingServer  # noqa: E402


class TestHandler(MyHTTPRequestHandler):
    def log_message(self, fmt, *args):
        # Keep asset requests from pushing failed assertions out of gate output.
        if len(args) > 1 and str(args[1]).startswith("5"):
            super().log_message(fmt, *args)


def main(args):
    os.chdir(ROOT)
    with ThreadingServer(("127.0.0.1", 0), TestHandler) as server:
        url = f"http://127.0.0.1:{server.server_address[1]}"
        env = dict(os.environ, PLAYWRIGHT_BASE_URL=url,
                   PLAYWRIGHT_SKIP_WEBSERVER="1", USE_DOCKER="false")
        print(f"Testing {ROOT} at {url}", flush=True)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            return subprocess.run(
                ["npm", "run", "test:e2e", "--", *args], cwd=ROOT, env=env
            ).returncode
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
