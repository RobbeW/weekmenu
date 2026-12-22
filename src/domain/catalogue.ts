import type { Catalogue, IngredientLine, Recipe, Result, TaxonomyEntry } from './types';

export interface ValidationError {
  path: string;
  message: string;
}

const METHODS = ['one_pot', 'wok', 'traybake', 'oven', 'airfryer', 'other'];
const UNITS = ['g', 'kg', 'ml', 'l', 'piece', 'clove', 'bunch', 'can', 'pack', 'tsp', 'tbsp', 'handful', 'knifepoint', 'cm', 'pinch', 'sprig', 'unknown'];
const BASES = ['as_sold', 'drained', 'dry', 'prepared', 'unspecified'];
const KINDS = ['exact', 'range', 'to_taste', 'unspecified'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRational = (v: unknown) =>
  isObj(v) && Number.isSafeInteger(v.n) && Number.isSafeInteger(v.d) && (v.n as number) >= 0 && (v.d as number) > 0;

function validateLine(line: unknown, path: string, errors: ValidationError[], taxonomy: Map<string, TaxonomyEntry>) {
  if (!isObj(line)) return void errors.push({ path, message: 'ingredient line must be an object' });
  const l = line as unknown as IngredientLine;
  if (typeof l.ingredient_id !== 'string' || !taxonomy.has(l.ingredient_id))
    errors.push({ path: `${path}.ingredient_id`, message: 'unresolved ingredient identity' });
  if (!KINDS.includes(l.amount_kind)) errors.push({ path: `${path}.amount_kind`, message: 'invalid amount_kind' });
  if (!UNITS.includes(l.unit)) errors.push({ path: `${path}.unit`, message: 'invalid unit' });
  if (!BASES.includes(l.basis)) errors.push({ path: `${path}.basis`, message: 'invalid basis' });
  if (l.include_in_groceries !== undefined && typeof l.include_in_groceries !== 'boolean')
    errors.push({ path: `${path}.include_in_groceries`, message: 'expected a boolean' });
  if (l.amount_kind === 'exact' && (!isRational(l.amount) || l.amount!.n === 0 || l.amount_max !== null))
    errors.push({ path, message: 'exact requires a positive amount and null amount_max' });
  if (l.amount_kind === 'range') {
    const ok = isRational(l.amount) && isRational(l.amount_max) && l.amount!.n > 0 &&
      l.amount!.n * l.amount_max!.d <= l.amount_max!.n * l.amount!.d;
    if (!ok) errors.push({ path, message: 'range requires 0 < amount <= amount_max' });
  }
  if ((l.amount_kind === 'to_taste' || l.amount_kind === 'unspecified') && (l.amount !== null || l.amount_max !== null))
    errors.push({ path, message: 'to_taste/unspecified must have null amounts' });
}

function validateRecipe(r: unknown, path: string, errors: ValidationError[], taxonomy: Map<string, TaxonomyEntry>) {
  if (!isObj(r)) return void errors.push({ path, message: 'recipe must be an object' });
  const rec = r as unknown as Recipe;
  if (typeof rec.id !== 'string' || !/^[a-z0-9_]+$/.test(rec.id)) errors.push({ path: `${path}.id`, message: 'id must be lower_snake_case' });
  if (typeof rec.title_nl !== 'string' || !rec.title_nl) errors.push({ path: `${path}.title_nl`, message: 'title required' });
  if (rec.diet !== 'vegetarian' && rec.diet !== 'vegan') errors.push({ path: `${path}.diet`, message: 'diet must be vegetarian or vegan' });
  if (!METHODS.includes(rec.method)) errors.push({ path: `${path}.method`, message: 'invalid method' });
  if (!Number.isInteger(rec.base_servings) || rec.base_servings < 1) errors.push({ path: `${path}.base_servings`, message: 'invalid base_servings' });
  if (!Number.isInteger(rec.revision) || rec.revision < 1) errors.push({ path: `${path}.revision`, message: 'invalid revision' });
  if (rec.provenance?.rights_status !== 'approved') errors.push({ path: `${path}.provenance`, message: 'rights not approved' });
  if (rec.provenance?.source_type === 'personal_adaptation' && rec.provenance.usage_scope !== 'personal')
    errors.push({ path: `${path}.provenance`, message: 'personal adaptations require personal scope' });
  if (rec.provenance?.source_type === 'adaptation' && (!rec.provenance.source_url || !rec.provenance.author))
    errors.push({ path: `${path}.provenance`, message: 'adaptations must credit an author and source URL' });
  if (rec.instruction_mode === 'inline' && (!Array.isArray(rec.instructions_nl) || rec.instructions_nl.length === 0))
    errors.push({ path: `${path}.instructions_nl`, message: 'inline instructions must be nonempty' });
  if (rec.instruction_mode === 'source_link_only' && (!rec.provenance?.source_url || rec.instructions_nl.length > 0))
    errors.push({ path: `${path}.instructions_nl`, message: 'source_link_only needs a source URL and no inline steps' });
  if (rec.provenance?.source_url && !/^https:\/\//.test(rec.provenance.source_url))
    errors.push({ path: `${path}.provenance.source_url`, message: 'source URL must be https' });
  if (!Array.isArray(rec.ingredients) || rec.ingredients.length === 0)
    errors.push({ path: `${path}.ingredients`, message: 'at least one ingredient' });
  else rec.ingredients.forEach((l, i) => validateLine(l, `${path}.ingredients[${i}]`, errors, taxonomy));
}

export function validateCatalogue(input: unknown, taxonomy: TaxonomyEntry[]): Result<Catalogue, ValidationError[]> {
  const errors: ValidationError[] = [];
  const tax = new Map(taxonomy.map((t) => [t.id, t]));
  if (!isObj(input)) return { ok: false, error: [{ path: '$', message: 'catalogue must be an object' }] };
  if (input.schema_version !== 1) errors.push({ path: '$.schema_version', message: 'unsupported schema_version' });
  if (typeof input.catalogue_version !== 'string') errors.push({ path: '$.catalogue_version', message: 'required' });
  if (!Array.isArray(input.recipes)) return { ok: false, error: [...errors, { path: '$.recipes', message: 'required' }] };
  const seen = new Set<string>();
  input.recipes.forEach((r, i) => {
    validateRecipe(r, `$.recipes[${i}]`, errors, tax);
    const id = isObj(r) ? r.id : undefined;
    if (typeof id === 'string') {
      if (seen.has(id)) errors.push({ path: `$.recipes[${i}].id`, message: 'duplicate id' });
      seen.add(id);
    }
  });
  return errors.length ? { ok: false, error: errors } : { ok: true, value: input as unknown as Catalogue };
}

export function indexCatalogue(catalogue: Catalogue): Map<string, Recipe> {
  return new Map(catalogue.recipes.map((r) => [r.id, r]));
}
