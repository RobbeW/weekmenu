import type { Recipe, TaxonomyEntry } from '../domain/types';
import { useState } from 'react';

// Vite fingerprints these generated images and resolves the Pages subpath.
const dishes = import.meta.glob<string>('../dishes/**/*.webp', { eager: true, import: 'default' });
// Account for the 4:3 cover crop on narrow screens and the desktop sidebar.
const cardSizes = '(min-width: 1200px) 380px, (min-width: 1024px) calc(50vw - 236px), calc(56.25vw - 38px)';

// Neutral placeholder for recipes without a usable image.
const SPOTS = [
  { x: 128, y: 74, r: 20 },
  { x: 98, y: 96, r: 17 },
  { x: 156, y: 100, r: 16 },
  { x: 112, y: 62, r: 12 },
  { x: 144, y: 60, r: 11 },
  { x: 130, y: 112, r: 12 },
];

interface Props {
  recipe: Recipe;
  taxonomy: Map<string, TaxonomyEntry>;
  cardPriority?: 'high' | 'auto';
}

export function DishArt({ recipe, taxonomy, cardPriority }: Props) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const photo = dishes[`../dishes/${recipe.id}.webp`];
  const small = dishes[`../dishes/420/${recipe.id}.webp`];
  const large = dishes[`../dishes/840/${recipe.id}.webp`];
  if (cardPriority && small && large && failedPath !== small && failedPath !== photo) {
    return <img className="dish-art" alt={recipe.title_nl} fetchPriority={cardPriority}
      sizes={cardSizes} srcSet={`${small} 420w, ${large} 840w`} src={small}
      onError={() => setFailedPath(small)} />;
  }
  if (photo && photo !== failedPath) {
    return <img className="dish-art" src={photo} alt={recipe.title_nl} onError={() => setFailedPath(photo)} />;
  }
  const path = photo ? undefined : recipe.image?.local_path;
  if (path && path !== failedPath && /^recipe-images\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(path)) {
    return <img className="dish-art" src={`${import.meta.env.BASE_URL}${path}`} alt={recipe.image?.alt_nl ?? ''} onError={() => setFailedPath(path)} />;
  }
  const colors = recipe.ingredients.map((l) => taxonomy.get(l.ingredient_id)?.color).filter((c): c is string => !!c);
  return (
    <svg className="dish-art" viewBox="0 0 256 192" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="256" height="192" fill="var(--surface-mid)" />
      <ellipse cx="128" cy="96" rx="86" ry="70" fill="var(--surface)" stroke="var(--border)" strokeWidth="2" />
      <ellipse cx="128" cy="90" rx="62" ry="48" fill="var(--surface-low)" />
      {SPOTS.slice(0, colors.length).map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={colors[i]} stroke="rgb(25 28 26 / 0.12)" strokeWidth="1.5" />
      ))}
    </svg>
  );
}
