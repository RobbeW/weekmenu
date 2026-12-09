// Pure, deterministic ranking and allocation (engine: recommendation_engine).
import type { Profile, Recipe, Slot, TaxonomyEntry } from './types';

export interface EngineContext {
  recipes: Map<string, Recipe>;
  list: Recipe[];
  taxonomy: Map<string, TaxonomyEntry>;
  profile: Profile;
}

export interface RankingContext {
  /** Recipes selected in other slots (drives ingredient reuse). */
  selected: Recipe[];
  /** Selected plus already allocated candidates (drives variety). */
  varietyContext: Recipe[];
  seed: number;
}

export interface RankedRecipe {
  recipe: Recipe;
  score: number;
  hash: number;
}

/** FNV-1a: stable seeded tie-breaking, never Math.random. */
export function seededHash(seed: number, id: string): number {
  let h = 0x811c9dc5 ^ seed;
  for (const ch of `${seed}:${id}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function isEligible(r: Recipe, profile: Profile): boolean {
  return (
    r.provenance.rights_status === 'approved' &&
    (r.diet === 'vegetarian' || r.diet === 'vegan') &&
    r.difficulty === 'easy' &&
    profile.preferred_methods.includes(r.method)
  );
}

/** Distinct required shopping IDs with a positive match weight. */
function weightedIds(r: Recipe, taxonomy: Map<string, TaxonomyEntry>): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of r.ingredients) {
    if (!l.required) continue;
    const w = taxonomy.get(l.ingredient_id)?.match_weight ?? 0;
    if (w > 0) out.set(l.ingredient_id, w);
  }
  return out;
}

/** Shared ingredient names a candidate has with the other selected recipes (only genuine, weighted matches). */
export function sharedIngredients(candidate: Recipe, others: Recipe[], taxonomy: Map<string, TaxonomyEntry>): string[] {
  const pool = new Set(others.filter((o) => o.id !== candidate.id).flatMap((o) => [...weightedIds(o, taxonomy).keys()]));
  return [...weightedIds(candidate, taxonomy).keys()]
    .filter((id) => pool.has(id))
    .map((id) => taxonomy.get(id)?.name_nl ?? id);
}

function ingredientReuse(candidate: Recipe, selected: Recipe[], taxonomy: Map<string, TaxonomyEntry>): number {
  const own = weightedIds(candidate, taxonomy);
  let denom = 0;
  for (const w of own.values()) denom += w;
  if (denom === 0) return 0;
  const pool = new Set(selected.flatMap((s) => [...weightedIds(s, taxonomy).keys()]));
  let overlap = 0;
  for (const [id, w] of own) if (pool.has(id)) overlap += w;
  return overlap / denom; // no package bonus: no verified package hints in the catalogue
}

const member = (hit: boolean) => (hit ? 1 : 0.5);

function preference(r: Recipe, p: Profile): number {
  return (
    0.3 * member(p.preferred_cuisines.includes(r.cuisine)) +
    0.3 * member(r.protein_tags.some((t) => p.preferred_proteins.includes(t))) +
    0.25 * member(r.base_tags.some((t) => p.preferred_bases.includes(t))) +
    0.15 * member(r.spice_level === p.spice_preference)
  );
}

function simplicity(r: Recipe, p: Profile): number {
  const vessel = r.vessel_count === null ? 0.5 : r.vessel_count === 1 ? 1 : 0;
  return 0.7 * vessel + 0.3 * (p.preferred_methods.includes(r.method) ? 1 : 0.5);
}

function variety(r: Recipe, context: Recipe[]): number {
  const others = context.filter((c) => c.id !== r.id);
  const cuisine = others.some((c) => c.cuisine === r.cuisine) ? 0 : 1;
  const base = r.base_tags.length === 0 ? 0.5 : others.some((c) => c.base_tags.some((b) => r.base_tags.includes(b))) ? 0 : 1;
  return 0.6 * cuisine + 0.4 * base;
}

export function scoreRecipe(r: Recipe, ctx: EngineContext, rc: RankingContext): number {
  const w = rc.selected.length
    ? { reuse: 0.5, pref: 0.25, simple: 0.15, variety: 0.1 }
    : { reuse: 0, pref: 0.5, simple: 0.3, variety: 0.2 };
  return (
    w.reuse * ingredientReuse(r, rc.selected, ctx.taxonomy) +
    w.pref * preference(r, ctx.profile) +
    w.simple * simplicity(r, ctx.profile) +
    w.variety * variety(r, rc.varietyContext)
  );
}

export function rankCandidates(pool: Recipe[], ctx: EngineContext, rc: RankingContext): RankedRecipe[] {
  return pool
    .map((recipe) => ({ recipe, score: scoreRecipe(recipe, ctx, rc), hash: seededHash(rc.seed, recipe.id) }))
    .sort((a, b) => b.score - a.score || a.hash - b.hash || a.recipe.id.localeCompare(b.recipe.id));
}

/** Pick the best recipe from `pool`, preferring IDs outside `avoid`. */
function pickBest(pool: Recipe[], avoid: Set<string>, ctx: EngineContext, rc: RankingContext): Recipe | undefined {
  const fresh = pool.filter((r) => !avoid.has(r.id));
  return rankCandidates(fresh.length ? fresh : pool, ctx, rc)[0]?.recipe;
}

/**
 * Rebuild the candidates of the slots listed in `rebuild`, keeping every other slot unchanged.
 * Allocates one card per slot before second cards when supply is limited.
 */
export function allocate(
  slots: Slot[],
  rebuild: Set<number>,
  ctx: EngineContext,
  seed: number,
  avoid: Set<string> = new Set(),
): Slot[] {
  const next = slots.map((s) => ({ ...s, candidate_ids: rebuild.has(slots.indexOf(s)) ? [] : [...s.candidate_ids] }));
  const reserved = new Set(next.flatMap((s) => s.candidate_ids));
  const selected = next.filter((s) => s.selected_id).map((s) => ctx.recipes.get(s.selected_id!)!).filter(Boolean);
  const varietyContext = [...selected, ...next.flatMap((s) => s.candidate_ids.map((id) => ctx.recipes.get(id)!))];
  const supply = () => ctx.list.filter((r) => isEligible(r, ctx.profile) && !reserved.has(r.id));
  const order = [...rebuild].sort((a, b) => a - b);
  const enough = supply().length >= order.length * 2;
  const passes = enough ? [order.flatMap((i) => [i, i])] : [order, order];
  for (const pass of passes) {
    for (const i of pass) {
      const slot = next[i]!;
      if (slot.candidate_ids.length >= 2) continue;
      const pick = pickBest(supply(), avoid, ctx, { selected, varietyContext, seed });
      if (!pick) continue;
      slot.candidate_ids.push(pick.id);
      reserved.add(pick.id);
      varietyContext.push(pick);
    }
  }
  return next;
}
