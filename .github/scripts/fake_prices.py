"""Answers GET /api/v1/products?keys=p:1,p:2 with one low price for each, for trying the notifications."""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse


class Prices(BaseHTTPRequestHandler):
    def do_GET(self):
        keys = parse_qs(urlparse(self.path).query).get("keys", [""])[0].split(",")
        body = json.dumps({"products": [{"key": k, "asked": k, "name": k, "min_price": 0.11, "store": {"chain_name": "Lidl"}} for k in keys if k]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        print("asked for", keys, flush=True)


HTTPServer(("", 8099), Prices).serve_forever()
