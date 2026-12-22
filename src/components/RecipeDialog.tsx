import { Check, Clock, CookingPot, Copy, Download, Minus, Plus, Share, Sprout, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { serializeRecipe } from '../domain/export';
import { recipeIngredients } from '../domain/recipe';
import type { Profile, Recipe, TaxonomyEntry } from '../domain/types';
import { canNativeShare, copyText, shareText } from '../platform/share';
import { DishArt } from './DishArt';
import { ManualCopy } from './ManualCopy';
import { dietLabel, joinNl, metaLine, slotTitle, timeLabel } from './labels';
import { Sheet } from './Sheet';

interface Props {
  open: boolean;
  recipe: Recipe | null;
  slotIndex: number;
  isSelected: boolean;
  committedServings: number | null;
  shared: string[];
  taxonomy: Map<string, TaxonomyEntry>;
  profile: Profile;
  toast: string;
  onClose: () => void;
  onSelect: (servings: number) => void;
  onSaveServings: (servings: number) => void;
}

export function RecipeDialog(p: Props) {
  const [draft, setDraft] = useState(p.profile.default_servings);
  const [feedback, setFeedback] = useState('');
  const [manual, setManual] = useState(0); // failed copy attempts; 0 hides the text field
  // A fresh draft every time the dialog opens; closing discards it.
  useEffect(() => {
    if (p.open) {
      setDraft(p.committedServings ?? p.profile.default_servings);
      setFeedback('');
      setManual(0);
    }
  }, [p.open, p.recipe?.id, p.committedServings, p.profile.default_servings]);

  const r = p.recipe;
  const photoCredit = r?.image?.local_path ? [r.image.attribution, r.image.licence].filter(Boolean).join(' · ') : '';
  const time = r ? timeLabel(r) : null;
  const options = p.profile.serving_options;
  const min = options[0]!;
  const max = options[options.length - 1]!;
  const step = (dir: 1 | -1) => setDraft((d) => Math.min(max, Math.max(min, d + dir * 2)));
  const lines = r ? recipeIngredients(r, draft, p.taxonomy) : [];
  const text = r ? serializeRecipe(r, draft, p.taxonomy) : '';
  const fileName = r ? `${r.title_nl.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'recept'}.txt` : '';
  const changed = p.isSelected && draft !== p.committedServings;

  return (
    <Sheet open={p.open} onClose={p.onClose} labelledBy="recipe-title" toast={p.toast}>
      {r && (
        <div className="recipe">
          <div className="recipe__hero">
            <DishArt recipe={r} taxonomy={p.taxonomy} />
          </div>
          <div className="recipe__content">
            <p className="recipe__eyebrow">{slotTitle(p.slotIndex)} · {dietLabel(r)}</p>
            <h2 id="recipe-title" className="recipe__title">{r.title_nl}</h2>
            <p className="recipe__meta">
              <CookingPot size={16} aria-hidden="true" /> {metaLine(r).split(' · ')[0]}
              {time && <><Clock size={16} aria-hidden="true" /> {time}</>}
            </p>

            {/* aria-disabled instead of disabled: the pressed button keeps keyboard focus at a limit. */}
            <div className="servings" role="group" aria-labelledby="servings-label">
              <span id="servings-label" className="servings__label">
                <Users size={16} aria-hidden="true" /> Porties
              </span>
              <button type="button" className="btn btn--icon btn--outline" onClick={() => step(-1)} aria-disabled={draft <= min} aria-label="Minder porties">
                <Minus size={18} aria-hidden="true" />
              </button>
              <output className="servings__value" aria-live="polite">{draft}</output>
              <button type="button" className="btn btn--icon btn--outline" onClick={() => step(1)} aria-disabled={draft >= max} aria-label="Meer porties">
                <Plus size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="recipe__actions">
              <div className="recipe__action-buttons">
                {canNativeShare(text, r.title_nl) && <button type="button" className="btn btn--outline" onClick={async () => {
                  const result = await shareText(text, r.title_nl);
                  if (result.kind === 'cancelled') return;
                  setFeedback(result.kind === 'shared' ? 'Recept doorgegeven aan het deelmenu.' : 'Delen is niet gelukt. Je kunt het recept kopiëren.');
                }}><Share size={16} aria-hidden="true" />Deel recept</button>}
                <button type="button" className="btn btn--outline" onClick={async () => {
                  const result = await copyText(text);
                  setManual((n) => (result.kind === 'manual' ? n + 1 : 0));
                  setFeedback(result.kind === 'copied' ? 'Recept gekopieerd.' : '');
                }}><Copy size={16} aria-hidden="true" />Kopieer recept</button>
                <a className="btn btn--outline recipe__download" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} download={fileName}>
                  <Download size={16} aria-hidden="true" />Download tekst
                </a>
              </div>
              <p className="recipe__note" role="status">{feedback}</p>
              {manual > 0 && <ManualCopy label="Kopiëren lukte niet. Selecteer de tekst en kopieer ze zelf:" text={text} attempt={manual} />}
            </div>

            {p.shared.length > 0 && (
              <p className="recipe__shared">
                <Sprout size={16} aria-hidden="true" />
                <span><strong>Ook in je andere gerechten:</strong> {joinNl(p.shared)}</span>
              </p>
            )}

            <h3 className="recipe__section">Ingrediënten</h3>
            <ul className="recipe__ingredients">
              {lines.map((l, i) => (
                <li key={i}>
                  <span>{l.name}{l.optional && ' (optioneel)'}{l.note && <span className="recipe__ingredient-note">{l.note}</span>}</span>
                  <span className="recipe__qty">{l.quantity}</span>
                </li>
              ))}
            </ul>

            {r.instruction_mode === 'inline' && r.instructions_nl.length > 0 && <>
              <h3 className="recipe__section">Bereiding</h3>
              {(r.seasoning_tip || r.salt_tip) && <div className="recipe__shared recipe__tips">
                {r.seasoning_tip && <p><strong>Extra pit</strong> · {r.seasoning_tip}</p>}
                {r.salt_tip && <p><strong>Peper en zout</strong> · {r.salt_tip}</p>}
              </div>}
              <ol className="recipe__steps">
                {r.instructions_nl.map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            </>}
            {r.provenance.source_url && (
              <p>
                <a className="recipe__source" href={r.provenance.source_url} target="_blank" rel="noopener noreferrer">Bekijk origineel recept</a>
              </p>
            )}
            {r.provenance.author && <p className="recipe__note">Recept: {r.provenance.author}</p>}
            {photoCredit && <p className="recipe__note">Foto: {photoCredit}</p>}
          </div>
          <div className="recipe__footer">
            {p.isSelected ? (
              <>
                <span className="recipe__chosen">
                  <Check size={18} strokeWidth={3} aria-hidden="true" /> Gerecht gekozen
                </span>
                <button type="button" className="btn btn--primary" aria-disabled={!changed} onClick={() => changed && p.onSaveServings(draft)}>
                  Bewaar porties
                </button>
              </>
            ) : (
              <button type="button" className="btn btn--primary btn--block" onClick={() => p.onSelect(draft)}>
                Kies dit gerecht
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
