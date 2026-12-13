"""A throwaway OIDC signing key for the film capture, on localhost only.

    backend/venv/bin/python film/capture/dev_issuer.py <token-file>

Serves a fresh RSA public key at http://127.0.0.1:8099/jwks.json and writes one short-lived access token for
a synthetic duty officer to <token-file>. The film's throwaway API trusts this issuer (OIDC_ISSUER and
OIDC_JWKS_URL point here), so the capture can make the one crew assignment the story turns on. The key
lives in memory and dies with the process; nothing here is a real credential.
"""
import base64
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

ISSUER = "http://127.0.0.1:8099"
key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
numbers = key.public_key().public_numbers()


def b64(value: int) -> str:
    raw = value.to_bytes((value.bit_length() + 7) // 8, "big")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


jwks = {"keys": [{"kty": "RSA", "kid": "film", "use": "sig", "alg": "RS256", "n": b64(numbers.n), "e": b64(numbers.e)}]}
now = int(time.time())
token = jwt.encode(
    {"iss": ISSUER, "aud": "aegis-api", "sub": "film-duty-officer", "iat": now, "exp": now + 2 * 3600,
     "organization_id": sys.argv[2] if len(sys.argv) > 2 else "fcfrd-demo",
     "roles": ["duty_officer"], "name": "Duty officer"},
    key, algorithm="RS256", headers={"kid": "film"},
)
with open(sys.argv[1], "w") as handle:
    handle.write(token)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps(jwks if self.path.startswith("/jwks") else {"issuer": ISSUER, "jwks_uri": f"{ISSUER}/jwks.json"}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


HTTPServer(("127.0.0.1", 8099), Handler).serve_forever()
