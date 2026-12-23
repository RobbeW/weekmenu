import { CheckCircle2, RefreshCw } from 'lucide-react';
import type { Recipe, Slot, TaxonomyEntry } from '../domain/types';
import { slotTitle } from './labels';
import { RecipeCard } from './RecipeCard';

interface Props {
  index: number;
  slot: Slot;
  recipes: Map<string, Recipe>;
  taxonomy: Map<string, TaxonomyEntry>;
  sharedFor: (recipe: Recipe, slotIndex: number) => string[];
  onToggle: (recipeId: string) => void;
  onDetails: (recipeId: string, trigger: HTMLButtonElement) => void;
  onRefresh: () => void;
}

export function MealSlot({ index, slot, recipes, taxonomy, sharedFor, onToggle, onDetails, onRefresh }: Props) {
  const headingId = `slot-${index + 1}-title`;
  const chosen = !!slot.selected_id;
  const cards = slot.candidate_ids.map((id) => recipes.get(id)).filter((r): r is Recipe => !!r);
  return (
    <section className="slot" aria-labelledby={headingId}>
      <div className="slot__head">
        <div className="slot__titles">
          <h2 id={headingId} className="slot__title">{slotTitle(index)}</h2>
          {chosen ? (
            <span className="slot__status slot__status--done">
              <CheckCircle2 size={16} aria-hidden="true" />
              Gekozen
            </span>
          ) : (
            <span className="slot__status">Nog te kiezen</span>
          )}
        </div>
        {!chosen && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onRefresh}>
            <RefreshCw size={16} aria-hidden="true" />
            Andere<span className="visually-hidden"> gerechten voor {slotTitle(index)}</span>
          </button>
        )}
      </div>
      <div className="slot__body">
        <div className="slot__grid">
          {cards.map((r) => (
            <RecipeCard
              priority={index === 0 ? 'high' : 'auto'}
              key={r.id}
              recipe={r}
              selected={slot.selected_id === r.id}
              shared={sharedFor(r, index)}
              taxonomy={taxonomy}
              onToggle={() => onToggle(r.id)}
              onDetails={(t) => onDetails(r.id, t)}
            />
          ))}
          {cards.length < 2 && (
            <div className="card card--empty">
              <p>Geen ander gerecht beschikbaar voor deze maaltijd.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
