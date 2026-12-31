"""The chains' current leaflets, from the chains' own pages.

  python leaflets.py run                  read all chains, write the current leaflets to the database
  python leaflets.py show [chain ...]     read and print them (no database)
  python leaflets.py look [chain ...]     what the official pages hold (for writing the readers)
  python leaflets.py peek URL[@@words]    the parts of a page that name a leaflet

Only addresses are kept, never the leaflets themselves: the app shows each one from the chain's own
site, whole and unchanged. A site whose robots.txt or answer turns automatic readers away is left
alone (the app then links to its page). A viewer opens inside the app only when its site allows it.
"""
import argparse
import datetime as dt
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
import zoneinfo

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


# ---------------------------------------------------------------- dates and titles

MONTHS = ["siječ", "velja", "ožuj", "trav", "svib", "lip", "srp", "kolov", "ruj", "listopad", "studen", "prosin"]
_month_word = re.compile(r"\b(" + "|".join(MONTHS) + r")[a-zčćšđž]*\b\.?", re.I)
_span = re.compile(r"(\d{1,2})\.\s*(?:(\d{1,2})\.)?\s*(20\d\d)?\.?\s*(?:-|–|do)\s*(?:[a-zčćšđž]+\s+)?(\d{1,2})\.\s*(\d{1,2})\.?\s*(20\d\d)?", re.I)


def make_date(y, m, d):
    try:
        return dt.date(y, m, d)
    except ValueError:
        return None


def dates(text, today):
    """(first day, last day) of the first span like "28.12. - 4. 1." or "od 28. do utorka 5. siječnja 2027."."""
    text = _month_word.sub(lambda m: f"{next(i for i, w in enumerate(MONTHS, 1) if m[1].lower() == w)}.", text)
    for m in _span.finditer(text):
        d1, m1, y1, d2, m2, y2 = (int(x) if x else None for x in m.groups())
        ends = [make_date(y2, m2, d2)] if y2 else [make_date(today.year + k, m2, d2) for k in (-1, 0, 1)]
        ends = [e for e in ends if e]
        if not ends:
            continue
        end = min(ends, key=lambda e: abs((e - today).days))
        if m1 is None:                              # "od 28. do 5. 1."
            before = end.replace(day=1) - dt.timedelta(days=1)
            start = make_date(end.year, end.month, d1) if d1 <= end.day else make_date(before.year, before.month, d1)
        else:
            start = make_date(y1 or end.year, m1, d1)
            if start and start > end and not y1:
                start = make_date(end.year - 1, m1, d1)
        if start and start <= end and (end - start).days <= 366:
            return start, end
    return None


def month_of(text):
    """The last day of the month a leaflet names ("prosinac 2026", "katalog2026_12"), or None."""
    m = re.search(r"(20\d\d)[_-](\d\d)(?!\d)", text)
    y, mo = (int(m[1]), int(m[2])) if m else (None, None)
    if not m:
        w = _month_word.search(text.replace("-", " ").replace("_", " "))
        yy = re.search(r"20\d\d", text[text.lower().find(w[1].lower()):]) if w else None
        if yy:
            y, mo = int(yy[0]), next(i for i, x in enumerate(MONTHS, 1) if x == w[1].lower())
    if not y or not 1 <= mo <= 12:
        return None
    return dt.date(y + mo // 12, mo % 12 + 1, 1) - dt.timedelta(days=1)


MONTH_NAMES = "siječanj veljača ožujak travanj svibanj lipanj srpanj kolovoz rujan listopad studeni prosinac".split()


def plain(text):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]*>", " ", text))).strip()


def title(text, otherwise="Katalog"):
    """The chain's title without dates and paper sizes: "KATALOG 52 - A4x32 - 27.12.-31.12.2026" -> "Katalog 52"."""
    t = _month_word.sub(lambda m: f"{next(i for i, w in enumerate(MONTHS, 1) if m[1].lower() == w)}.", plain(text))
    t = _span.sub(" ", t)
    t = re.sub(r"(?:,|\s+od)?\s+\d{1,2}\.\s?\d{1,2}\.?$", " ", t.strip())
    t = re.sub(r"\bA\d\s*x\s*\d+\b", " ", t)
    t = re.sub(r"\s+", " ", t)
    t = re.sub(r"(?:\s*[-–.,]\s*|\s+(?:od|vrijedi|traje))+$", "", t.strip(), flags=re.I).strip(" -–")
    t = re.sub(r"\s+-\s+-\s+", " - ", t)
    if t.isupper():
        t = t.capitalize()
    return t[:90] or otherwise


# ---------------------------------------------------------------- one reader for each chain
# Each gives rows: title, days (first, last) or month (last day), url (where a person can open it) and,
# when there are any, frame (a viewer to show in the app), pictures (all pages), cover.

def page(url):
    final, _, body = get(url)
    return final, re.sub(r"\s+", " ", body.decode("utf-8", "replace"))


def first(pattern, text, otherwise=None):
    m = re.search(pattern, text, re.I)
    return html.unescape(m[1]) if m else otherwise


def absolute(base, link):
    return urllib.parse.urljoin(base, html.unescape(link).strip()) if link else None


def konzum(today):
    base, t = page(PAGES["konzum"])
    for part in t.split("ipaper-iframe-preview")[1:]:
        head, link = first(r"<h[1-3][^>]*>(.*?)</h[1-3]>", part, ""), first(r'href="(/katalozi/[^"?]+)"', part)
        viewer = re.findall(r'(https://katalozi\.konzum\.hr/[^"]+?)/+-/embedded', t[:t.find(part)] if part in t else "")
        yield dict(title=title(head.replace("<br>", " ")), days=dates(plain(head), today), url=absolute(base, link),
                   frame=viewer[-1] + "/" if viewer else None)


def kaufland(today):
    base, t = page(PAGES["kaufland"])
    for part in t.split('data-offer-start-date="')[1:]:
        kind = first(r"HR_hr_([A-Za-z0-9]+)_", part)
        link = first(r'href="(https://leaflets\.kaufland\.com/[^"]+)"', part)
        yield dict(title="Tjedni letak za Zagreb" if kind == "KDZ" else "Dodatna ponuda za Zagreb",
                   days=dates(first(r'data-aa-detail="([^"]+)"', part, ""), today), url=link, frame=link,
                   cover=first(r'data-src="(https://imgproxy[^"]+)"', part))


def lidl(today):
    base, t = page(PAGES["lidl"])
    for m in re.finditer(r'<a [^>]*href="([^"]+)"[^>]*data-track-type="flyer"[^>]*>(.*?)</a>|<a (?=[^>]*data-track-type="flyer")[^>]*href="([^"]+)"[^>]*>(.*?)</a>', t):
        body = m[2] or m[4] or ""
        name = plain(first(r'flyer__name"?[^>]*>(.*?)</div>', body, ""))
        yield dict(title=title(plain(first(r'flyer__title"?[^>]*>(.*?)</span>', body, name))), days=dates(name, today),
                   url=absolute(base, m[1] or m[3]), cover=first(r'src="(https://imgproxy[^"]+)"', body))


def tommy(today):
    base, t = page(PAGES["tommy"])
    for m in re.finditer(r'<a href="(/katalozi/[^"]+)"><h2[^>]*>(.*?)</h2></a><p[^>]*>(.*?)</p>', t):
        link, days = absolute(base, m[1]), dates(plain(m[3]), today)
        viewer = None
        if days and days[1] >= today:
            viewer = first(r"(https://viewer\.ipaper\.io/[^\"'\\\\\s<>]+)", page(link)[1])
        yield dict(title=title(m[2]), days=days, url=link, frame=viewer)


def ktc(today):
    base, t = page(PAGES["ktc"])
    for part in t.split("cs-lista-spacing")[1:]:
        m = re.search(r"class='cs-title'><a href='([^']+)'>(.*?)</a>", part)
        if not m:
            continue
        link, days = absolute(base, m[1]), dates(plain(m[2]), today)
        viewer = None
        if days and days[1] >= today:
            viewer = first(r'src="(https://online\.fliphtml5\.com/[^"]+)"', page(link)[1])
        yield dict(title=title(first(r"alt='([^']+)'", part, "")), days=days, url=link, frame=viewer,
                   cover=absolute(base, first(r"<img src='([^']+)'", part)))


def boso(today):
    base, t = page("https://www.boso.hr/ponuda/")
    pictures = [absolute(base, x) for x in re.findall(r'<a href="([^"]+\.(?:jpe?g|png))" data-rel="lightbox"', t)]
    yield dict(title="Katalog", days=dates(plain(first(r"Ponuda za:(.*?</h2>)", t, "")), today), url=base, pictures=pictures)


def ribola(today):
    base, t = page("https://ribola.hr/katalog/")
    cover = first(r'thumb="([^"]+)"', t)
    m = re.search(r"_(\d\d)(\d\d)(20\d\d)-(\d\d)(\d\d)(20\d\d)", cover or "") or re.search(r"_(\d\d)(\d\d)()-(\d\d)(\d\d)(20\d\d)", t)
    days = dates(f"{m[1]}.{m[2]}.{m[3]} - {m[4]}.{m[5]}.{m[6]}", today) if m else None
    yield dict(title="Katalog", days=days, url=base, frame=base, cover=cover)


def eurospin(today):
    base, t = page(PAGES["eurospin"])
    for m in re.finditer(r'href="(https://flyer\.eurospin\.com/[^"]+)"', t):
        yield dict(title="Tjedni letak", days=dates(plain(t[max(0, m.start() - 1500):m.start()])[-250:], today), url=html.unescape(m[1]), frame=html.unescape(m[1]))


def pivac(today):
    base, t = page("https://pivac.hr/index.php/hr/akcijski-katalozi")
    for part in t.split('class="slika-kataloga"')[1:]:
        m, days = re.search(r"https://issuu\.com/([^/\"]+)/docs/([^\"?]+)", part), re.findall(r'datetime="(\d{4}-\d\d-\d\d)', part)[:2]
        if m and len(days) == 2:
            yield dict(title="Akcijski katalog", days=tuple(map(dt.date.fromisoformat, days)), url=m[0], cover=absolute(base, first(r'src="([^"]+)"', part)),
                       frame=f"https://e.issuu.com/embed.html?d={m[2]}&u={m[1]}")


def ntl(today):
    base, t = page(PAGES["ntl"])
    for m in re.finditer(r'<a href="(https://ntl\.hr/aktualna-ponuda/[^"]+)" aria-label="Prelistaj katalog"(.*?)</a>', t):
        said, cover = plain(first(r"<span[^>]*>(.*?)</span>", m[2], "")), first(r'<img [^>]*src="([^"]+)"', m[2])
        days = dates(said, today)
        fresh = re.search(r"/uploads/(20\d\d)/(\d\d)/", cover or "")
        if days and days[1] < today and fresh and (today - dt.date(int(fresh[1]), int(fresh[2]), 1)).days < 62:
            days = dates(re.sub(r"20\d\d", "", said), today)    # "30.12. - 05.01.2026." on a leaflet added this month
        yield dict(title=title(first(r"<h3[^>]*>(.*?)</h3>", m[2], "")), days=days, url=m[1], frame=m[1], cover=cover)


def krk(today):
    base, t = page("https://trgovina-krk.hr/katalozi/")
    for link in dict.fromkeys(re.findall(r'href="([^"]+/Trgovina-KRK-katalog-[^"]+\.pdf)"', t, re.I)):
        m = re.search(r"-(\d\d)(\d\d)-(\d\d)(\d\d)(20\d\d)", link)
        if m:
            yield dict(title="Katalog", days=dates(f"{m[1]}.{m[2]}. - {m[3]}.{m[4]}.{m[5]}", today), url=link, frame=base)


def plodine(today):
    base, t = page(PAGES["plodine"])
    for part in t.split('class="catalog__item"')[1:]:
        name, link = first(r'card__title">(.*?)</h3>', part, ""), absolute(base, first(r'href="([^"]*pregled-kataloga[^"]*)"', part))
        yield dict(title=title(name), days=dates(plain(name), today), url=link, frame=link, cover=absolute(base, first(r'<img src="([^"]+)"', part)))


def studenac(today):
    base, t = page(PAGES["studenac"])
    for part in t.split('class="cataloguelisting__item"')[1:]:
        link, days = absolute(base, first(r'href="([^"]*pregled-kataloga[^"]*)"', part)), dates(plain(first(r'card__excerpt">(.*?)</div>', part, "")), today)
        viewer = first(r'src="(https://viewer\.ipaper\.io/[^"]+)"', page(link)[1]) if link and days and days[1] >= today else None
        yield dict(title=title(first(r'card__title">(.*?)</h3>', part, "")), days=days, url=link, frame=viewer, cover=absolute(base, first(r'<img src="([^"]+)"', part)))


def monthly(base, link, cover=None):
    last = month_of(link)
    if last:
        yield dict(title=f"Katalog za {MONTH_NAMES[last.month - 1].replace('veljača', 'veljaču')} {last.year}.", month=last, url=absolute(base, link), cover=absolute(base, cover))


def branka(today):
    base, t = page(PAGES["branka"])
    m = re.search(r'AKTUALNI LETAK.*?<a href="([^"]+\.pdf)"[^>]*><img [^>]*src="([^"]+)"', t)
    return monthly(base, m[1], m[2]) if m else ()


def bure(today):
    base, t = page("https://www.bure.hr/katalog")
    link = first(r'href="([^"]*/katalog/[^"]*20\d\d[^"]*)"', t)
    return monthly(base, link) if link else ()


def vrutak(today):
    base, t = page(PAGES["vrutak"])
    link = first(r'href="([^"]*/docs/katalog20\d\d_\d\d/index\.html)"', t)
    return monthly(base, link, link.replace("index.html", "files/shot.png")) if link else ()


def jadranka(today):
    base, t = page(PAGES["jadranka_trgovina"])
    found = [html.unescape(x) for x in re.findall(r'<img [^>]*src="([^"]+/JADRANKA_KATALOG_[^"]+)"', t, re.I)]
    m = re.search(r"_(\d\d)(\d\d)-(\d\d)(\d\d)(20\d\d)", found[0]) if found else None
    if m:
        yield dict(title="Katalog", days=dates(f"{m[1]}.{m[2]}. - {m[3]}.{m[4]}.{m[5]}", today), url=base, pictures=found)
    base, t = page("https://jadranka-trgovina.com/ponude/tjedna-ponuda/")
    week = [html.unescape(x) for x in re.findall(r'<img [^>]*src="([^"]+/Tjedna-ponuda-[^"]+)"', t, re.I)]
    if week:
        yield dict(title="Tjedna ponuda", days=dates(week[0].split("/")[-1].replace("-", " - "), today) or dates(plain(t), today), url=base, pictures=week)


def stridon(today):
    base, t = page("https://stridon.hr/hr/")
    for m in re.finditer(r'<p>([^<]*vrijedi od[^<]*)</p> <a href="([^"]+)"', t):
        link, days = absolute("https://stridon.hr/", m[2]), dates(m[1], today)
        # Without the slider at the top, which holds advertisements for the chain itself on every page.
        inner = re.sub(r'<ul class="bxslider">.*?</ul>', "", page(link)[1], flags=re.S) if days and days[1] >= today else ""
        found = re.findall(r"thumb\.php\?src=(https://stridon\.hr/upload_data/site_photos/[^&\"]+)", inner)
        yield dict(title=title(m[1]), days=days, url=link, pictures=list(dict.fromkeys(found)))


READERS = {
    "konzum": konzum, "kaufland": kaufland, "lidl": lidl, "tommy": tommy, "ktc": ktc, "boso": boso, "ribola": ribola,
    "eurospin": eurospin, "pivac": pivac, "ntl": ntl, "trgovina-krk": krk, "plodine": plodine, "studenac": studenac,
    "branka": branka, "bure": bure, "vrutak": vrutak, "jadranka_trgovina": jadranka, "stridon": stridon,
}
# No reader: spar, metro and gavranovic turn automatic readers away or do not answer;
# lorenco, zabac, dukat, roto and stanic have no current leaflet on their sites.
AHEAD = 14          # days before a leaflet starts when it may already be shown


def may_frame(url):
    """(may another app show this address in a frame, picture of its first page if it names one)"""
    _, head, body = get(url, 400_000)
    csp = " ".join(re.findall(r"frame-ancestors([^;]*)", head.get("Content-Security-Policy") or "")).split()
    ok = not head.get("X-Frame-Options") and (not csp or "*" in csp)
    t = body.decode("utf-8", "replace")
    cover = first(r'<meta[^>]*property="og:image"[^>]*content="(https://[^"]+)"', t) or first(r'<meta[^>]*content="(https://[^"]+)"[^>]*property="og:image"', t)
    return ok, cover


def read(chain, today):
    """The chain's leaflets that have not ended: rows ready for the database."""
    rows = {}
    for x in READERS[chain](today):
        days, month = x.get("days"), x.get("month")
        begins, ends = days if days else (None, month)
        if not ends or ends < today or (begins and (begins - today).days > AHEAD):
            continue
        if not (x.get("url") or "").startswith("https://"):
            continue
        pictures = [p for p in dict.fromkeys(x.get("pictures") or []) if p.startswith("https://")]
        frame, cover = x.get("frame"), x.get("cover") or (pictures[0] if pictures else None)
        if frame and not pictures:
            try:
                ok, seen = may_frame(frame)
                frame, cover = frame if ok else None, cover or seen
            except (Refused, OSError, ValueError) as e:
                print(f"  {chain}: {frame} {type(e).__name__} {e}")
                frame = None
        rows[x["url"]] = (x["title"], begins, ends, x["url"], None if pictures else frame, pictures or None,
                          cover if cover and cover.startswith("https://") and len(cover) < 1000 else None)
    return list(rows.values())


# ---------------------------------------------------------------- special offers that start in the next days

def kaufland_offers(text, today):
    """Offers of the next days from Kaufland's offers page, which carries them as JSON:
    (code, barcode or None, name, size, price, first day, last day)."""
    start = text.index('{"component":"OfferTemplate"')
    data, _ = json.JSONDecoder().raw_decode(text, start)
    out = {}
    for cycle in data["props"]["offerData"]["cycles"]:
        for category in cycle["categories"]:
            for o in category["offers"]:
                begins, ends = (dt.date.fromisoformat(o.get(k) or category[k]) for k in ("dateFrom", "dateTo"))
                price = o.get("price")
                if not today < begins <= today + dt.timedelta(days=AHEAD) or not price or not o.get("klNr") or o["title"].startswith("Razni"):
                    continue        # without a price: only with the chain's card; "Razni artikli": no one product
                second = re.sub(r"\s*MPC\s[^\n]*", "", o.get("subtitle") or "")
                name = re.sub(r"\s+", " ", f"{o['title']} {second}").strip()
                ean = re.search(r"/(\d{13}|\d{8})(?:_|\b)", o.get("listImage") or "")
                out[o["klNr"], begins] = (o["klNr"], ean and ean[1], name, (o.get("unit") or "").strip() or None, round(float(price), 2), begins, ends)
    return list(out.values())


def coming(today):
    """{chain: offers that start in the next days}, for the chains that publish them as text."""
    try:
        offers = kaufland_offers(get("https://www.kaufland.hr/ponuda/pregled.html", 12_000_000)[2].decode("utf-8", "replace"), today)
    except (Refused, OSError, ValueError, KeyError, TypeError) as e:
        print(f"  coming offers of kaufland: {type(e).__name__} {e}")
        return {}
    print(f"kaufland: {len(offers)} offers start in the next days, for example")
    for o in offers[:3] + offers[len(offers) // 2:len(offers) // 2 + 5]:
        print("    " + " | ".join(str(x) for x in o))
    return {"kaufland": offers}


# A coming offer belongs to a product by the chain's own code (with or without leading zeros) or its
# barcode. now_price: the regular price in most of the chain's shops today.
MATCH_COMING = """
    UPDATE coming_offers o SET product_id = i.product_id, now_price = i.price
    FROM (SELECT DISTINCT ON (o.chain_code, o.code) o.chain_code, o.code, ci.product_id, g.price
          FROM coming_offers o
          JOIN chain_items ci ON ci.chain_code = o.chain_code
               AND (ltrim(ci.item_code, '0') = ltrim(o.code, '0') OR ltrim(ci.ean, '0') = ltrim(o.ean, '0'))
          LEFT JOIN LATERAL (SELECT gp.price FROM group_prices gp JOIN price_groups pg ON pg.id = gp.group_id
                             WHERE gp.item_id = ci.id ORDER BY pg.store_count DESC NULLS LAST LIMIT 1) g ON true
          WHERE o.chain_code = %s
          ORDER BY o.chain_code, o.code, (ltrim(ci.item_code, '0') = ltrim(o.code, '0')) DESC, ci.product_id) i
    WHERE i.chain_code = o.chain_code AND i.code = o.code"""


# Goods sold by weight: the price list has the price of a kilogram, the offer that of "100 g". And a
# price over three times the offer is surely that of another amount: then only the offer is shown.
SAME_AMOUNT = """
    UPDATE coming_offers o SET now_price = CASE WHEN x.price <= 3 * o.price THEN x.price END
    FROM (SELECT o.chain_code, o.code, o.valid_from,
                 round(o.now_price * CASE WHEN p.sold_by_weight AND s.m IS NOT NULL
                       THEN replace(s.m[1], ',', '.')::numeric / CASE s.m[2] WHEN 'g' THEN 1000 ELSE 1 END ELSE 1 END, 2) AS price
          FROM coming_offers o JOIN products p ON p.id = o.product_id
          CROSS JOIN LATERAL (SELECT regexp_match(lower(o.size), '^(\\d+(?:[.,]\\d+)?) ?(g|kg)$') AS m) s
          WHERE o.chain_code = %s AND o.now_price IS NOT NULL) x
    WHERE (o.chain_code, o.code, o.valid_from) = (x.chain_code, x.code, x.valid_from)"""


def write_coming(cur, found, today):
    cur.execute("DELETE FROM coming_offers WHERE valid_from <= %s", (today,))
    for chain, offers in found.items():
        cur.execute("DELETE FROM coming_offers WHERE chain_code = %s", (chain,))
        cur.executemany("""INSERT INTO coming_offers (chain_code, code, ean, name, size, price, valid_from, valid_to)
                           VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""", [(chain, *o) for o in offers])
        cur.execute(MATCH_COMING, (chain,))
        cur.execute(SAME_AMOUNT, (chain,))
        cur.execute("""SELECT count(*), count(product_id), count(*) FILTER (WHERE price < now_price) FROM coming_offers
                       WHERE chain_code = %s""", (chain,))
        print("%d coming offers of " % (len(offers)) + chain + ": %d stored, %d of a known product, %d cheaper than now" % cur.fetchone())


def read_all(chains, today):
    """{chain: (state, rows)}; state: ok / none / refused / error."""
    out = {}
    for chain in chains:
        if chain not in READERS:
            out[chain] = ("none" if chain in ("lorenco", "zabac", "dukat", "roto", "stanic") else "refused", [])
            continue
        try:
            rows = read(chain, today)
            out[chain] = ("ok" if rows else "none", rows)
        except Refused as e:
            out[chain] = ("refused", [])
            print(f"  {chain}: turned away ({e})")
        except (OSError, ValueError, AttributeError, TypeError, IndexError) as e:
            out[chain] = ("error", [])
            print(f"  {chain}: {type(e).__name__} {e}")
        state, rows = out[chain]
        print(f"{chain}: {state}, {len(rows)}")
        for t, a, b, url, frame, pictures, cover in rows:
            how = "in a frame" if frame else f"{len(pictures)} pictures" if pictures else "link only"
            print(f"    {t} | {a} - {b} | {how} | cover: {'yes' if cover else 'no'} | {url}")
    return out


def run(today):
    import os
    import psycopg
    found = read_all(list(PAGES), today)
    offers = coming(today)
    if not any(rows for _, rows in found.values()):
        sys.exit("no leaflet could be read from any chain")
    with psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=30) as conn, conn.cursor() as cur:
        cur.execute("SELECT code FROM chains")
        known = {c for (c,) in cur}
        cur.execute("DELETE FROM leaflets WHERE valid_to < %s", (today,))
        for chain, (state, rows) in found.items():
            if chain not in known:
                continue
            cur.execute("""INSERT INTO leaflet_pages (chain_code, page, state, checked) VALUES (%s, %s, %s, %s)
                           ON CONFLICT (chain_code) DO UPDATE SET page = EXCLUDED.page, state = EXCLUDED.state, checked = EXCLUDED.checked""",
                        (chain, PAGES[chain], state, today))
            if state not in ("ok", "none"):
                continue                            # yesterday's stay until they end
            cur.execute("DELETE FROM leaflets WHERE chain_code = %s AND url <> ALL(%s)", (chain, [r[3] for r in rows]))
            for r in rows:
                cur.execute("""INSERT INTO leaflets (chain_code, title, valid_from, valid_to, url, frame_url, pictures, cover)
                               VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                               ON CONFLICT (chain_code, url) DO UPDATE SET title = EXCLUDED.title, valid_from = EXCLUDED.valid_from,
                                 valid_to = EXCLUDED.valid_to, frame_url = EXCLUDED.frame_url, pictures = EXCLUDED.pictures, cover = EXCLUDED.cover""",
                            (chain, *r))
        write_coming(cur, offers, today)
        cur.execute("SELECT count(*), count(DISTINCT chain_code) FROM leaflets")
        n, chains = cur.fetchone()
        print(f"{n} leaflets of {chains} chains in the database")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("run")
    w = sub.add_parser("show")
    w.add_argument("chains", nargs="*")
    c = sub.add_parser("look")
    c.add_argument("chains", nargs="*")
    k = sub.add_parser("peek")
    k.add_argument("urls", nargs="+")
    a = p.parse_args()
    if a.cmd == "peek":
        return peek(a.urls)
    today = dt.datetime.now(zoneinfo.ZoneInfo("Europe/Zagreb")).date()
    if a.cmd == "run":
        return run(today)
    unknown = [c for c in a.chains if c not in PAGES]
    if unknown:
        sys.exit(f"no page known for {', '.join(unknown)}")
    if a.cmd == "show":
        read_all(a.chains or list(PAGES), today)
        coming(today)
    else:
        look(a.chains or list(PAGES))


if __name__ == "__main__":
    main()
