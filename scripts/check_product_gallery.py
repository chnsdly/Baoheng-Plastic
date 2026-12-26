"""Check product photos in a fresh Hugo build, including a --minify build.

Usage: python scripts/check_product_gallery.py public
Requires only the standard library. Never loads a remote URL.
"""
import argparse
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from functools import lru_cache
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

# Original JPEG and its WebP rendition. A renamed copy should also fail this test.
FACTORY_COLLAGE = {
    "d87315e4e68aa9acca0d4f2c5c9da833f6f9c61c473f23db3efddd2127e17704",
    "7fac761843ccaf9809a9360151989ff4f8a67a498272cdc3ef2dede0ae270f62",
}
rules = json.loads((Path(__file__).resolve().parents[1] / "data/gallery.json").read_bytes())
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("site", type=Path)
root = parser.parse_args().site.resolve()


def local_path(url):
    return unquote(urlsplit(url).path).lstrip("/")


@lru_cache(maxsize=None)
def verify(path):
    asset = (root / path).resolve()
    if not asset.is_relative_to(root) or not asset.is_file():
        raise ValueError(f"Missing local image {path}")
    key = re.sub(r"(?:_hu_[a-z0-9]+)?\.[^.]+$", "", path.lower().removeprefix("images/products/"))
    if key in rules["excluded"] and key != "pallet/spill/showcase-1":
        raise ValueError(f"Excluded image {path}")
    digest = hashlib.sha256(asset.read_bytes()).hexdigest()
    if digest in FACTORY_COLLAGE:
        raise ValueError(f"Factory collage {path}")
    return digest


class Gallery(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.thumbs = []
        self.options = []
        self.zoom = []
        self.counter = []
        self.in_counter = False
        self.cover = None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = attrs.get("class", "").split()
        if "photono33" in classes:
            self.in_counter = True
        if tag != "a":
            return
        target = local_path(attrs.get("href", ""))
        if "galmain" in classes:
            self.cover = target
        if "data-zoom" in attrs:
            self.zoom.append(target)
        if "data-pic" in attrs:
            if int(attrs["data-pic"]) != len(self.thumbs):
                raise ValueError(f"Incorrect gallery order {target}")
            if "data-shared" in attrs and not attrs.get("data-pic-name"):
                raise ValueError(f"Missing descriptive label {target}")
            self.thumbs.append(target)
        if "data-option" in attrs:
            self.options.append(target)

    def handle_data(self, text):
        if self.in_counter:
            self.counter.append(text)

    def handle_endtag(self, tag):
        if tag == "span":
            self.in_counter = False


def check(path, text, sitemap):
    page = Gallery(text)
    if not page.cover or page.thumbs and page.options:
        raise ValueError(f"Missing cover or mixed gallery types on {path}")
    photos = page.thumbs or page.options or [page.cover]
    if path.endswith("/rackable-plastic-pallets/3-runner_1210/"):
        if [Path(src).stem for src in photos] != ["1210-hero", "1210-showcase", "showcase-1"]:
            raise ValueError(f"Expected product, dimensions and steel layout only on {path}")
        if any(Path(src).stem == "showcase-2" for src in sitemap.get(path, set())):
            raise ValueError(f"Removed stack photo in sitemap for {path}")
    if path.endswith("/rackable-plastic-pallets/3-runner_1208/"):
        if "showcase-2" not in {Path(src).stem for src in photos}:
            raise ValueError(f"Shared stack photo removed on {path}")
    if photos[0] != page.cover or page.cover not in page.zoom or set(page.zoom) - set(photos):
        raise ValueError(f"Cover or enlarged photo not in gallery on {path}")
    if len({verify(photo) for photo in photos}) != len(photos):
        raise ValueError(f"Identical pictures on {path}")
    if page.thumbs and "".join(page.counter).strip() != f"1 / {len(photos)}":
        raise ValueError(f"Incorrect gallery count on {path}")
    if not page.thumbs and page.counter:
        raise ValueError(f"Unneeded counter on {path}")
    if path in sitemap and set(photos[:10]) - sitemap[path]:
        raise ValueError(f"Missing gallery photo in image sitemap for {path}")
    return tuple(photos)


sitemap = {}
for xml in root.glob("*/sitemap.xml"):
    for page in ET.parse(xml).getroot().findall("{*}url"):
        path = local_path(page.findtext("{*}loc"))
        if not re.match(r"^(?:\w+/)?products/", path):
            continue
        images = {local_path(node.text) for node in page.findall("{*}image/{*}loc")}
        for image in images:
            verify(image)
        sitemap[path] = images

counts = Counter()
reference = {}
for lang in ("en", "zh", "fr", "es", "ru", "ko"):
    products = (root if lang == "en" else root / lang) / "products"
    for file in products.rglob("index.html"):
        text = file.read_text("utf-8")
        if "data-model=" not in text:
            continue
        path = file.parent.relative_to(root).as_posix() + "/"
        key = file.parent.relative_to(products).as_posix()
        photos = check(path, text, sitemap)
        if reference.setdefault(key, photos) != photos:
            raise ValueError(f"Product photos differ between languages on {path}")
        counts[lang] += 1
    if not counts[lang] or counts[lang] != counts["en"]:
        raise ValueError(f"Unexpected number of {lang} products {counts[lang]}")
if not sitemap:
    raise ValueError("No product sitemap found.")
print(f"Gallery checks passed for {sum(counts.values())} pages, {len(reference)} products, "
      f"{verify.cache_info().currsize} distinct image paths.")
