import hashlib
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from PIL import Image

from scripts.recipes.scrape import extract_recipe, load_manifest, stage_recipe


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')


def stage_fixture(root):
    batch = root / 'batch'
    batch.mkdir()
    url = 'https://recipes.example/courgettepan'
    photo_url = 'https://images.example/courgettepan.png'
    entry = {
        'id': 'courgettepan_test', 'source_key': 'fixture:courgettepan', 'url': url, 'author': 'Weekmenu',
        'access_evidence': 'Controlled test input', 'reuse_evidence': 'Owned test fixture',
        'instruction_mode': 'source_link_only',
        'image': {'allowed_hosts': ['images.example'], 'licence': 'Eigen testafbeelding',
                  'attribution': 'Weekmenu', 'reuse_evidence': 'Owned test pixels'},
    }
    manifest = root / 'manifest.json'
    write_json(manifest, {'schema_version': 1, 'recipes': [entry]})
    source = {'@graph': [{'@type': 'Recipe', 'name': 'Courgettepan met kikkererwten', 'recipeYield': '2 porties',
                          'totalTime': 'PT15M', 'recipeIngredient': ['½ courgette', '240 g kikkererwten, uitgelekt', '2 tl olijfolie'],
                          'recipeInstructions': ['Bak de courgette en roer er de kikkererwten door.'],
                          'image': [{'@type': 'ImageObject', 'contentUrl': photo_url}]}]}
    html = f'<script type="application/ld+json">{json.dumps(source)}</script>'.encode()
    image = io.BytesIO()
    Image.new('RGB', (12, 8), '#8fb86b').save(image, 'PNG')
    fetch = Mock(side_effect=[(url, 'text/html', html), (photo_url, 'image/png', image.getvalue())])
    stage_recipe(load_manifest(manifest)[0], batch, fetch)
    assert fetch.call_args_list[0].args[1] == {'recipes.example'}
    assert fetch.call_args_list[1].args[1] == {'images.example'}
    record = (batch / 'courgettepan_test.json').read_bytes()
    assert 'recipeInstructions' not in json.loads(record)['fields']

    # LLM-normalized representation of the fixture, reviewed against its factual fields.
    ingredients = [
        ('courgette', 'courgette', 1, 2, 'piece', 'as_sold'),
        ('chickpeas_canned', 'kikkererwten', 240, 1, 'g', 'drained'),
        ('olive_oil', 'olijfolie', 2, 1, 'tsp', 'as_sold'),
    ]
    draft = {
        'title_nl': 'Courgettepan met kikkererwten', 'diet': 'vegan', 'cuisine': 'unknown',
        'method': 'one_pot', 'vessel_count': 1, 'difficulty': 'easy', 'base_servings': 2,
        'total_minutes': 15, 'active_minutes': None, 'protein_tags': ['chickpeas'], 'base_tags': [],
        'spice_level': 'unknown', 'reheatable': None, 'freezer_friendly': None,
        'ingredients': [{'ingredient_id': id, 'display_name_nl': name, 'amount_kind': 'exact', 'amount': {'n': n, 'd': d},
                         'amount_max': None, 'unit': unit, 'basis': basis, 'required': True, 'package': None,
                         'preparation_note': None} for id, name, n, d, unit, basis in ingredients],
        'instruction_mode': 'source_link_only', 'instructions_nl': [],
    }
    review = root / 'review.json'
    write_json(review, {'reviewed_by': 'Weekmenu test', 'recipes': [{
        'id': 'courgettepan_test', 'scraped_sha256': hashlib.sha256(record).hexdigest(),
        'photo_alt_nl': 'Courgettepan met kikkererwten', 'draft': draft,
    }]})
    catalogue = root / 'catalogue.json'
    catalogue.write_bytes(Path('data/catalogue.json').read_bytes())
    return batch, manifest, review, catalogue


def run_catalogue(command, batch, manifest, review, catalogue, public, *options):
    return subprocess.run(['node', 'scripts/recipes/catalogue.mjs', command, '--batch', str(batch),
                           '--manifest', str(manifest), '--review', str(review), '--catalogue', str(catalogue),
                           '--public', str(public), *options], capture_output=True, encoding='utf-8')


class RecipeImportTest(unittest.TestCase):
    def test_expanded_recipe_markup_uses_public_ingredient_widget_yield(self):
        source = {'@graph': [{'@type': 'http://schema.org/Recipe',
                             'http://schema.org/name': [{'@value': 'Witloof uit de oven'}],
                             'http://schema.org/recipeIngredient': ['witloof'],
                             'http://schema.org/image': [{'@id': 'https://www.karolaskitchen.be/witloof.jpg'}]}]}
        html = (f'<script type="application/ld+json">{json.dumps(source)}</script>'
                '<script>window.recipeAppData = {isLoggedIn: false}</script>'
                '<script>window.recipeAppData = {\n'
                'ingredientGroups: [{"ingredients":{"abc":{"name":"witloof","amount":0,"unit":{"single":"stronk"}}}},'
                '{"title":"Voor erbij (optioneel)","ingredients":{"def":{"name":"peterselie","amount":1,"unit":{"unit":"handvol"}}}}],\n'
                'portions: 2,\n};</script>'
                '<span class="labelSpan" data-ingredient-id="abc"><span><strong>2 à 3</strong> stronken witloof</span></span>')
        recipe, photo = extract_recipe(html, 'https://www.karolaskitchen.be/recept/witloof/', inline=False)
        self.assertEqual(recipe['recipeYield'], 2)
        self.assertEqual(recipe['recipeIngredient'], ['2 à 3 stronken witloof', '1 handvol peterselie (optioneel)'])
        self.assertEqual(photo, 'https://www.karolaskitchen.be/witloof.jpg')

    def test_instruction_extraction_respects_the_reviewed_mode(self):
        url = 'https://recipes.example/courgettepan'
        source = {'@type': 'Recipe', 'name': 'Courgettepan', 'recipeYield': 2,
                  'recipeIngredient': ['1 courgette'], 'image': '/courgettepan.png',
                  'recipeInstructions': [{'@type': 'HowToStep', 'text': 'Bak de courgette.'}]}
        html = f'<script type="application/ld+json">{json.dumps(source)}</script>'
        inline, photo = extract_recipe(html, url, inline=True)
        self.assertEqual(inline['recipeInstructions'], source['recipeInstructions'])
        self.assertEqual(photo, 'https://recipes.example/courgettepan.png')
        link_only, _ = extract_recipe(html, url, inline=False)
        self.assertNotIn('recipeInstructions', link_only)

    def test_scrape_review_and_publish_are_separate_and_retriable(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            batch, manifest, review, catalogue = stage_fixture(root)
            public = root / 'public'
            initial = catalogue.read_bytes()

            prepared = run_catalogue('prepare', batch, manifest, review, catalogue, public)
            self.assertEqual(prepared.returncode, 0, prepared.stderr)
            self.assertIn('240 g kikkererwten', prepared.stdout)
            self.assertNotIn('Bak de courgette', prepared.stdout)

            validated = run_catalogue('publish', batch, manifest, review, catalogue, public)
            self.assertEqual(validated.returncode, 0, validated.stderr)
            self.assertEqual(initial, catalogue.read_bytes())
            self.assertFalse(public.exists())

            result = run_catalogue('publish', batch, manifest, review, catalogue, public, '--write')
            self.assertEqual(result.returncode, 0, result.stderr)
            data = json.loads(catalogue.read_bytes())
            self.assertEqual(json.loads(initial)['recipes'], data['recipes'][:-1])
            recipe = data['recipes'][-1]
            self.assertEqual(recipe['ingredients'][1]['basis'], 'drained')
            self.assertEqual(recipe['ingredients'][0]['amount'], {'n': 1, 'd': 2})
            self.assertEqual(recipe['instructions_nl'], [])
            self.assertEqual(recipe['provenance']['source_type'], 'link_only')
            photo = public / recipe['image']['local_path']
            with Image.open(photo) as image:
                self.assertEqual(image.format, 'WEBP')
                self.assertEqual(image.size, (12, 8))

            published = catalogue.read_bytes()
            retry = run_catalogue('publish', batch, manifest, review, catalogue, public, '--write')
            self.assertEqual(retry.returncode, 0, retry.stderr)
            self.assertEqual(published, catalogue.read_bytes())

            tampered = batch / photo.name
            tampered.write_bytes(b'replaced image')
            rejected = run_catalogue('publish', batch, manifest, review, catalogue, public, '--write')
            self.assertNotEqual(rejected.returncode, 0)
            self.assertIn('modified photo', rejected.stderr)
            self.assertEqual(published, catalogue.read_bytes())
