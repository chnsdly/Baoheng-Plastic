"""Offline regression checks for localized articles and in-page selection links.
Run with Python 3.10+ after Hugo: python scripts/check_localized_content.py public
"""
from collections import Counter, defaultdict
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote
import re
import sys


class Body(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.in_code = 0
        self.parts = []
        self.ids = set()
        self.hrefs = []

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "div" and (self.depth or "resource-single__body" in d.get("class", "").split()):
            self.depth += 1
        if tag in ("pre", "code"):
            self.in_code += 1
        if "id" in d:
            self.ids.add(d["id"])
        if tag == "a":
            href = d.get("href", "")
            if href.startswith("#") and len(href) > 1:
                self.hrefs.append(unquote(href[1:]))

    def handle_endtag(self, tag):
        if tag == "div" and self.depth:
            self.depth -= 1
        if tag in ("pre", "code") and self.in_code:
            self.in_code -= 1

    def handle_data(self, value):
        if self.depth and not self.in_code:
            self.parts.append(value)


def main(root):
    issues = []
    counts = Counter()
    for loc in ("en", "es", "fr", "ru", "ko", "zh"):
        folder = root if loc == "en" else root / loc
        selection = folder / "selection-support/index.html"
        parser = Body()
        parser.feed(selection.read_text(encoding="utf-8"))
        if "selection-support-form" not in parser.hrefs or "selection-support-form" not in parser.ids:
            issues.append((loc, "selection link or target missing"))
        for frag in parser.hrefs:
            if frag not in parser.ids:
                issues.append((loc, "missing selection page anchor: " + frag))
        # A repeated two-paragraph introduction can be legitimate. Only report
        # near-identical long articles in the same language, without their chrome.
        postings = defaultdict(list)
        sizes = {}
        for file in (folder / "resources").glob("*/*/index.html"):
            if file.parent.parent.name in ("page", "tags"):
                continue
            parser = Body()
            source = file.read_text(encoding="utf-8")
            parser.feed(source)
            body = " ".join(parser.parts).strip()
            if not body:
                if "resource-single__body" in source:
                    issues.append((file.name, "empty article"))
                continue
            counts[loc] += 1
            name = file.parent.name
            if "**" in body:
                i = body.index("**")
                issues.append((name, f"{loc}: literal markup {body[max(0, i-18):i+38]}"))
            if "쿠키" in body and ("브라우저" in body or "웹 사이트" in body):
                issues.append((name, f"{loc}: possible unrelated cookie notice"))
            for bad in ("iso.org/standard/72358.html", "iso.org/standard/36596.html"):
                if bad in source:
                    issues.append((name, f"{loc}: verify pallet reference {bad}"))
            words = re.findall(r"\w+", body.casefold())
            if len(words) < 120:
                continue
            shingles = set(zip(*(words[i:] for i in range(5))))
            overlap = Counter()
            for seq in shingles:
                for other in postings[seq]:
                    overlap[other] += 1
                postings[seq].append(name)
            sizes[name] = len(shingles)
            for other, n in overlap.items():
                score = n / (len(shingles) + sizes[other] - n)
                if score >= 0.80:
                    issues.append((name, f"{loc}: {score:.1%} overlap with {other}"))
        if not counts[loc]:
            issues.append((loc, "no article bodies found"))
    print(dict(counts), sum(counts.values()), "articles checked")
    for item in issues:
        print(*item)
    print(len(issues), "issues")
    return int(bool(issues))


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1] if len(sys.argv) > 1 else "public")))
