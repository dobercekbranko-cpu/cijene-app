"""Find the Cloudflare account the token belongs to, and keep the account and the app's address
out of the log (logs of a public repository can be read by anyone). Used by "Publish app".

Reads TOKEN and, optionally, ACCOUNT. Writes CF_ACCOUNT for the later steps.
"""
import json
import os
import sys
import urllib.error
import urllib.request

API = os.environ.get("CF_API", "https://api.cloudflare.com/client/v4")


def get(path):
    req = urllib.request.Request(API + path, headers={"Authorization": "Bearer " + os.environ["TOKEN"].strip()})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)["result"]
    except urllib.error.HTTPError as e:
        sys.exit(f"::error::Cloudflare refused the token (HTTP {e.code}). Is CLOUDFLARE_API_TOKEN complete, "
                 "and made from the template 'Edit Cloudflare Workers'?")


account = os.environ.get("ACCOUNT", "").strip()
if not account:
    accounts = get("/accounts")
    if len(accounts) != 1:
        sys.exit(f"::error::The token can use {len(accounts)} accounts. Limit it to one, or add the secret CLOUDFLARE_ACCOUNT_ID")
    account = accounts[0]["id"]
    print(f"::add-mask::{accounts[0]['name']}")
print(f"::add-mask::{account}")
print(f"::add-mask::{get(f'/accounts/{account}/workers/subdomain')['subdomain']}")
with open(os.environ["GITHUB_ENV"], "a") as f:
    f.write(f"CF_ACCOUNT={account}\n")
print("token accepted")
