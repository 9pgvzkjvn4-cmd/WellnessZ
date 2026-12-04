#!/usr/bin/env python3
"""SmartAudit Desktop launcher.

Builds the synthetic sandbox data on first run (sandbox mode), starts the loopback server on
127.0.0.1 and opens the browser.

  python start_sandbox.py                                   sandbox (config.json)
  python start_sandbox.py --config config.dev.json          dev: PostgreSQL dev replica
  python start_sandbox.py --config config.production.json   live: hospital replica + SMTP relay
Options: --port N, --no-browser, --no-build
"""

import argparse
import os
import sys
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)

if sys.version_info < (3, 10):
    sys.exit("SmartAudit Desktop needs Python 3.10 or later.")

from smartaudit_desktop import __version__, config, server  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description="SmartAudit Desktop launcher")
    ap.add_argument("--config", default=None, help="config file (default config.json or $SMARTAUDIT_CONFIG)")
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--no-build", action="store_true", help="do not build sandbox data if missing")
    a = ap.parse_args()
    path = a.config
    if path and not os.path.isabs(path):
        path = os.path.join(ROOT, path) if not os.path.exists(path) else os.path.abspath(path)
    try:
        cfg = config.load(path)
        if a.port:
            cfg["port"] = a.port
            config.validate(cfg)
    except config.ConfigError as e:
        sys.exit(f"Configuration error: {e}")
    if cfg["mode"] == "sandbox" and not a.no_build:
        d = cfg["sandbox_data_dir"]
        need = ["sap_s4hana", "oracle_health", "epic_clarity", "infor_cloudsuite", "homegrown_his"]
        if not all(os.path.exists(os.path.join(d, n + ".sqlite")) for n in need):
            print("Building the synthetic sandbox hospital (first run, about 5 s)...")
            from synth import generate_hospital
            generate_hospital.main(["--out", d])
    url = f"http://127.0.0.1:{cfg['port']}/"

    def ready(httpd):
        print(f"SmartAudit Desktop {__version__} ({cfg['mode']} mode) listening on {url}  (Ctrl+C to stop)")
        if cfg["mode"] != "live" and cfg["mailer"]["kind"] == "sandbox":
            print("Sign-in codes appear in the on-screen sandbox mailbox, in outbox/ and here in the console.")
        if not a.no_browser:
            threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    try:
        server.serve(cfg, ready)
    except OSError as e:
        sys.exit(f"Could not listen on {url}: {e}")


if __name__ == "__main__":
    main()
