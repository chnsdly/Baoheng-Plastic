"""Check a fresh Hugo build. Run: python scripts/check_catalog.py public
Checks only local files, never contacts outside services or submits forms.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import html
from collections import defaultdict
from pathlib import Path
import os
import posixpath
import re
import sys
from urllib.parse import urljoin, urlsplit, unquote

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("site", type=Path, help="Directory containing the generated index.html")
args = parser.parse_args()
root = args.site.resolve()
if not (root / "index.html").is_file():
    parser.error("Pass the output folder of a successful Hugo build.")

tags = re.compile(r'<(?:a|img|script|source|link|section|tr|video|input)\b[^>]*>', re.I)
attrs = re.compile(r"""([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")
known_hosts = {"www.baohengplastic.com", "baohengplastic.com", "localhost", "127.0.0.1"}
files = set()
pages = []
for directory, _, names in os.walk(root):
    prefix = Path(directory).relative_to(root).as_posix()
    prefix = "/" if prefix == "." else "/" + prefix + "/"
    for name in names:
        key = prefix + name
        files.add(key)
        if key.endswith(".html"):
            pages.append(key)
print(f"Indexing {len(pages)} pages under {root}", flush=True)

issues = defaultdict(list)
warnings = defaultdict(list)
models = defaultdict(dict)
cards = defaultdict(dict)
options = defaultdict(dict)
titles = defaultdict(dict)
checked = set()
dimension = re.compile(r"[1-9]\d*(?:\.\d+)?(?: × [1-9]\d*(?:\.\d+)?){2} mm")
def flag(kind, value, page, level=issues):
    level[kind, value].append(page)

def check_url(url, page):
    if not url or url in checked or url.startswith(("#", "mailto:", "tel:", "data:", "javascript:")):
        return
    if not url.startswith("/"):
        url = urljoin(page, url)
    target = urlsplit(url)
    if target.netloc and target.hostname not in known_hosts:
        return
    path = posixpath.normpath(unquote(target.path))
    if path == "/api" or path.startswith("/api/"):
        return
    if path in checked:
        return
    if path in files or path.rstrip("/") + "/index.html" in files:
        checked.add(path)
    else:
        flag("Missing internal resource", path, page)

def check_size(value, ident, page):
    if not dimension.fullmatch(value):
        flag("Check dimensions", (ident, value), page)

def record(table, lang, key, value, page):
    if key in table[lang] and table[lang][key] != value:
        flag("Conflicting entries", key, page)
    table[lang][key] = value

def load_pages():
    # Keep memory bounded while Windows reads many small pages.
    pages.sort(key=lambda x: "/products/" not in x)
    with ThreadPoolExecutor(max_workers=6) as pool:
        for start in range(0,len(pages),48):
            chunk = pages[start:start+48]
            yield from zip(chunk, pool.map(lambda name: (root / name[1:]).read_text(encoding="utf-8-sig"), chunk))

for number, (page, src) in enumerate(load_pages()):
    if number and number % 500 == 0:
        print(f"Scanned {number} pages", flush=True)
    lang = page.split("/")[1] if page.split("/")[1] in ("zh","es","fr","ko","ru") else "en"
    detail = None
    product_ref = False
    gallery, variants = [], []
    for match in tags.finditer(src):
        tag = match[0]
        if tag[:6].lower() == "<input" and "product_ref" in tag:
            # Hugo may omit the attribute quotes in a minified build.
            fields = {k.lower(): v or w or x for k, v, w, x in attrs.findall(tag)}
            if fields.get("name") == "product_ref" and fields.get("type") == "hidden":
                product_ref = True
        if not any(x in tag for x in ("href=", "src=", "srcset=", "poster=", "data-product=", "data-key=")):
            continue
        a = {k: html.unescape(v or w or x) for k,v,w,x in attrs.findall(tag)}
        for key in ("src", "href", "poster"):
            if key in a:
                check_url(a[key], page)
        for candidate in a.get("srcset", "").split(","):
            if candidate.strip():
                check_url(candidate.split()[0], page)
        if "mainproduct" in a.get("class","").split():
            detail = a
        if "data-option" in a:
            code, size = a["data-option"], a.get("data-size","")
            check_size(size, code, page)
            record(options, lang, code, (size, a.get("href")), page)
            variants.append(code)
        if "data-pic" in a:
            gallery.append(a.get("href"))
        if "tile" in a.get("class","").split() and "data-key" in a:
            key = a["data-key"]
            loads = tuple(a.get("data-"+x,"") for x in ("static","dynamic","racking"))
            for load in loads:
                if load and not re.fullmatch(r"\d+(?:\.\d+)? t",load):
                    flag("Check rating format", (key,load), page)
            record(cards,lang,key,(a.get("data-name"),a.get("data-dims",""),loads),page)
    if not detail:
        continue
    key = detail.get("data-model","")
    name = detail.get("data-product","")
    size = detail.get("data-dims","")
    if not key or not name or key in models[lang]:
        flag("Missing or duplicate identity", key, page)
    if size:
        check_size(size, key, page)
    elif not variants and key != "egg-tray-pallet-system":
        flag("Dimensions not supplied", key, page, warnings)
    if len(set(gallery)) != len(gallery) or len(set(variants)) != len(variants):
        flag("Duplicate photo URL or model", key, page)
    if "spec-notes" not in src or not product_ref or "data-quote" not in src:
        flag("Missing selection or inquiry element",key,page)
    title = re.search(r"<title>(.*?)</title>", src, re.S)
    if not title or title[1] in titles[lang]:
        flag("Missing or duplicate page title",key,page)
    else:
        titles[lang][title[1]] = key
    models[lang][key] = (name,size,detail.get("data-code",""),tuple(variants),tuple(gallery))

for lang in ("en","zh","fr","es","ru","ko"):
    for table,field in [(models,"detail"),(cards,"card"),(options,"variant")]:
        if not table[lang]:
            flag("Missing catalog",field,lang)
        for key in table["en"].keys() ^ table[lang].keys():
            flag("Translation missing", (field,key),lang)
        for key in table["en"].keys() & table[lang].keys():
            offset = 0 if table is options else 1
            if table["en"][key][offset:] != table[lang][key][offset:]:
                flag("Inconsistent translated data", (field,key),lang)
    for key in models[lang].keys() | cards[lang].keys():
        if models[lang].get(key,())[:2] != cards[lang].get(key,())[:2]:
            flag("Card and detail differ", key, lang)
    print(f"{lang}: {len(models[lang])} pages, {len(cards[lang])} cards, {len(options[lang])} options")
print(f"{len(pages)} HTML files, {len(checked)} unique local destinations, {len(issues)} errors, {len(warnings)} warnings")
for level, results in [("ERROR",issues),("WARNING",warnings)]:
    for (kind,key), paths in sorted(results.items(),key=lambda pair:str(pair[0])):
        print(f"{level}: {kind}: {key} ({len(paths)} references, e.g. {paths[0]})")
sys.exit(1 if issues else 0)
