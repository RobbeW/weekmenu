import type { IngredientLine, Rational, Recipe, TaxonomyEntry, Unit } from './types';

// Quantities are for the source recipe's base servings. The normal portion
// scaler handles both the recipe and its contribution to the shopping list.
export interface Seasoning {
  spices: Record<string, Rational & { unit: Unit }>;
  tip: string;
  /** When to add pepper and salt in this dish. */
  salt: string;
}

export function season(recipe: Recipe, rule: Seasoning | undefined, taxonomy: Map<string, TaxonomyEntry>): Recipe {
  if (!rule) return recipe;
  const ingredients = recipe.ingredients.map(line => ({ ...line }));
  function add(id: string, note: string | null): IngredientLine {
    const line: IngredientLine = {
      ingredient_id: id, display_name_nl: taxonomy.get(id)?.name_nl ?? id,
      amount_kind: 'to_taste', amount: null, amount_max: null, unit: 'unknown',
      basis: 'as_sold', required: true, package: null, preparation_note: note,
    };
    ingredients.push(line);
    return line;
  }
  for (const [id, { n, d, unit }] of Object.entries(rule.spices)) {
    const line = ingredients.find(l => l.ingredient_id === id) ?? add(id, null);
    line.amount_kind = 'exact';
    line.amount = { n, d };
    line.amount_max = null;
    line.unit = unit;
  }
  if (!ingredients.some(l => l.ingredient_id === 'black_pepper')) add('black_pepper', 'Versgemalen');
  if (!ingredients.some(l => l.ingredient_id === 'salt')) add('salt', 'Proef eerst en voeg alleen toe als het nodig is.');
  return { ...recipe, ingredients, spice_level: 'spicy', seasoning_tip: rule.tip, salt_tip: rule.salt };
}
