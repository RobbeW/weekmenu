# Import a recipe batch

The discovery queue is `data/sources/recipe_discovery.json`. Once a recipe page and its photo have been reviewed, add an entry to `data/sources/approved_recipes.json`. Use a stable `id` and `source_key`, the individual recipe `url`, the `author`, and evidence for the allowed access and reuse. Use `source_link_only` when approval covers the factual fields and photo, with preparation steps available at the original URL. Use `inline` when approval covers reformatting and bundling the steps. A book recipe needs its actual recipe page or an equivalent source.

```json
{
  "id": "example_recipe",
  "source_key": "publisher:stable-source-id",
  "url": "https://recipes.example/example-recipe",
  "author": "Recipe author",
  "access_evidence": "Access review reference and any relevant conditions",
  "reuse_evidence": "Permission or licence reference and permitted recipe fields",
  "instruction_mode": "source_link_only",
  "image": {
    "allowed_hosts": ["images.example"],
    "licence": "Photo licence or permission",
    "attribution": "Photographer credit",
    "reuse_evidence": "Permission reference covering local copies and resizing"
  }
}
```

Run the scraper from the repo root, with Python in a virtual environment and Node 24. Use a fresh `--batch` path for each scrape and pass the same path to the catalogue commands.

```sh
python -m pip install -r scripts/recipes/requirements.txt
python -m scripts.recipes.scrape --batch .harness/cache/recipe-import-01
node scripts/recipes/catalogue.mjs prepare --batch .harness/cache/recipe-import-01
```

`prepare` prints a prompt for an LLM, including the extracted facts, ingredient taxonomy, and output format. Run it in Codex or your chosen LLM and save the JSON result under the batch's parent cache directory. Compare every draft with the scraped data, resolve taxonomy additions in `data/ingredients.json`, and set `reviewed_by` once the batch is reviewed. Keep skipped or uncertain recipes in the quarantine list. The prompt step uses the assigned LLM session and needs no API key in Weekmenu.

```sh
node scripts/recipes/catalogue.mjs publish --batch .harness/cache/recipe-import-01 --review .harness/cache/recipe-review-01.json
node scripts/recipes/catalogue.mjs publish --batch .harness/cache/recipe-import-01 --review .harness/cache/recipe-review-01.json --write
```

The first call validates the batch. The second merges the reviewed records into `data/catalogue.json` and puts the WebP files in `public/recipe-images/`. Staged source evidence stays in the ignored cache. The existing app serves photos from its own bundle. Run `python -m unittest discover -s tests -p test_recipe_import.py` to verify the pipeline against controlled HTML and photo responses.

For personal recipes, set `usage_scope` to `personal` in the approved recipe entry and pass `--catalogue data/personal/catalogue.json` on each catalogue command. The first personal import can start from copies of `data/catalogue.json` and `data/ingredients.json` in `data/personal/`. Update `data/personal/ingredients.json` with any new taxonomy entries. Weekmenu automatically loads this catalogue when it is present at build time. When present, that catalogue replaces the public one in the local app. Keep the personal catalogue and photos local.

To publish a personal recipe, write the steps in your own words, set `source_type` to `adaptation`, remove `usage_scope` and the access and photo evidence, keep `author` and `source_url`, and set `image` to `null` in `data/catalogue.json`. Add any new ingredients to `data/ingredients.json` and its rule to `data/seasoning.json`. A photo you may only use locally goes in `data/personal/images.json`, keyed by recipe `id`; the local app adds it to the public recipe.
