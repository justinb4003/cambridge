#!/usr/bin/env python3
"""Local static dev server for Cambridge Drive & Fly.

Serves the game root at `/` and transparently mounts Open Cambridge's
data assets (`/walk/*`, `/data/*`, `/tour/*`) from `./open-cambridge/`
without duplicating or modifying the upstream repository.
"""

import argparse
import functools
import http.server
import os
import posixpath
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).parent.resolve()
OPEN_CAMBRIDGE = ROOT / "open-cambridge"
UPSTREAM_PREFIXES = ("/walk/", "/data/", "/tour/")


class CambridgeHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".glb": "model/gltf-binary",
        ".bin": "application/octet-stream",
        ".dat": "application/octet-stream",
        ".gz": "application/octet-stream",
        ".wasm": "application/wasm",
    }

    def translate_path(self, path: str) -> str:
        parsed = urllib.parse.urlsplit(path)
        clean = posixpath.normpath(urllib.parse.unquote(parsed.path))
        base = ROOT
        rel = clean.lstrip("/")

        for prefix in UPSTREAM_PREFIXES:
            if clean == prefix.rstrip("/") or clean.startswith(prefix):
                base = OPEN_CAMBRIDGE
                break

        candidate = (base / rel).resolve()
        try:
            candidate.relative_to(base)
        except ValueError:
            return str(base / "__forbidden__")
        return str(candidate)

    def end_headers(self) -> None:
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve Cambridge Drive & Fly locally.")
    parser.add_argument("--port", type=int, default=8080, help="Port to listen on (default: 8080)")
    parser.add_argument("--bind", default="127.0.0.1", help="Address to bind (default: 127.0.0.1)")
    args = parser.parse_args()

    if not OPEN_CAMBRIDGE.is_dir():
        print("Warning: ./open-cambridge directory not found; city tiles will not load.", file=sys.stderr)

    handler = functools.partial(CambridgeHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer((args.bind, args.port), handler)
    print(f"Cambridge Drive & Fly running at http://{args.bind}:{args.port}/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
