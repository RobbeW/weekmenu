// Contracts from meal_planner_engine.yaml (section `contracts`).

export interface Rational {
  n: number;
  d: number;
}

export type Unit =
  | 'g' | 'kg' | 'ml' | 'l' | 'piece' | 'clove' | 'bunch' | 'can' | 'pack' | 'tsp' | 'tbsp'
  | 'handful' | 'knifepoint' | 'cm' | 'pinch' | 'sprig' | 'unknown';
export type Basis = 'as_sold' | 'drained' | 'dry' | 'prepared' | 'unspecified';
export type AmountKind = 'exact' | 'range' | 'to_taste' | 'unspecified';
export type GroupId = 'produce' | 'chilled' | 'dry' | 'spices_sauces' | 'other';
export type Method = 'one_pot' | 'wok' | 'traybake' | 'oven' | 'airfryer' | 'other';

export interface IngredientLine {
  ingredient_id: string;
  display_name_nl: string;
  amount_kind: AmountKind;
  amount: Rational | null;
  amount_max: Rational | null;
  unit: Unit;
  basis: Basis;
  required: boolean;
  include_in_groceries?: boolean;
  package: null;
  preparation_note: string | null;
}

export interface Recipe {
  id: string;
  revision: number;
  title_nl: string;
  diet: 'vegetarian' | 'vegan';
  cuisine: string;
  method: Method;
  vessel_count: number | null;
  difficulty: 'easy' | 'moderate' | 'unknown';
  base_servings: number;
  total_minutes: number | null;
  active_minutes: number | null;
  protein_tags: string[];
  base_tags: string[];
  spice_level: 'mild' | 'moderate' | 'spicy' | 'unknown';
  seasoning_tip?: string;
  salt_tip?: string;
  reheatable: boolean | null;
  freezer_friendly: boolean | null;
  ingredients: IngredientLine[];
  instructions_nl: string[];
  instruction_mode: 'inline' | 'source_link_only';
  image: { local_path: string | null; alt_nl: string; licence: string; attribution: string | null } | null;
  provenance: {
    source_type: 'owned' | 'licensed' | 'link_only' | 'adaptation' | 'personal_adaptation';
    source_url: string | null;
    author: string | null;
    rights_status: 'approved' | 'pending' | 'rejected';
    usage_scope?: 'personal';
    quantity_reviewed_at?: string;
  };
}

export interface Catalogue {
  schema_version: number;
  catalogue_version: string;
  demo?: boolean;
  recipes: Recipe[];
}

export interface TaxonomyEntry {
  id: string;
  name_nl: string;
  group: GroupId;
  match_weight: 0 | 1 | 2 | 3;
  color?: string;
}

export interface Profile {
  default_servings: number;
  serving_options: number[];
  preferred_methods: string[];
  preferred_cuisines: string[];
  preferred_proteins: string[];
  preferred_bases: string[];
  spice_preference: string;
}

export type SlotId = 'meal_1' | 'meal_2' | 'meal_3';

export interface Slot {
  slot_id: SlotId;
  candidate_ids: string[];
  selected_id: string | null;
  selected_servings: number | null;
  selected_recipe_revision: number | null;
}

export interface PlanState {
  state_version: 1;
  catalogue_version: string;
  seed: number;
  slots: [Slot, Slot, Slot];
  excluded_grocery_keys: string[];
  /** IDs shown before the last refresh; used to avoid repeating them. Not part of the spec's persisted fields but harmless. */
  dismissed_ids: string[];
}

export type PlanAction =
  | { type: 'SELECT'; slot_id: SlotId; recipe_id: string; servings?: number }
  | { type: 'DESELECT'; slot_id: SlotId }
  | { type: 'CHANGE_SERVINGS'; slot_id: SlotId; servings: number }
  | { type: 'REFRESH_SLOT'; slot_id: SlotId }
  | { type: 'RESET_WEEK'; confirmed: boolean }
  | { type: 'TOGGLE_IN_HOUSE'; grocery_key: string };

export type DomainErrorCode =
  | 'unknown_recipe'
  | 'not_a_candidate'
  | 'invalid_servings'
  | 'slot_selected'
  | 'no_alternatives'
  | 'confirmation_required'
  | 'unknown_grocery_key';

export interface DomainError {
  code: DomainErrorCode;
  message_nl: string;
}

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
