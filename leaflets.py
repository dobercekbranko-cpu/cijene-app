"""The chains' current leaflets, from the chains' own pages.

  python leaflets.py look [chain ...]     what the official pages hold (no database; for writing the readers)
"""
import argparse
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser

USER_AGENT = "CijeneApp/0.1 (supermarket price comparison; reads leaflet pages once a day)"
PAUSE = 2.0

# The page of each chain that lists its leaflets.
PAGES = {
    "konzum": "https://www.konzum.hr/katalozi",
    "kaufland": "https://www.kaufland.hr/aktualni-katalozi.html",
    "spar": "https://www.spar.hr/letci-i-katalozi",
    "lidl": "https://www.lidl.hr/c/online-katalog/s10027538",
    "tommy": "https://www.tommy.hr/katalozi",
    "ktc": "https://www.ktc.hr/aktualni-katalozi/13",
    "boso": "https://www.boso.hr/",
    "ribola": "https://ribola.hr/",
    "eurospin": "https://www.eurospin.com/hr-hr/",
    "pivac": "https://pivac.hr/",
    "zabac": "https://zabacfoodoutlet.hr/",
    "stanic": "https://stanic.hr/",
    "roto": "https://www.rotodinamic.hr/",
    "dukat": "https://dukat.hr/",
    "metro": "https://www.metro-cc.hr/",
    "gavranovic": "https://gavranovic.hr/",
    "ntl": "https://ntl.hr/aktualna-ponuda/",
    "trgovina-krk": "https://trgovina-krk.hr/",
    "plodine": "https://www.plodine.hr/aktualni-katalozi",
    "studenac": "https://www.studenac.hr/katalozi",
    "branka": "https://www.branka.hr/",
    "bure": "https://www.bure.hr/",
    "jadranka_trgovina": "https://jadranka-trgovina.com/ponude/katalog/",
    "lorenco": "https://lorenco.hr/",
    "stridon": "https://stridon.hr/",
    "vrutak": "https://www.vrutak.hr/",
}
_robots = {}


class Refused(Exception):
    """The site asks automatic readers to stay away, or turned us away."""


def allowed(url):
    """What the site's robots.txt says about this address."""
    base = "/".join(url.split("/")[:3])
    if base not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            req = urllib.request.Request(base + "/robots.txt", headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=30) as r:
                rp.parse(r.read(500_000).decode("utf-8", "replace").splitlines())
        except urllib.error.HTTPError as e:
            rp.parse(["User-agent: *", "Disallow: /"] if e.code in (401, 403) else [])
        except OSError:
            rp.parse([])
        _robots[base] = rp
    return _robots[base].can_fetch(USER_AGENT, url)


def get(url, limit=5_000_000):
    """(address after redirects, headers, body). One request at a time, with a pause."""
    if not allowed(url):
        raise Refused("robots.txt")
    time.sleep(PAUSE)
    url = urllib.parse.quote(url, safe="%/:=&?~#+!$,;'@()*[]")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "hr"})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.geturl(), r.headers, r.read(limit)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 429, 503):
            raise Refused(f"HTTP {e.code}") from None
        raise


WORDS = re.compile(r"katalo|letak|letc|letci|leaflet|flyer|flip|issuu|publitas|akcij|ponud|\.pdf|yumpu|calameo|anyflip|ipaper", re.I)


def look(chains):
    for chain in chains:
        seen, todo = set(), [PAGES[chain]]
        print(f"\n=== {chain}")
        while todo and len(seen) < 5:
            url = todo.pop(0)
            if url in seen:
                continue
            seen.add(url)
            try:
                final, head, body = get(url)
            except (Refused, OSError, ValueError) as e:
                print(f"  {url}: {type(e).__name__} {e}")
                continue
            text = body.decode("utf-8", "replace")
            kind = head.get("Content-Type", "")
            print(f"  {final} | {kind} | {len(body):,} | frame: {head.get('X-Frame-Options')} | "
                  f"csp: {(re.search(r'frame-ancestors[^;]*', head.get('Content-Security-Policy') or '') or [None])[0]} | cors: {head.get('Access-Control-Allow-Origin')}")
            if "html" not in kind:
                continue
            links = []
            for m in re.finditer(r'(?:href|src|data-[a-z-]+|content)\s*=\s*["\']([^"\'<> ]+)["\']|(https?:\\?/\\?/[^"\'<>\s\\]+(?:\\/[^"\'<>\s\\]+)+)', text):
                link = urllib.parse.urljoin(final, (m[1] or m[2]).replace("\\/", "/").replace("&amp;", "&"))
                if WORDS.search(link) and link not in links and not re.search(r"\.(css|js|woff2?|svg)(\?|$)", link):
                    links.append(link)
            for link in links[:30]:
                print("     ", link[:230])
            for m in list(re.finditer(r"\b\d{1,2}\.\s?\d{1,2}\.(?:\s?20\d\d\.?)?\s*(?:-|–|do)\s*\d{1,2}\.\s?\d{1,2}\.(?:\s?20\d\d)?", text))[:8]:
                print("      dates:", m[0])
            for link in links:
                page = re.search(r"katalog|letak|letci|flyer|viewer|pregled", link, re.I) and not re.search(r"\.(jpe?g|png|webp|gif|pdf)", link, re.I)
                if page and link not in seen and len(todo) < 4 and urllib.parse.urlparse(link).netloc.split(".")[-2:]:
                    todo.append(link)


def peek(urls):
    """The parts of a page that say where its leaflet is: frames, files, scripts with addresses."""
    for url in urls:
        url, _, wanted = url.partition("@@")
        print(f"\n=== {url}")
        try:
            final, head, body = get(url)
        except (Refused, OSError, ValueError) as e:
            print(f"  {type(e).__name__} {e}")
            continue
        text = body.decode("utf-8", "replace").replace("\\/", "/")
        print("  ", final, "|", head.get("Content-Type"), "|", f"{len(body):,}", "| frame:", head.get("X-Frame-Options"),
              "| csp:", re.findall(r"frame-ancestors[^;]*", head.get("Content-Security-Policy") or "")[:1],
              "| cors:", head.get("Access-Control-Allow-Origin"), "| ranges:", head.get("Accept-Ranges"), "| size:", head.get("Content-Length"))
        if wanted:
            flat = re.sub(r"\s+", " ", text)
            for m in list(re.finditer(wanted, flat, re.I))[:3]:
                print("  >>>", flat[max(0, m.start() - 500):m.end() + 500])
            continue
        if "html" not in (head.get("Content-Type") or "") and "json" not in (head.get("Content-Type") or ""):
            continue
        shown = set()
        for m in re.finditer(r"<iframe[^>]*>|<embed[^>]*>|<object[^>]*>|https?://[^\"'<>\s\\)]*\.pdf[^\"'<>\s\\)]*|[\"'(][^\"'<>\s(]*\.pdf|leaflets\.kaufland[^\"'<>\s]*|"
                             r"https?://[^\"'<>\s\\)]*(?:ipaper|issuu|fliphtml5|publitas|yumpu|flyer|flippingbook|heyzine|anyflip|dflip|calameo)[^\"'<>\s\\)]*|"
                             r"[\"'(][^\"'<>\s(]*(?:katalog|letak|akcij|flyer)[^\"'<>\s]*\.(?:jpe?g|png|webp)", text, re.I):
            if m[0] not in shown and len(shown) < 30:
                shown.add(m[0])
                before = re.sub(r"<[^>]*>|\s+", " ", text[max(0, m.start() - 260):m.start()])[-110:]
                print("     ", m[0][:330], " <<", before)
        for m in list(re.finditer(r"<a [^>]*href=[\"']([^\"']+)[^>]*>(.*?)</a>", text, re.S)):
            said = re.sub(r"<[^>]*>|\s+", " ", m[2]).strip()
            if WORDS.search(m[1] + said) and len(shown) < 60 and m[1] not in shown:
                shown.add(m[1])
                print("      link:", m[1][:220], "|", said[:90])
        for m in list(re.finditer(r"(?:src|data-src|href)=[\"']([^\"']+\.(?:jpe?g|png|webp))", text, re.I))[:200]:
            if re.search(r"20\d\d|let|kat|akc", m[1], re.I) and len(shown) < 80 and m[1] not in shown:
                shown.add(m[1])
                print("      image:", m[1][:220])
        if len(text) < 4000:
            print("      all:", re.sub(r"\s+", " ", text)[:3500])
        for m in list(re.finditer(r"[^<>]{0,60}\b\d{1,2}\.\s?\d{1,2}\.?(?:\s?20\d\d\.?)?\s*(?:-|–|do)\s*\d{1,2}\.\s?\d{1,2}\.[^<>]{0,40}", text))[:8]:
            print("      dates:", m[0].strip()[:160])


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("look")
    c.add_argument("chains", nargs="*")
    k = sub.add_parser("peek")
    k.add_argument("urls", nargs="+")
    a = p.parse_args()
    if a.cmd == "peek":
        return peek(a.urls)
    unknown = [c for c in a.chains if c not in PAGES]
    if unknown:
        sys.exit(f"no page known for {', '.join(unknown)}")
    look(a.chains or list(PAGES))


if __name__ == "__main__":
    main()
