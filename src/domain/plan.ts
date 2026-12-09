// Reducer and derived selectors (engine: state_machine).
import { aggregateGroceries, type GroceryRow, type SelectedRecipe } from './groceries';
import { allocate, type EngineContext } from './recommend';
import type { DomainError, PlanAction, PlanState, Result, Slot, SlotId } from './types';

export const SLOT_IDS: SlotId[] = ['meal_1', 'meal_2', 'meal_3'];

const err = (code: DomainError['code'], message_nl: string): Result<PlanState, DomainError> => ({
  ok: false,
  error: { code, message_nl },
});

const emptySlot = (slot_id: SlotId): Slot => ({
  slot_id,
  candidate_ids: [],
  selected_id: null,
  selected_servings: null,
  selected_recipe_revision: null,
});

function unselectedIndexes(slots: Slot[], except?: number): Set<number> {
  return new Set(slots.map((s, i) => (!s.selected_id && i !== except ? i : -1)).filter((i) => i >= 0));
}

export function initializePlan(ctx: EngineContext, catalogueVersion: string, seed: number, avoid: Set<string> = new Set()): PlanState {
  const slots = allocate(SLOT_IDS.map(emptySlot), new Set([0, 1, 2]), ctx, seed, avoid) as PlanState['slots'];
  return { state_version: 1, catalogue_version: catalogueVersion, seed, slots, excluded_grocery_keys: [], dismissed_ids: [] };
}

export function selectedRecipes(state: PlanState, ctx: EngineContext): SelectedRecipe[] {
  return state.slots
    .filter((s) => s.selected_id && ctx.recipes.has(s.selected_id))
    .map((s) => ({ recipe: ctx.recipes.get(s.selected_id!)!, servings: s.selected_servings ?? ctx.profile.default_servings }));
}

export function groceryRows(state: PlanState, ctx: EngineContext): GroceryRow[] {
  return aggregateGroceries(selectedRecipes(state, ctx), ctx.taxonomy);
}

/** Excluded keys are always a subset of the current grocery rows. */
function prune(state: PlanState, ctx: EngineContext): PlanState {
  const keys = new Set(groceryRows(state, ctx).map((r) => r.key));
  return { ...state, excluded_grocery_keys: state.excluded_grocery_keys.filter((k) => keys.has(k)) };
}

export function reducePlan(state: PlanState, action: PlanAction, ctx: EngineContext): Result<PlanState, DomainError> {
  const index = 'slot_id' in action ? SLOT_IDS.indexOf(action.slot_id) : -1;
  const slot = index >= 0 ? state.slots[index] : undefined;
  const withSlots = (slots: Slot[]): PlanState => ({ ...state, slots: slots as PlanState['slots'] });

  switch (action.type) {
    case 'SELECT': {
      if (!slot) return err('unknown_recipe', 'Onbekend gerecht.');
      const recipe = ctx.recipes.get(action.recipe_id);
      if (!recipe) return err('unknown_recipe', 'Dit gerecht bestaat niet meer.');
      if (!slot.candidate_ids.includes(recipe.id)) return err('not_a_candidate', 'Dit gerecht hoort niet bij deze maaltijd.');
      const servings = action.servings ?? ctx.profile.default_servings;
      if (!ctx.profile.serving_options.includes(servings)) return err('invalid_servings', 'Kies 2, 4, 6 of 8 porties.');
      const slots = state.slots.map((s, i) =>
        i === index ? { ...s, selected_id: recipe.id, selected_servings: servings, selected_recipe_revision: recipe.revision } : s,
      );
      return { ok: true, value: prune(withSlots(allocate(slots, unselectedIndexes(slots), ctx, state.seed)), ctx) };
    }
    case 'DESELECT': {
      if (!slot?.selected_id) return { ok: true, value: state };
      const slots = state.slots.map((s, i) =>
        i === index ? { ...s, selected_id: null, selected_servings: null, selected_recipe_revision: null } : s,
      );
      // Keep the cards the user is looking at; re-rank the other open slots.
      return { ok: true, value: prune(withSlots(allocate(slots, unselectedIndexes(slots, index), ctx, state.seed)), ctx) };
    }
    case 'CHANGE_SERVINGS': {
      if (!slot?.selected_id) return err('slot_selected', 'Kies eerst een gerecht.');
      if (!ctx.profile.serving_options.includes(action.servings)) return err('invalid_servings', 'Kies 2, 4, 6 of 8 porties.');
      const slots = state.slots.map((s, i) => (i === index ? { ...s, selected_servings: action.servings } : s));
      return { ok: true, value: prune(withSlots(slots), ctx) };
    }
    case 'REFRESH_SLOT': {
      if (!slot) return err('unknown_recipe', 'Onbekende maaltijd.');
      if (slot.selected_id) return err('slot_selected', 'Een gekozen gerecht wordt niet vervangen.');
      const before = [...slot.candidate_ids].sort().join();
      const avoid = new Set([...slot.candidate_ids, ...state.dismissed_ids]);
      const slots = allocate(state.slots, new Set([index]), ctx, state.seed, avoid);
      if ([...slots[index]!.candidate_ids].sort().join() === before)
        return err('no_alternatives', 'Er zijn geen andere gerechten meer voor deze maaltijd.');
      return { ok: true, value: { ...withSlots(slots), dismissed_ids: [...new Set([...state.dismissed_ids, ...slot.candidate_ids])] } };
    }
    case 'RESET_WEEK': {
      const anySelected = state.slots.some((s) => s.selected_id);
      if (anySelected && !action.confirmed) return err('confirmation_required', 'Bevestig eerst dat je opnieuw wilt beginnen.');
      const prior = new Set(state.slots.flatMap((s) => s.candidate_ids));
      return { ok: true, value: initializePlan(ctx, state.catalogue_version, state.seed + 1, prior) };
    }
    case 'TOGGLE_IN_HOUSE': {
      const keys = new Set(groceryRows(state, ctx).map((r) => r.key));
      if (!keys.has(action.grocery_key)) return err('unknown_grocery_key', 'Dit ingrediënt staat niet meer op je lijst.');
      const ex = state.excluded_grocery_keys;
      return {
        ok: true,
        value: {
          ...state,
          excluded_grocery_keys: ex.includes(action.grocery_key) ? ex.filter((k) => k !== action.grocery_key) : [...ex, action.grocery_key],
        },
      };
    }
  }
}

export function checkInvariants(state: PlanState): string[] {
  const problems: string[] = [];
  if (state.slots.length !== 3) problems.push('exactly three slots');
  const all = state.slots.flatMap((s) => s.candidate_ids);
  if (new Set(all).size !== all.length) problems.push('duplicate visible candidate');
  for (const s of state.slots) {
    if (s.selected_id && !s.candidate_ids.includes(s.selected_id)) problems.push(`${s.slot_id} selection not a candidate`);
    if (s.candidate_ids.length > 2) problems.push(`${s.slot_id} has more than two candidates`);
  }
  return problems;
}
