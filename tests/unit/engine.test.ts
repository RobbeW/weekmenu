import { describe, expect, it } from 'vitest';
import { buildEngine } from '../../src/app/engine';
import { validateCatalogue } from '../../src/domain/catalogue';
import { serializeGroceries, serializeRecipe } from '../../src/domain/export';
import { aggregateGroceries, formatQuantity } from '../../src/domain/groceries';
import { checkInvariants, groceryRows, initializePlan, reducePlan, SLOT_IDS } from '../../src/domain/plan';
import { scaleIngredients } from '../../src/domain/quantities';
import { add, rat } from '../../src/domain/rational';
import { rankCandidates, sharedIngredients } from '../../src/domain/recommend';
import type { IngredientLine, PlanAction, PlanState, Recipe } from '../../src/domain/types';
import { loadPlan, savePlan, STORAGE_KEY, type StorageAdapter } from '../../src/platform/storage';
import ingredientsJson from '../../data/ingredients.json';
import originalCatalogue from '../../data/catalogue.json';

const { ctx, catalogue } = buildEngine({ personal: false });
const R = (id: string) => ctx.recipes.get(id)!;
const memory = (init: Record<string, string> = {}): StorageAdapter & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, get: (k) => data[k] ?? null, set: (k, v) => void (data[k] = v) };
};
const apply = (s: PlanState, a: PlanAction) => {
  const r = reducePlan(s, a, ctx);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
};
/** Plan whose candidates are arranged explicitly (the Figma scenario is not a mandatory ranking outcome). */
const arranged = (pairs: string[][]): PlanState => {
  const s = initializePlan(ctx, catalogue.catalogue_version, 1);
  return { ...s, slots: s.slots.map((slot, i) => ({ ...slot, candidate_ids: pairs[i]! })) as PlanState['slots'] };
};
const line = (over: Partial<IngredientLine>): IngredientLine => ({
  ingredient_id: 'spinach', display_name_nl: 'spinazie', amount_kind: 'exact', amount: rat(250), amount_max: null,
  unit: 'g', basis: 'as_sold', required: true, package: null, preparation_note: null, ...over,
});
const recipeWith = (id: string, lines: IngredientLine[]): Recipe => ({ ...R('gnocchi'), id, ingredients: lines, seasoning_tip: undefined });

it('scales and labels source units without assuming a mass or volume conversion', () => {
  const recipe = recipeWith('counts', [
    line({ unit: 'handful', amount: rat(1) }),
    line({ ingredient_id: 'garam_masala', unit: 'knifepoint', amount: rat(1) }),
    line({ ingredient_id: 'garam_masala', unit: 'pinch', amount: rat(1) }),
    line({ ingredient_id: 'garam_masala', unit: 'sprig', amount: rat(1) }),
    line({ ingredient_id: 'garam_masala', unit: 'cm', amount: rat(4) }),
  ]);
  const rows = aggregateGroceries([{ recipe, servings: recipe.base_servings * 2 }], ctx.taxonomy);
  expect(rows.map(formatQuantity)).toEqual(['2 handenvol', '8 cm', '2 mespunten', '2 snuifjes', '2 takjes']);
});

describe('catalogue (A01)', () => {
  it('accepts the public catalogue', () => {
    expect(catalogue.recipes).toHaveLength(42);
    expect(ctx.list).toHaveLength(42);
  });
  it('keeps every recipe to at most two pans, trays or dishes', () => {
    for (const r of catalogue.recipes) {
      expect(r.vessel_count, r.id).not.toBeNull();
      expect(r.vessel_count, r.id).toBeLessThanOrEqual(2);
    }
  });
  it('publishes adapted recipes with credit and without photos or personal records', () => {
    const adapted = originalCatalogue.recipes.filter((r) => r.provenance.source_type === 'adaptation') as unknown as Recipe[];
    expect(adapted).toHaveLength(34);
    for (const r of adapted) {
      expect(r.provenance.author, r.id).toBeTruthy();
      expect(r.provenance.source_url, r.id).toMatch(/^https:/);
      expect(r.image, r.id).toBeNull();
    }
    expect(JSON.stringify(originalCatalogue)).not.toMatch(/recipe-images|usage_scope|personal_adaptation|image_source_url/);
    const uncredited = structuredClone(catalogue);
    uncredited.recipes.find((r) => r.provenance.source_type === 'adaptation')!.provenance.author = null;
    expect(validateCatalogue(uncredited, ingredientsJson.ingredients as never).ok).toBe(false);
  });
  it('rejects unapproved or unresolved records', () => {
    const bad = structuredClone(catalogue);
    bad.recipes[0]!.provenance.rights_status = 'pending';
    bad.recipes[1]!.ingredients[0]!.ingredient_id = 'mystery_sauce';
    const r = validateCatalogue(bad, ingredientsJson.ingredients as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.map((e) => e.message)).toEqual(expect.arrayContaining(['rights not approved', 'unresolved ingredient identity']));
  });
});

describe('ranking and allocation', () => {
  it('A02: six unique initial candidates', () => {
    const s = initializePlan(ctx, 'v', 7);
    const ids = s.slots.flatMap((x) => x.candidate_ids);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });
  it('A03: shared perishable outranks shared salt-like staple or no overlap', () => {
    const sel = recipeWith('sel', [line({ ingredient_id: 'spinach' }), line({ ingredient_id: 'olive_oil', unit: 'tbsp', amount: rat(2) })]);
    const a = recipeWith('a_spinach', [line({ ingredient_id: 'spinach' }), line({ ingredient_id: 'rice' })]);
    const b = recipeWith('b_oil', [line({ ingredient_id: 'olive_oil', unit: 'tbsp', amount: rat(2) }), line({ ingredient_id: 'rice' })]);
    const ranked = rankCandidates([b, a], ctx, { selected: [sel], varietyContext: [sel], seed: 1 });
    expect(ranked[0]!.recipe.id).toBe('a_spinach');
    expect(sharedIngredients(b, [sel], ctx.taxonomy)).toEqual([]);
  });
  it('A04/A05: selecting meal 3 re-ranks other open slots, never touches selected slots or duplicates', () => {
    let s = initializePlan(ctx, 'v', 3);
    s = apply(s, { type: 'SELECT', slot_id: 'meal_3', recipe_id: s.slots[2]!.candidate_ids[0]! });
    const locked = s.slots[2]!;
    s = apply(s, { type: 'SELECT', slot_id: 'meal_1', recipe_id: s.slots[0]!.candidate_ids[1]! });
    expect(s.slots[2]).toEqual(locked);
    expect(checkInvariants(s)).toEqual([]);
    const r = reducePlan(s, { type: 'REFRESH_SLOT', slot_id: 'meal_1' }, ctx);
    expect(r.ok).toBe(false);
  });
  it('A07: same seed gives identical results', () => {
    expect(initializePlan(ctx, 'v', 42)).toEqual(initializePlan(ctx, 'v', 42));
  });
  it('A08: small catalogue gives honest single cards without duplicates', () => {
    const small = { ...ctx, list: ctx.list.slice(0, 4) };
    const s = initializePlan(small, 'v', 1);
    const ids = s.slots.flatMap((x) => x.candidate_ids);
    expect(new Set(ids).size).toBe(ids.length);
    expect(s.slots.every((x) => x.candidate_ids.length >= 1)).toBe(true);
  });
  it('refresh replaces only the requested slot', () => {
    const s = initializePlan(ctx, 'v', 5);
    const next = apply(s, { type: 'REFRESH_SLOT', slot_id: 'meal_2' });
    expect(next.slots[0]).toEqual(s.slots[0]);
    expect(next.slots[2]).toEqual(s.slots[2]);
    expect(next.slots[1]!.candidate_ids).not.toEqual(s.slots[1]!.candidate_ids);
    expect(checkInvariants(next)).toEqual([]);
  });
  it('randomised action sequences keep invariants', () => {
    let s = initializePlan(ctx, 'v', 9);
    let x = 12345;
    const rnd = (n: number) => ((x = (x * 1103515245 + 12345) % 2 ** 31), x % n);
    for (let i = 0; i < 400; i++) {
      const slot = SLOT_IDS[rnd(3)]!;
      const cands = s.slots[SLOT_IDS.indexOf(slot)]!.candidate_ids;
      const actions: PlanAction[] = [
        { type: 'SELECT', slot_id: slot, recipe_id: cands[rnd(Math.max(cands.length, 1))] ?? 'x', servings: [2, 4, 6, 8][rnd(4)] },
        { type: 'DESELECT', slot_id: slot },
        { type: 'REFRESH_SLOT', slot_id: slot },
        { type: 'RESET_WEEK', confirmed: rnd(2) === 0 },
      ];
      const r = reducePlan(s, actions[rnd(actions.length)]!, ctx);
      if (r.ok) s = r.value;
      expect(checkInvariants(s)).toEqual([]);
      const keys = new Set(groceryRows(s, ctx).map((g) => g.key));
      expect(s.excluded_grocery_keys.every((k) => keys.has(k))).toBe(true);
    }
  });
});

describe('state', () => {
  it('A09: reset needs confirmation; confirmation clears selections and exclusions', () => {
    let s = arranged([['gnocchi', 'curry'], ['harissa', 'dhal'], ['couscous', 'chilli']]);
    s = apply(s, { type: 'SELECT', slot_id: 'meal_1', recipe_id: 'gnocchi' });
    s = apply(s, { type: 'TOGGLE_IN_HOUSE', grocery_key: groceryRows(s, ctx)[0]!.key });
    expect(reducePlan(s, { type: 'RESET_WEEK', confirmed: false }, ctx).ok).toBe(false);
    const r = apply(s, { type: 'RESET_WEEK', confirmed: true });
    expect(r.slots.every((x) => x.selected_id === null)).toBe(true);
    expect(r.excluded_grocery_keys).toEqual([]);
    expect(r.seed).toBe(s.seed + 1);
  });
});

describe('quantities', () => {
  it('A10: 250 g from 4 to 6 servings is exactly 375 g', () => {
    const [l] = scaleIngredients(recipeWith('x', [line({})]), 6);
    expect(l!.amount).toEqual(rat(375));
  });
  it('A11: 0.5 kg + 250 g = 750 g; 1 l + 250 ml = 1250 ml', () => {
    const a = recipeWith('a', [line({ unit: 'kg', amount: rat(1, 2) }), line({ ingredient_id: 'coconut_milk', unit: 'l', amount: rat(1) })]);
    const b = recipeWith('b', [line({}), line({ ingredient_id: 'coconut_milk', unit: 'ml', amount: rat(250) })]);
    const rows = aggregateGroceries([{ recipe: a, servings: 4 }, { recipe: b, servings: 4 }], ctx.taxonomy);
    expect(rows.find((r) => r.ingredient_id === 'spinach')!.amount).toEqual(rat(750));
    expect(rows.find((r) => r.ingredient_id === 'coconut_milk')!.amount).toEqual(rat(1250));
  });
  it('A12: pieces and grams, drained and net never merge', () => {
    const a = recipeWith('a', [line({ ingredient_id: 'courgette', unit: 'piece', amount: rat(2) }), line({ ingredient_id: 'chickpeas_canned', basis: 'drained' })]);
    const b = recipeWith('b', [line({ ingredient_id: 'courgette', amount: rat(300) }), line({ ingredient_id: 'chickpeas_canned', basis: 'as_sold' })]);
    const rows = aggregateGroceries([{ recipe: a, servings: 4 }, { recipe: b, servings: 4 }], ctx.taxonomy);
    expect(rows.filter((r) => r.ingredient_id === 'courgette')).toHaveLength(2);
    expect(rows.filter((r) => r.ingredient_id === 'chickpeas_canned')).toHaveLength(2);
  });
  it('A13: ranges scale both bounds; unspecified stays unspecified', () => {
    const a = recipeWith('a', [
      line({ amount_kind: 'range', amount: rat(100), amount_max: rat(150) }),
      line({ ingredient_id: 'garam_masala', amount_kind: 'unspecified', amount: null, unit: 'unknown' }),
    ]);
    const rows = aggregateGroceries([{ recipe: a, servings: 6 }], ctx.taxonomy);
    const spin = rows.find((r) => r.ingredient_id === 'spinach')!;
    expect([spin.amount, spin.amount_max]).toEqual([rat(150), rat(225)]);
    expect(formatQuantity(spin)).toBe('150–225 g');
    expect(formatQuantity(rows.find((r) => r.ingredient_id === 'garam_masala')!)).toBe('Hoeveelheid niet vermeld');
  });
  it('rational add stays reduced', () => expect(add(rat(1, 3), rat(1, 6))).toEqual(rat(1, 2)));
});

describe('groceries and export', () => {
  it('exports the scaled recipe with preparation, optional ingredients and cooking water', () => {
    const recipe: Recipe = {
      ...recipeWith('recipe_export', [
        line({ ingredient_id: 'spinach', amount: rat(250) }),
        line({ ingredient_id: 'feta', amount: rat(100), required: false, preparation_note: 'Verkruimeld' }),
        line({ ingredient_id: 'tap_water', display_name_nl: 'water', amount: rat(200), unit: 'ml', include_in_groceries: false }),
      ]),
      title_nl: 'Ovenschotel met spinazie',
      instructions_nl: ['Laat de spinazie slinken.', 'Serveer met de feta.'],
      provenance: { ...R('gnocchi').provenance, author: 'Kookblog', source_url: 'https://example.com/recept' },
    };
    const text = serializeRecipe(recipe, 2, ctx.taxonomy);
    expect(text).toContain('Ovenschotel met spinazie\n2 porties');
    expect(text).toContain('• 125 g — spinazie\n• 50 g — witte kaas met vegetarisch stremsel (optioneel · Verkruimeld)\n• 100 ml — water');
    expect(text).toContain('Bereiding\n1. Laat de spinazie slinken.\n2. Serveer met de feta.');
    expect(text).toContain('Bron: Kookblog\nhttps://example.com/recept');
    expect(aggregateGroceries([{ recipe, servings: 2 }], ctx.taxonomy).map((row) => row.ingredient_id)).toEqual(['spinach']);
  });
  // A14 and A21 specify the original synthetic quantities before household seasoning.
  const final = ['gnocchi', 'harissa', 'couscous'].map((id) => ({
    recipe: originalCatalogue.recipes.find(r => r.id === id) as Recipe, servings: 4,
  }));
  it('A14: the synthetic selection matches all nine expected totals', () => {
    const rows = aggregateGroceries(final, ctx.taxonomy);
    const got = Object.fromEntries(rows.map((r) => [r.name_nl, [r.amount!.n / r.amount!.d, r.unit, r.basis]]));
    expect(got).toEqual({
      kerstomaten: [500, 'g', 'as_sold'],
      courgette: [3, 'piece', 'as_sold'],
      spinazie: [150, 'g', 'as_sold'],
      'witte kaas met vegetarisch stremsel': [500, 'g', 'as_sold'],
      gnocchi: [500, 'g', 'as_sold'],
      kikkererwten: [720, 'g', 'drained'],
      couscous: [300, 'g', 'as_sold'],
      'milde vegan harissa': [45, 'ml', 'as_sold'],
      olijfolie: [60, 'ml', 'as_sold'],
    });
    expect(formatQuantity(rows.find((r) => r.name_nl === 'milde vegan harissa')!)).toBe('3 el');
  });
  it('A15: exclusion survives quantity changes and is pruned when the key disappears', () => {
    let s = arranged([['gnocchi', 'curry'], ['milde vegan harissa', 'dhal'], ['couscous', 'chilli']]);
    s = apply(s, { type: 'SELECT', slot_id: 'meal_1', recipe_id: 'gnocchi' });
    const spinach = groceryRows(s, ctx).find((r) => r.ingredient_id === 'spinach')!.key;
    s = apply(s, { type: 'TOGGLE_IN_HOUSE', grocery_key: spinach });
    s = apply(s, { type: 'CHANGE_SERVINGS', slot_id: 'meal_1', servings: 8 });
    expect(s.excluded_grocery_keys).toContain(spinach);
    s = apply(s, { type: 'DESELECT', slot_id: 'meal_1' });
    expect(s.excluded_grocery_keys).toEqual([]);
  });
  it('A16: optional lines excluded, required seasonings kept', () => {
    const a = recipeWith('a', [line({}), line({ ingredient_id: 'feta', required: false }), line({ ingredient_id: 'garam_masala', amount_kind: 'to_taste', amount: null, unit: 'unknown' })]);
    const rows = aggregateGroceries([{ recipe: a, servings: 4 }], ctx.taxonomy);
    expect(rows.map((r) => r.ingredient_id)).toEqual(['spinach', 'garam_masala']);
    expect(formatQuantity(rows[1]!)).toBe('Naar smaak');
  });
  it('A21: export text equals the reviewed list and omits excluded items and empty groups', () => {
    const rows = aggregateGroceries(final, ctx.taxonomy);
    const ex = rows.filter((r) => r.group === 'spices_sauces').map((r) => r.key);
    expect(serializeGroceries(rows, ex)).toBe(
      ['Boodschappenlijst', '', 'Groenten en fruit', '3 stuks courgette', '500 g kerstomaten', '150 g spinazie', '', 'Koeling', '500 g gnocchi', '500 g witte kaas met vegetarisch stremsel', '', 'Droge voeding', '300 g couscous', '720 g kikkererwten (uitgelekt)'].join('\n'),
    );
  });
});

describe('storage', () => {
  it('A17: reload restores choices; malformed storage recovers', () => {
    const store = memory();
    let s = arranged([['gnocchi', 'curry'], ['harissa', 'dhal'], ['couscous', 'chilli']]);
    s = apply(s, { type: 'SELECT', slot_id: 'meal_2', recipe_id: 'harissa', servings: 6 });
    savePlan(store, s);
    expect(loadPlan(store, ctx, 'v', 1).state.slots[1]).toEqual(s.slots[1]);
    const broken = loadPlan(memory({ [STORAGE_KEY]: '{nope' }), ctx, 'v', 1);
    expect(broken.notice).toMatch(/beschadigd/);
    expect(checkInvariants(broken.state)).toEqual([]);
  });
  it('A18: changed revision clears only the affected selection, with notice', () => {
    const store = memory();
    let s = arranged([['gnocchi', 'curry'], ['harissa', 'dhal'], ['couscous', 'chilli']]);
    s = apply(s, { type: 'SELECT', slot_id: 'meal_1', recipe_id: 'gnocchi' });
    s = apply(s, { type: 'SELECT', slot_id: 'meal_2', recipe_id: 'harissa' });
    savePlan(store, { ...s, slots: s.slots.map((x, i) => (i === 0 ? { ...x, selected_recipe_revision: 99 } : x)) as PlanState['slots'] });
    const r = loadPlan(store, ctx, 'v', 1);
    expect(r.state.slots[0]!.selected_id).toBeNull();
    expect(r.state.slots[1]!.selected_id).toBe('harissa');
    expect(r.notice).toBeTruthy();
  });
  it('A19: unavailable or failing storage keeps working in memory', () => {
    expect(loadPlan(null, ctx, 'v', 1).notice).toBeTruthy();
    const failing: StorageAdapter = { get: () => { throw new Error('denied'); }, set: () => { throw new Error('full'); } };
    expect(checkInvariants(loadPlan(failing, ctx, 'v', 1).state)).toEqual([]);
    expect(savePlan(failing, initializePlan(ctx, 'v', 1))).toBe(false);
  });
});
