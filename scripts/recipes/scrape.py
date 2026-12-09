"""Fetch approved recipes and stage their factual data and locally encoded photos."""

import argparse
import hashlib
import io
import ipaddress
import json
import re
import socket
import sys
import time
from datetime import datetime, timezone
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urljoin, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

DEFAULT_MANIFEST = Path('data/sources/approved_recipes.json')
DEFAULT_BATCH = Path('.harness/cache/recipe-import')
USER_AGENT = 'WeekmenuRecipeImport/1.0'
RECIPE_ID = re.compile(r'[a-z0-9_]+')


def load_manifest(path):
    manifest = json.loads(path.read_text(encoding='utf-8'))
    if manifest.get('schema_version') != 1 or not isinstance(manifest.get('recipes'), list):
        raise ValueError('Expected an approved recipe manifest with schema_version 1')
    seen = set()
    for entry in manifest['recipes']:
        recipe_id = entry.get('id', '')
        if not RECIPE_ID.fullmatch(recipe_id) or recipe_id in seen:
            raise ValueError(f'Invalid or repeated recipe id: {recipe_id}')
        seen.add(recipe_id)
        if not all(isinstance(entry.get(k), str) and entry[k].strip() for k in (
            'url', 'source_key', 'author', 'access_evidence', 'reuse_evidence'
        )):
            raise ValueError(f'{recipe_id}: missing source details or review evidence')
        if entry.get('instruction_mode') not in ('inline', 'source_link_only'):
            raise ValueError(f'{recipe_id}: invalid instruction_mode')
        image = entry.get('image', {})
        hosts = image.get('allowed_hosts')
        if not isinstance(hosts, list) or not hosts or not all(isinstance(h, str) and h for h in hosts):
            raise ValueError(f'{recipe_id}: image host allowlist is required')
        if not all(isinstance(image.get(k), str) and image[k].strip() for k in ('licence', 'attribution', 'reuse_evidence')):
            raise ValueError(f'{recipe_id}: missing photo reuse evidence or credit')
        source_host = urlsplit(entry['url']).hostname
        check_url(entry['url'], {source_host})
    return manifest['recipes']


def check_url(url, hosts):
    parts = urlsplit(url)
    if (parts.scheme != 'https' or not parts.hostname or parts.hostname not in hosts
            or parts.username is not None or parts.password is not None or parts.port not in (443, None)
            or parts.fragment or '\\' in url or any(char.isspace() for char in url)):
        raise ValueError(f'URL outside approved HTTPS hosts: {url}')
    return parts.hostname


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Fetcher:
    def __init__(self):
        from protego import Protego

        self.parse_robots = Protego.parse
        self.opener = build_opener(ProxyHandler({}), NoRedirect())
        self.last_request = {}
        self.robots = {}

    def request(self, url, host, cap, delay=2):
        addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        ips = [ipaddress.ip_address(address[4][0]) for address in addresses]
        if not ips or any(not ip.is_global or ip.is_multicast for ip in ips):
            raise ValueError(f'Non-public address for {host}')

        for attempt in range(3):
            time.sleep(max(0, self.last_request.get(host, 0) + delay - time.monotonic()))
            self.last_request[host] = time.monotonic()
            try:
                with self.opener.open(Request(url, headers={'User-Agent': USER_AGENT}), timeout=20) as reply:
                    data = reply.read(cap + 1)
                    if len(data) > cap:
                        raise ValueError(f'Response exceeds {cap} bytes')
                    return reply.headers.get_content_type(), data
            except HTTPError as error:
                if 300 <= error.code < 400 and error.headers.get('Location'):
                    location = error.headers['Location']
                    error.close()
                    return 'redirect', location
                retry_after = error.headers.get('Retry-After')
                error.close()
                if attempt == 2 or error.code not in (429, 500, 502, 503, 504):
                    raise ValueError(f'HTTP {error.code} for {url}') from error
                if retry_after:
                    if not retry_after.isdecimal() or int(retry_after) > 20:
                        raise ValueError(f'Server requested a later retry for {url}') from error
                    time.sleep(int(retry_after))

    def robots_for(self, host):
        if host not in self.robots:
            url = f'https://{host}/robots.txt'
            try:
                mime, data = self.request(url, host, 512_000)
            except ValueError as error:
                if not str(error).startswith(('HTTP 404 ', 'HTTP 410 ')):
                    raise
                mime, data = 'text/plain', b''
            if mime != 'text/plain':
                raise ValueError(f'Could not verify robots.txt for {host}')
            self.robots[host] = self.parse_robots(data.decode('utf-8-sig'))
        return self.robots[host]

    def fetch(self, url, hosts, cap):
        for _ in range(4):
            host = check_url(url, hosts)
            parts = urlsplit(url)
            path = quote(parts.path, safe="/%:@!$&'()*+,;=")
            query = quote(parts.query, safe="%/?:@!$&'()*+,;=[]")
            url = urlunsplit((parts.scheme, parts.netloc, path, query, ''))
            robots = self.robots_for(host)
            if not robots.can_fetch(url, USER_AGENT):
                raise ValueError(f'robots.txt disallows {url}')
            rate = robots.request_rate(USER_AGENT)
            # A restricted visit window needs manual scheduling.
            if robots.visit_time(USER_AGENT) or (rate and (rate.start_time or rate.end_time)):
                raise ValueError(f'Scheduled crawl restrictions for {url}')
            delay = max(2, robots.crawl_delay(USER_AGENT) or 0, rate.seconds / rate.requests if rate else 0)
            if delay > 60:
                raise ValueError(f'Host requires crawl delay of {delay:g}s for {url}')
            mime, data = self.request(url, host, cap, delay)
            if mime != 'redirect':
                return url, mime, data
            url = urljoin(url, data)
        raise ValueError('Too many redirects')


class RecipeScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.payload = None
        self.recipes = []

    def handle_starttag(self, tag, attrs):
        if tag == 'script' and (dict(attrs).get('type') or '').lower() == 'application/ld+json':
            self.payload = []

    def handle_data(self, data):
        if self.payload is not None:
            self.payload.append(data)

    def handle_endtag(self, tag):
        if tag == 'script' and self.payload is not None:
            payload, self.payload = self.payload, None
            try:
                self.collect(json.loads(''.join(payload)))
            except json.JSONDecodeError:
                pass

    def collect(self, value):
        if isinstance(value, list):
            for item in value:
                self.collect(item)
        elif isinstance(value, dict):
            types = value.get('@type', [])
            if isinstance(types, str):
                types = [types]
            if isinstance(types, list) and any(t in types for t in ('Recipe', 'http://schema.org/Recipe', 'https://schema.org/Recipe')):
                if value not in self.recipes:
                    self.recipes.append(value)
            self.collect(value.get('@graph'))
            self.collect(value.get('mainEntity'))


def image_url(value):
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        return value.get('contentUrl') or value.get('url') or value.get('@id')
    if isinstance(value, list):
        return next((url for item in value if (url := image_url(item))), None)
    return None


def compact_recipe(recipe):
    result = {}
    for key, value in recipe.items():
        short_key = key.removeprefix('http://schema.org/').removeprefix('https://schema.org/')
        if isinstance(value, list) and value and all(isinstance(item, dict) and '@value' in item for item in value):
            values = [item['@value'] for item in value]
            value = values[0] if len(values) == 1 and short_key != 'recipeIngredient' else values
        result[short_key] = value
    return result


def karola_portions(html, recipe):
    from bs4 import BeautifulSoup

    blocks = re.finditer(r'window\.recipeAppData\s*=\s*\{(?P<data>.*?)</script>', html, re.DOTALL)
    for block in blocks:
        data = block['data']
        servings = re.search(r'^\s*portions:\s*(\d+)\s*,', data, re.MULTILINE)
        groups_at = re.search(r'^\s*ingredientGroups:\s*', data, re.MULTILINE)
        if not (servings and groups_at):
            continue
        recipe['recipeYield'] = int(servings[1])
        groups, _ = json.JSONDecoder().raw_decode(data[groups_at.end():])
        soup = BeautifulSoup(html, 'html.parser')
        labels = {label['data-ingredient-id']: ' '.join(label.get_text(' ', strip=True).split())
                  for label in soup.select('.labelSpan[data-ingredient-id]')}
        lines = []
        for group in groups:
            optional = 'optioneel' in (group.get('title') or '').casefold()
            for ingredient_id, item in group['ingredients'].items():
                # The visible label can contain a range or a unit that the widget omits.
                label = labels.get(ingredient_id)
                if not label:
                    unit = item.get('unit') or {}
                    fields = [item.get('amount'), unit.get('single') or unit.get('unit'), item['name'], item.get('affix')]
                    label = unescape(' '.join(str(field) for field in fields if field))
                if optional and 'optioneel' not in label.casefold():
                    label += ' (optioneel)'
                lines.append(label)
        if lines:
            recipe['recipeIngredient'] = lines
        return


def extract_recipe(html, url, inline):
    parser = RecipeScripts()
    parser.feed(html)
    if len(parser.recipes) > 1:
        raise ValueError('Page exposes multiple Recipe objects; select a specific recipe')

    recipe = compact_recipe(parser.recipes[0]) if parser.recipes else {}
    if urlsplit(url).hostname in ('karolaskitchen.be', 'www.karolaskitchen.be'):
        karola_portions(html, recipe)
    if not recipe.get('name') or not recipe.get('recipeIngredient') or not recipe.get('recipeYield') or not recipe.get('image'):
        from recipe_scrapers import scrape_html

        scraper = scrape_html(html, url)
        recipe = {
            'name': scraper.title(), 'recipeYield': scraper.yields(),
            'recipeIngredient': scraper.ingredients(), 'image': scraper.image(),
        }
        if inline:
            recipe['recipeInstructions'] = scraper.instructions_list()
        try:
            recipe['totalTimeMinutes'] = scraper.total_time()
        except Exception:
            pass  # Some supported sites do not supply a total time.

    fields = ['name', 'recipeYield', 'recipeIngredient', 'recipeCategory', 'recipeCuisine',
              'totalTime', 'totalTimeMinutes', 'cookTime', 'prepTime', 'suitableForDiet']
    if inline:
        fields.append('recipeInstructions')
        if not recipe.get('recipeInstructions'):
            raise ValueError('Approved inline recipe lacks source instructions')
    photo = image_url(recipe.get('image'))
    if (not isinstance(recipe.get('name'), str) or not recipe['name'].strip()
            or not recipe.get('recipeYield') or not photo or not isinstance(recipe.get('recipeIngredient'), list)
            or not recipe['recipeIngredient'] or not all(isinstance(item, str) for item in recipe['recipeIngredient'])):
        raise ValueError('Missing title, serving yield, ingredient lines, or photo')
    return {key: recipe[key] for key in fields if key in recipe}, urljoin(url, photo)


def save_photo(data, mime, directory):
    from PIL import Image, ImageOps

    allowed = {'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WEBP'}
    if mime not in allowed:
        raise ValueError(f'Unsupported image type: {mime}')
    with Image.open(io.BytesIO(data), formats=[allowed[mime]]) as original:
        if original.width * original.height > 24_000_000 or getattr(original, 'is_animated', False):
            raise ValueError('Oversized or animated image')
        original.verify()
    with Image.open(io.BytesIO(data), formats=[allowed[mime]]) as original:
        # Re-encode raster pixels and leave source metadata out of the bundled asset.
        photo = ImageOps.exif_transpose(original).convert('RGBA' if 'A' in original.mode or 'transparency' in original.info else 'RGB')
        photo.thumbnail((1440, 1440))
        output = io.BytesIO()
        photo.save(output, format='WEBP', quality=86)
    data = output.getvalue()
    digest = hashlib.sha256(data).hexdigest()
    name = f'{digest}.webp'
    atomic_write(directory / name, data)
    return name


def atomic_write(path, data):
    from tempfile import NamedTemporaryFile

    with NamedTemporaryFile(dir=path.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            file.write(data)
            file.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def stage_recipe(entry, batch, fetch):
    source_url, kind, html = fetch(entry['url'], {urlsplit(entry['url']).hostname}, 5_000_000)
    if kind not in ('text/html', 'application/xhtml+xml'):
        raise ValueError(f'Expected an HTML recipe page, found {kind}')
    fields, image_link = extract_recipe(html.decode('utf-8-sig', errors='replace'), source_url, entry['instruction_mode'] == 'inline')
    stage_extracted_recipe(entry, batch, source_url, fields, image_link, fetch)


def stage_extracted_recipe(entry, batch, source_url, fields, image_link, fetch):
    check_url(source_url, {urlsplit(entry['url']).hostname})
    photo_url, kind, data = fetch(image_link, set(entry['image']['allowed_hosts']), 12_000_000)
    name = save_photo(data, kind, batch)
    record = {
        'entry': entry, 'resolved_url': source_url, 'retrieved_at': datetime.now(timezone.utc).isoformat(),
        'fields': fields, 'photo': {'file': name, 'resolved_url': photo_url},
    }
    atomic_write(batch / f'{entry["id"]}.json', (json.dumps(record, ensure_ascii=False, indent=2) + '\n').encode())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument('--batch', type=Path, default=DEFAULT_BATCH)
    args = parser.parse_args()
    entries = load_manifest(args.manifest)
    if not entries:
        print('0 approved recipes. The discovery queue has no approved entries to scrape.')
        return 0

    fetch = Fetcher().fetch
    args.batch.mkdir(parents=True)
    failed = 0
    for entry in entries:
        try:
            stage_recipe(entry, args.batch, fetch)
            print(f'{entry["id"]}: recipe and photo staged')
        except Exception as error:
            failed += 1
            print(f'{entry["id"]}: skipped ({error})', file=sys.stderr)
    print(f'{len(entries) - failed} staged in {args.batch}; {failed} skipped')
    return int(failed > 0)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, ImportError) as error:
        sys.exit(str(error))
