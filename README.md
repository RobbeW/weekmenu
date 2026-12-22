# Weekmenu

Pick three vegetarian or vegan dinners. Weekmenu suggests dishes that share ingredients, scales recipes to your serving count and combines them into one shopping list. Open **Bekijk recept** to read, copy, share or download a recipe. Your choices are saved in your browser.

## Run locally

Use Node.js 24. Open `Start Weekmenu (Windows).bat` or `Start Weekmenu (Mac).command`, or run `npm ci` followed by `npm run dev`. Weekmenu runs at [127.0.0.1:5183](http://127.0.0.1:5183/). See the [recipe import guide](docs/recipe-import.md) for the personal catalogue.

## GitHub Pages

1. Set **Settings → Pages → Source** to **GitHub Actions**. Every push to the repository’s default branch runs the tests, builds the site and publishes `dist/`. [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
2. Keep `data/personal/` and `public/recipe-images/` local. They hold recipe photos that may not be republished. The workflow stops if it finds either directory, a personal recipe or a photo reference in the public catalogue.

## Recipes

`data/catalogue.json` holds 42 simple recipes that need at most two pans. Thirty-four are adapted from FoodLove, Allerhande and Karola’s Kitchen, with the steps in our own words. Each one names its author and links to the original recipe.
