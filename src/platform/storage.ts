import { currentGroceryKey } from '../domain/groceries';
import { initializePlan, SLOT_IDS } from '../domain/plan';
import { allocate, isEligible, type EngineContext } from '../domain/recommend';
import type { PlanState, Slot } from '../domain/types';

export const STORAGE_KEY = 'weekmenu.plan.v1';

export interface StorageAdapter {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export function browserStorage(): StorageAdapter | null {
  try {
    const s = window.localStorage;
    const probe = '__weekmenu_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return { get: (k) => s.getItem(k), set: (k, v) => s.setItem(k, v) };
  } catch {
    return null;
  }
}

export interface LoadResult {
  state: PlanState;
  notice: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function looksLikePlan(v: unknown): v is PlanState {
  if (!isObj(v) || v.state_version !== 1 || !Number.isSafeInteger(v.seed) || !Array.isArray(v.slots) || v.slots.length !== 3) return false;
  if (!Array.isArray(v.excluded_grocery_keys) || !v.excluded_grocery_keys.every((k) => typeof k === 'string')) return false;
  return v.slots.every(
    (s, i) =>
      isObj(s) &&
      s.slot_id === SLOT_IDS[i] &&
      Array.isArray(s.candidate_ids) &&
      s.candidate_ids.every((c) => typeof c === 'string') &&
      (s.selected_id === null || typeof s.selected_id === 'string'),
  );
}

export function loadPlan(adapter: StorageAdapter | null, ctx: EngineContext, catalogueVersion: string, seed: number): LoadResult {
  if (!adapter) return { state: initializePlan(ctx, catalogueVersion, seed), notice: 'Je keuzes worden niet bewaard in deze browser.' };
  let raw: string | null = null;
  try {
    raw = adapter.get(STORAGE_KEY);
  } catch {
    return { state: initializePlan(ctx, catalogueVersion, seed), notice: 'Je keuzes worden niet bewaard in deze browser.' };
  }
  if (!raw) return { state: initializePlan(ctx, catalogueVersion, seed), notice: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!looksLikePlan(parsed))
    return { state: initializePlan(ctx, catalogueVersion, seed), notice: 'Je bewaarde weekmenu was beschadigd en is opnieuw gestart.' };

  // Migration: keep selections whose ID and revision still match; clear only affected slots.
  let cleared = 0;
  const seen = new Set<string>();
  const slots: Slot[] = parsed.slots.map((s) => {
    const recipe = s.selected_id ? ctx.recipes.get(s.selected_id) : undefined;
    const validSelection = !!recipe && recipe.revision === s.selected_recipe_revision && ctx.profile.serving_options.includes(s.selected_servings ?? -1);
    if (s.selected_id && !validSelection) cleared++;
    const candidates = s.candidate_ids.filter((id) => {
      const r = ctx.recipes.get(id);
      const ok = !!r && isEligible(r, ctx.profile) && !seen.has(id) && (validSelection || id !== s.selected_id);
      if (ok) seen.add(id);
      return ok;
    });
    return validSelection
      ? { ...s, candidate_ids: candidates.includes(s.selected_id!) ? candidates : [s.selected_id!, ...candidates].slice(0, 2) }
      : { ...s, candidate_ids: candidates, selected_id: null, selected_servings: null, selected_recipe_revision: null };
  });
  const refill = new Set(slots.map((s, i) => (!s.selected_id && s.candidate_ids.length < 2 ? i : -1)).filter((i) => i >= 0));
  const state: PlanState = {
    ...parsed,
    catalogue_version: catalogueVersion,
    excluded_grocery_keys: [...new Set(parsed.excluded_grocery_keys.map(currentGroceryKey))],
    dismissed_ids: Array.isArray(parsed.dismissed_ids) ? parsed.dismissed_ids : [],
    slots: (refill.size ? allocate(slots, refill, ctx, parsed.seed) : slots) as PlanState['slots'],
  };
  return {
    state,
    notice: cleared ? 'Een gekozen gerecht is gewijzigd of verdwenen. Kies voor die maaltijd opnieuw.' : null,
  };
}

export function savePlan(adapter: StorageAdapter | null, state: PlanState): boolean {
  if (!adapter) return false;
  try {
    adapter.set(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
