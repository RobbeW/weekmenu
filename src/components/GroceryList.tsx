import { Check, Copy, Share } from 'lucide-react';
import { formatQuantity, GROUPS, rowLabel, type GroceryRow } from '../domain/groceries';

interface Props {
  idPrefix: string;
  rows: GroceryRow[];
  excluded: string[];
  selectedCount: number;
  meals: { title: string; servings: number }[];
  shareSupported: boolean;
  manualText: string | null;
  onToggle: (key: string) => void;
  onShare: () => void;
  onCopy: () => void;
}

export function GroceryList(p: Props) {
  const complete = p.selectedCount === 3;
  const ex = new Set(p.excluded);
  const needed = p.rows.filter((r) => !ex.has(r.key));
  const intro =
    p.selectedCount === 0
      ? 'Kies drie gerechten om je boodschappenlijst samen te stellen.'
      : complete
        ? 'Alle ingrediënten voor je drie gerechten.'
        : 'Je lijst groeit mee met je keuzes.';
  const allInHouse = complete && p.rows.length > 0 && needed.length === 0;

  return (
    <div className="grocery">
      <p className="grocery__intro">{intro}</p>
      {p.meals.length > 0 && (
        <ul className="grocery__meals" aria-label="Gekozen gerechten">
          {p.meals.map((m) => (
            <li key={m.title}>
              <span>{m.title}</span>
              <span className="grocery__servings">{m.servings} porties</span>
            </li>
          ))}
        </ul>
      )}
      {GROUPS.map((g) => {
        const rows = p.rows.filter((r) => r.group === g.id);
        if (!rows.length) return null;
        const headingId = `${p.idPrefix}-${g.id}`;
        return (
          <section key={g.id} className="grocery__group" aria-labelledby={headingId}>
            <h3 id={headingId} className="grocery__group-title">{g.label}</h3>
            <ul className="grocery__rows">
              {rows.map((r) => {
                const inHouse = ex.has(r.key);
                return (
                  <li key={r.key} className={`grocery-row${inHouse ? ' is-in-house' : ''}`}>
                    <button
                      type="button"
                      className="grocery-row__toggle"
                      aria-pressed={inHouse}
                      onClick={() => p.onToggle(r.key)}
                    >
                      <span className="grocery-row__box" aria-hidden="true">
                        {inHouse && <Check size={14} strokeWidth={3} />}
                      </span>
                      <span className="grocery-row__name">{rowLabel(r)}</span>
                      <span className="grocery-row__qty">{inHouse ? 'In huis' : formatQuantity(r)}</span>
                      <span className="visually-hidden">{inHouse ? ', staat op in huis. Zet terug op de lijst.' : ', markeer als in huis.'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {allInHouse && <p className="grocery__note">Alle ingrediënten zijn al in huis.</p>}
      <div className="grocery__actions">
        {p.shareSupported && (
          <button type="button" className="btn btn--primary" disabled={!complete || allInHouse} onClick={p.onShare}>
            <Share size={18} aria-hidden="true" />
            Deel boodschappenlijst
          </button>
        )}
        <button
          type="button"
          className={`btn ${p.shareSupported ? 'btn--secondary' : 'btn--primary'}`}
          disabled={!complete || allInHouse}
          onClick={p.onCopy}
        >
          <Copy size={18} aria-hidden="true" />
          Kopieer lijst
        </button>
        {!complete && (
          <p className="grocery__hint">Nog {3 - p.selectedCount} {3 - p.selectedCount === 1 ? 'gerecht' : 'gerechten'} kiezen om te delen.</p>
        )}
        {complete && p.shareSupported && !allInHouse && <p className="grocery__hint">Kies Notities in het deelmenu van je iPhone.</p>}
      </div>
      {p.manualText !== null && (
        <div className="grocery__manual">
          <label htmlFor={`${p.idPrefix}-manual`}>Kopiëren lukte niet. Selecteer de tekst en kopieer ze zelf:</label>
          <textarea id={`${p.idPrefix}-manual`} readOnly rows={8} value={p.manualText} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
    </div>
  );
}
