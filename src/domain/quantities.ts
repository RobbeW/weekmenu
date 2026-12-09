import { mul, rat } from './rational';
import type { Basis, IngredientLine, Rational, Recipe, Unit } from './types';

/** Reviewed metric conversions only (engine: quantity_and_grocery_engine.conversions.allowed). */
const TO_CANONICAL: Partial<Record<Unit, { unit: Unit; factor: number; spoon?: 'el' | 'tl' }>> = {
  kg: { unit: 'g', factor: 1000 },
  l: { unit: 'ml', factor: 1000 },
  tsp: { unit: 'ml', factor: 5, spoon: 'tl' },
  tbsp: { unit: 'ml', factor: 15, spoon: 'el' },
};

export interface ScaledLine {
  ingredient_id: string;
  display_name_nl: string;
  amount_kind: IngredientLine['amount_kind'];
  amount: Rational | null;
  amount_max: Rational | null;
  /** Canonical unit after reviewed conversion (g, ml, piece, …). */
  unit: Unit;
  basis: Basis;
  required: boolean;
  include_in_groceries: boolean;
  preparation_note: string | null;
  /** Set when the line was written in spoons, so the UI can show "el"/"tl" again. */
  spoon: 'el' | 'tl' | null;
}

export function scaleIngredients(recipe: Recipe, servings: number): ScaledLine[] {
  const factor = rat(servings, recipe.base_servings);
  return recipe.ingredients.map((line) => {
    const conv = TO_CANONICAL[line.unit];
    const unitFactor = rat(conv?.factor ?? 1);
    const scale = (a: Rational | null) => (a ? mul(mul(a, factor), unitFactor) : null);
    return {
      ingredient_id: line.ingredient_id,
      display_name_nl: line.display_name_nl,
      amount_kind: line.amount_kind,
      amount: scale(line.amount),
      amount_max: scale(line.amount_max),
      unit: conv?.unit ?? line.unit,
      basis: line.basis,
      required: line.required,
      include_in_groceries: line.include_in_groceries ?? true,
      preparation_note: line.preparation_note,
      spoon: conv?.spoon ?? null,
    };
  });
}
