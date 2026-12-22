import { add, formatMetric, formatRational, rat, toNumber } from './rational';
import { scaleIngredients, type ScaledLine } from './quantities';
import type { Basis, GroupId, Rational, Recipe, TaxonomyEntry, Unit } from './types';

export const GROUPS: { id: GroupId; label: string }[] = [
  { id: 'produce', label: 'Groenten en fruit' },
  { id: 'chilled', label: 'Koeling' },
  { id: 'dry', label: 'Droge voeding' },
  { id: 'spices_sauces', label: 'Kruiden en sauzen' },
  { id: 'other', label: 'Overig' },
];

export interface SelectedRecipe {
  recipe: Recipe;
  servings: number;
}

export interface GroceryRow {
  key: string;
  ingredient_id: string;
  name_nl: string;
  group: GroupId;
  unit: Unit;
  basis: Basis;
  amount: Rational | null;
  amount_max: Rational | null;
  unknown_contributions: ('to_taste' | 'unspecified')[];
  contributing_recipe_ids: string[];
  /** Spoon unit to display when every numeric contribution was written in that spoon unit. */
  spoon: 'el' | 'tl' | null;
}

/** Every household has these: they stay in the recipe but never go on the shopping list. */
const ALWAYS_IN_HOUSE = new Set(['salt', 'black_pepper']);

const GROUP_ORDER = new Map(GROUPS.map((g, i) => [g.id, i]));

/** An unstated basis means the product as you buy it. Drained, dry and prepared amounts stay separate. */
const groceryBasis = (basis: Basis): Basis => (basis === 'unspecified' ? 'as_sold' : basis);

/** Keys saved before both spellings were merged. */
export const currentGroceryKey = (key: string) => key.replace(/\|unspecified$/, '|as_sold');

function rowKey(id: string, unit: Unit | 'qual', basis: Basis) {
  return `${id}|${unit}|${basis}`;
}

export function aggregateGroceries(selected: SelectedRecipe[], taxonomy: Map<string, TaxonomyEntry>): GroceryRow[] {
  const rows = new Map<string, GroceryRow>();
  const addLine = (line: ScaledLine, recipeId: string) => {
    const qualitative = line.amount === null;
    const basis = groceryBasis(line.basis);
    const key = rowKey(line.ingredient_id, qualitative ? 'qual' : line.unit, basis);
    const tax = taxonomy.get(line.ingredient_id);
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        ingredient_id: line.ingredient_id,
        name_nl: tax?.name_nl ?? line.display_name_nl,
        group: tax?.group ?? 'other',
        unit: line.unit,
        basis,
        amount: null,
        amount_max: null,
        unknown_contributions: [],
        contributing_recipe_ids: [],
        spoon: line.spoon,
      };
      rows.set(key, row);
    }
    if (!row.contributing_recipe_ids.includes(recipeId)) row.contributing_recipe_ids.push(recipeId);
    if (qualitative) {
      const kind = line.amount_kind === 'to_taste' ? 'to_taste' : 'unspecified';
      if (!row.unknown_contributions.includes(kind)) row.unknown_contributions.push(kind);
      return;
    }
    if (row.spoon !== line.spoon) row.spoon = null;
    const lo = line.amount!;
    const hi = line.amount_max ?? lo;
    // Sum lower and upper bounds separately; exact lines contribute to both.
    row.amount = add(row.amount ?? rat(0), lo);
    row.amount_max = add(row.amount_max ?? rat(0), hi);
  };

  for (const { recipe, servings } of selected) {
    for (const line of scaleIngredients(recipe, servings)) {
      if (!line.required || !line.include_in_groceries || ALWAYS_IN_HOUSE.has(line.ingredient_id)) continue;
      addLine(line, recipe.id);
    }
  }

  // Normalise exact rows: amount_max only remains when it differs (a real range).
  for (const row of rows.values()) {
    if (row.amount && row.amount_max && toNumber(row.amount) === toNumber(row.amount_max)) row.amount_max = null;
  }

  // Fold a qualitative row into the single numeric row of the same ingredient so it stays visible within that row.
  for (const row of [...rows.values()]) {
    if (row.amount !== null) continue;
    const numeric = [...rows.values()].filter((r) => r.ingredient_id === row.ingredient_id && r.amount !== null);
    if (numeric.length === 1) {
      const target = numeric[0]!;
      for (const k of row.unknown_contributions) if (!target.unknown_contributions.includes(k)) target.unknown_contributions.push(k);
      for (const id of row.contributing_recipe_ids) if (!target.contributing_recipe_ids.includes(id)) target.contributing_recipe_ids.push(id);
      rows.delete(row.key);
    }
  }

  return [...rows.values()].sort(
    (a, b) =>
      (GROUP_ORDER.get(a.group) ?? 9) - (GROUP_ORDER.get(b.group) ?? 9) ||
      a.name_nl.localeCompare(b.name_nl, 'nl-BE') ||
      a.key.localeCompare(b.key),
  );
}

const COUNT_UNIT_LABELS: Partial<Record<Unit, [string, string]>> = {
  piece: ['stuk', 'stuks'], clove: ['teen', 'tenen'], bunch: ['bosje', 'bosjes'],
  can: ['blik', 'blikken'], pack: ['pak', 'pakken'], handful: ['handvol', 'handenvol'],
  knifepoint: ['mespunt', 'mespunten'], pinch: ['snuifje', 'snuifjes'], sprig: ['takje', 'takjes'],
};

function formatAmount(a: Rational, row: Pick<GroceryRow, 'unit' | 'spoon'>): { text: string; approx: boolean } {
  if (row.unit === 'ml' && row.spoon) {
    const perSpoon = row.spoon === 'el' ? 15 : 5;
    const spoons = formatRational({ n: a.n, d: a.d * perSpoon });
    return { text: `${spoons.text} ${row.spoon}`, approx: spoons.approx };
  }
  const f = row.unit === 'g' || row.unit === 'ml' ? formatMetric(a) : formatRational(a);
  if (row.unit === 'unknown') return f;
  const count = COUNT_UNIT_LABELS[row.unit];
  const label = count?.[toNumber(a) <= 1 ? 0 : 1] ?? row.unit;
  return { text: `${f.text} ${label}`, approx: f.approx };
}

/** Quantity text for a grocery row, e.g. "500 g", "3 stuks", "100–150 g", "Naar smaak". */
export function formatQuantity(row: Pick<GroceryRow, 'amount' | 'amount_max' | 'unit' | 'spoon' | 'unknown_contributions'>): string {
  const unknownLabel = row.unknown_contributions.includes('unspecified') ? 'Hoeveelheid niet vermeld' : 'Naar smaak';
  if (row.amount === null) return unknownLabel;
  const lo = formatAmount(row.amount, row);
  let text = lo.text;
  let approx = lo.approx;
  if (row.amount_max) {
    const hi = formatAmount(row.amount_max, row);
    text = `${lo.text.split(' ')[0]}–${hi.text}`;
    approx ||= hi.approx;
  }
  if (approx) text = `ca. ${text}`;
  if (row.unknown_contributions.length) text += ` + ${unknownLabel.toLowerCase()}`;
  return text;
}

export function rowLabel(row: Pick<GroceryRow, 'name_nl' | 'basis'>): string {
  return row.basis === 'drained' ? `${row.name_nl} (uitgelekt)` : row.name_nl;
}
