import { Check, Sprout } from 'lucide-react';
import type { Recipe, TaxonomyEntry } from '../domain/types';
import { DishArt } from './DishArt';
import { joinNl, metaLine } from './labels';

interface Props {
  priority: 'high' | 'auto';
  recipe: Recipe;
  selected: boolean;
  shared: string[];
  taxonomy: Map<string, TaxonomyEntry>;
  onToggle: () => void;
  onDetails: (trigger: HTMLButtonElement) => void;
}

export function RecipeCard({ recipe, selected, shared, taxonomy, onToggle, onDetails, priority }: Props) {
  const titleId = `title-${recipe.id}`;
  return (
    <article className={`card${selected ? ' is-selected' : ''}`} aria-labelledby={titleId}>
      <div className="card__media">
        <DishArt recipe={recipe} taxonomy={taxonomy} cardPriority={priority} />
        {selected && (
          <span className="card__badge">
            <Check size={14} strokeWidth={3} aria-hidden="true" />
            Gekozen
          </span>
        )}
      </div>
      <div className="card__body">
        <h3 id={titleId} className="card__title">{recipe.title_nl}</h3>
        <p className="card__meta">{metaLine(recipe)}</p>
        {shared.length > 0 && (
          <p className="card__match">
            <Sprout size={14} aria-hidden="true" />
            <span>Deelt {joinNl(shared)}</span>
          </p>
        )}
      </div>
      <div className="card__actions">
        <button type="button" className="btn btn--ghost btn--sm" onClick={(e) => onDetails(e.currentTarget)}>
          Bekijk recept<span className="visually-hidden">: {recipe.title_nl}</span>
        </button>
        <button
          type="button"
          className={`btn btn--sm ${selected ? 'btn--pressed' : 'btn--secondary'}`}
          aria-pressed={selected}
          onClick={onToggle}
        >
          {selected && <Check size={16} strokeWidth={3} aria-hidden="true" />}
          {selected ? 'Gekozen' : 'Kies'}
          <span className="visually-hidden">: {recipe.title_nl}</span>
        </button>
      </div>
    </article>
  );
}
