import { formatQuantity, GROUPS, rowLabel, type GroceryRow } from './groceries';
import { recipeIngredients } from './recipe';
import type { Recipe, TaxonomyEntry } from './types';

/** Deterministic plain text for Notes (engine: export_pipeline.format). */
export function serializeGroceries(rows: GroceryRow[], excluded: string[]): string {
  const skip = new Set(excluded);
  const parts: string[] = ['Boodschappenlijst'];
  for (const group of GROUPS) {
    const lines = rows.filter((r) => r.group === group.id && !skip.has(r.key));
    if (!lines.length) continue;
    parts.push('', group.label);
    for (const r of lines) {
      const qty = formatQuantity(r);
      parts.push(r.amount === null ? `${rowLabel(r)} (${qty.toLowerCase()})` : `${qty} ${rowLabel(r)}`);
    }
  }
  return parts.join('\n');
}

/** Plain text that pastes cleanly into Notes and native share targets. */
export function serializeRecipe(recipe: Recipe, servings: number, taxonomy: Map<string, TaxonomyEntry>): string {
  const parts = [recipe.title_nl, `${servings} ${servings === 1 ? 'portie' : 'porties'}`];
  if (recipe.total_minutes !== null) parts.push(`${recipe.total_minutes} min totaal`);
  else if (recipe.active_minutes !== null) parts.push(`${recipe.active_minutes} min bereiden`);

  parts.push('', 'Ingrediënten');
  for (const { name, quantity, optional, note } of recipeIngredients(recipe, servings, taxonomy)) {
    const details = [optional ? 'optioneel' : null, note].filter(Boolean).join(' · ');
    parts.push(`• ${quantity} — ${name}${details ? ` (${details})` : ''}`);
  }

  if (recipe.instructions_nl.length) {
    parts.push('', 'Bereiding');
    if (recipe.seasoning_tip) parts.push(`Extra pit · ${recipe.seasoning_tip}`);
    if (recipe.salt_tip) parts.push(`Peper en zout · ${recipe.salt_tip}`);
    recipe.instructions_nl.forEach((step, index) => parts.push(`${index + 1}. ${step}`));
  }
  const { author, source_url } = recipe.provenance;
  if (author || source_url) {
    parts.push('', author ? `Bron: ${author}` : 'Bron');
    if (source_url) parts.push(source_url);
  }
  return parts.join('\n');
}
