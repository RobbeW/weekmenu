import type { Recipe } from '../domain/types';

const METHOD: Record<Recipe['method'], string> = {
  one_pot: 'Eén pot',
  wok: 'Wok',
  traybake: 'Bakplaat',
  oven: 'Oven',
  airfryer: 'Airfryer',
  other: 'Anders',
};

export const dietLabel = (r: Recipe) => (r.diet === 'vegan' ? 'Vegan' : 'Vegetarisch');

export function timeLabel(r: Recipe): string | null {
  if (r.total_minutes != null) return `${r.total_minutes} min`;
  return r.active_minutes == null ? null : `${r.active_minutes} min bereiden`;
}

export function metaLine(r: Recipe): string {
  return [METHOD[r.method], timeLabel(r), dietLabel(r)].filter(Boolean).join(' · ');
}

export function joinNl(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
}

export const slotTitle = (i: number) => `Gerecht ${i + 1}`;
