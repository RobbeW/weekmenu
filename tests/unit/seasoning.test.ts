import { expect, it } from 'vitest';
import { buildEngine } from '../../src/app/engine';
import { serializeRecipe } from '../../src/domain/export';
import { aggregateGroceries, formatQuantity } from '../../src/domain/groceries';
import { initializePlan } from '../../src/domain/plan';
import { loadPlan } from '../../src/platform/storage';
import original from '../../data/catalogue.json';

for (const personal of [false, true]) {
  it(`seasons each available recipe once and explains the spices (personal=${personal})`, () => {
    const { catalogue, ctx } = buildEngine({ personal });
    for (const recipe of catalogue.recipes) {
      expect(recipe.spice_level).toBe('spicy');
      const text = serializeRecipe(recipe, 4, ctx.taxonomy);
      if (recipe.seasoning_tip) expect(text).toContain(recipe.seasoning_tip);
      else expect(recipe.instructions_nl.join(' '), recipe.id).toMatch(/chili|cayenne|harissa|sriracha|rode peper/);
      expect(text).not.toContain('Peper en zout ·');
      for (const id of ['salt', 'black_pepper']) {
        expect(recipe.ingredients.some(l => l.ingredient_id === id)).toBe(true);
      }
    }
    expect(original.recipes[0]!.ingredients.some(l => l.ingredient_id === 'salt')).toBe(false);
    const meals = catalogue.recipes.slice(0, 3).map(recipe => ({ recipe, servings: 4 }));
    const rows = aggregateGroceries(meals, ctx.taxonomy);
    for (const id of ['salt', 'black_pepper']) {
      expect(rows.filter(row => row.ingredient_id === id)).toHaveLength(0);
    }
  });
}

it('scales the added chilli in the recipe and grocery list', () => {
  const { ctx } = buildEngine({ personal: false });
  const recipe = ctx.recipes.get('gnocchi')!;
  expect(serializeRecipe(recipe, 2, ctx.taxonomy)).toContain('1 tl — chilivlokken');
  const rows = aggregateGroceries([{ recipe, servings: 8 }], ctx.taxonomy);
  expect(rows.find(r => r.ingredient_id === 'chili_flakes')?.amount).toEqual({ n: 20, d: 1 });
});

it('lists an ingredient once when recipes state its basis differently', () => {
  const { ctx } = buildEngine({ personal: false });
  const gnocchi = ctx.recipes.get('gnocchi')!;
  const other = { ...gnocchi, id: 'other', ingredients: gnocchi.ingredients.map((l) => ({ ...l, basis: 'unspecified' as const })) };
  const rows = aggregateGroceries([{ recipe: gnocchi, servings: 4 }, { recipe: other, servings: 4 }], ctx.taxonomy);
  expect(new Set(rows.map((r) => r.name_nl)).size).toBe(rows.length);
  expect(rows.find((r) => r.ingredient_id === 'chili_flakes')?.amount).toEqual({ n: 20, d: 1 });
});

it.each([
  [{ n: 1400, d: 3 }, 'g', null, 'ca. 467 g'],
  [{ n: 5, d: 2 }, 'g', null, '2,5 g'],
  [{ n: 4, d: 3 }, 'piece', null, '1⅓ stuks'],
  [{ n: 1, d: 2 }, 'piece', null, '½ stuk'],
  [{ n: 5, d: 8 }, 'ml', 'tl', '⅛ tl'],
  [{ n: 5, d: 6 }, 'ml', 'tl', 'ca. 0,2 tl'],
  [{ n: 1300, d: 1 }, 'g', null, '1.300 g'],
] as const)('formats %o %s %s as a kitchen quantity', (amount, unit, spoon, text) => {
  expect(formatQuantity({ amount, amount_max: null, unit, spoon, unknown_contributions: [] })).toBe(text);
});

it('keeps an ingredient marked as in house when its saved key uses the old basis', () => {
  const { ctx } = buildEngine({ personal: false });
  const plan = { ...initializePlan(ctx, 'v', 1), excluded_grocery_keys: ['feta|g|unspecified', 'feta|g|as_sold'] };
  const adapter = { get: () => JSON.stringify(plan), set: () => {} };
  expect(loadPlan(adapter, ctx, 'v', 1).state.excluded_grocery_keys).toEqual(['feta|g|as_sold']);
});
