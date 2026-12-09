import { formatQuantity, rowLabel } from './groceries';
import { scaleIngredients } from './quantities';
import type { Recipe, TaxonomyEntry } from './types';

export function recipeIngredients(recipe: Recipe, servings: number, taxonomy: Map<string, TaxonomyEntry>) {
  return scaleIngredients(recipe, servings).map((line) => {
    const name = taxonomy.get(line.ingredient_id)?.name_nl ?? line.display_name_nl;
    const unknown = line.amount_kind === 'to_taste' ? 'to_taste' : 'unspecified';
    return {
      name: rowLabel({ name_nl: name, basis: line.basis }),
      quantity: formatQuantity({ ...line, unknown_contributions: line.amount === null ? [unknown] : [] }),
      optional: !line.required,
      note: line.preparation_note,
    };
  });
}
