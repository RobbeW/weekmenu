import { RefreshCw, ShoppingBasket } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GroceryList } from '../components/GroceryList';
import { MealSlot } from '../components/MealSlot';
import { RecipeDialog } from '../components/RecipeDialog';
import { Sheet } from '../components/Sheet';
import { serializeGroceries } from '../domain/export';
import { groceryRows, reducePlan, SLOT_IDS } from '../domain/plan';
import { sharedIngredients } from '../domain/recommend';
import type { PlanAction, PlanState, Recipe } from '../domain/types';
import { canNativeShare, copyGroceries, shareGroceries } from '../platform/share';
import { browserStorage, loadPlan, savePlan } from '../platform/storage';
import { buildEngine } from './engine';

const LOADER_MS = 450;
const { ctx, catalogue, demoRecipeIds } = buildEngine();
const storage = browserStorage();
const initial = loadPlan(storage, ctx, catalogue.catalogue_version, 1);

export function App() {
  const [plan, setPlan] = useState<PlanState>(initial.state);
  const [notice, setNotice] = useState<string | null>(initial.notice);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState<boolean[]>([false, false, false]);
  const [detail, setDetail] = useState<{ slot: number; id: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [groceryOpen, setGroceryOpen] = useState(false);
  const [manualText, setManualText] = useState<string | null>(null);
  const planRef = useRef(plan);
  planRef.current = plan;

  // Persist after each committed change; never block the UI on it.
  const firstSave = useRef(true);
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    if (!savePlan(storage, plan) && storage) setNotice('Je keuzes konden niet bewaard worden. Ze blijven tot je de pagina sluit.');
  }, [plan]);

  const toastTimer = useRef<number>(0);
  const say = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4000);
  }, []);

  const dispatch = useCallback(
    (action: PlanAction): boolean => {
      const r = reducePlan(planRef.current, action, ctx);
      if (!r.ok) {
        say(r.error.message_nl);
        return false;
      }
      planRef.current = r.value;
      setPlan(r.value);
      setManualText(null);
      return true;
    },
    [say],
  );

  // Loader per slot with "latest wins": a refresh requested during a transition waits, intermediate ones are dropped.
  const pending = useRef<(PlanAction | null)[]>([null, null, null]);
  const running = useRef<boolean[]>([false, false, false]);
  const runWithLoader = useCallback(
    (slots: number[], action: PlanAction) => {
      if (slots.some((i) => running.current[i])) {
        slots.forEach((i) => (pending.current[i] = action));
        return;
      }
      if (!dispatch(action)) return; // data changes at once; the loader only covers it
      slots.forEach((i) => (running.current[i] = true));
      setBusy((b) => b.map((v, i) => (slots.includes(i) ? true : v)));
      window.setTimeout(() => {
        slots.forEach((i) => (running.current[i] = false));
        setBusy((b) => b.map((v, i) => (slots.includes(i) ? false : v)));
        const next = slots.map((i) => pending.current[i]).find(Boolean);
        slots.forEach((i) => (pending.current[i] = null));
        if (next) runWithLoader(slots, next);
      }, LOADER_MS);
    },
    [dispatch],
  );

  const selected = useMemo(
    () => plan.slots.map((s) => (s.selected_id ? ctx.recipes.get(s.selected_id) ?? null : null)),
    [plan],
  );
  const selectedCount = selected.filter(Boolean).length;
  const showsDemo = plan.slots.some((slot) => slot.candidate_ids.some((id) => demoRecipeIds.has(id)));
  const rows = useMemo(() => groceryRows(plan, ctx), [plan]);
  const exportText = useMemo(() => serializeGroceries(rows, plan.excluded_grocery_keys), [rows, plan.excluded_grocery_keys]);
  const shareSupported = canNativeShare(exportText);
  const meals = plan.slots.flatMap((s) =>
    s.selected_id ? [{ title: ctx.recipes.get(s.selected_id)!.title_nl, servings: s.selected_servings ?? 4 }] : [],
  );

  const sharedFor = useCallback(
    (recipe: Recipe, slotIndex: number) =>
      sharedIngredients(recipe, selected.filter((r, i): r is Recipe => !!r && i !== slotIndex), ctx.taxonomy),
    [selected],
  );

  const toggle = (slotIndex: number, recipeId: string) => {
    const slot = plan.slots[slotIndex]!;
    dispatch(
      slot.selected_id === recipeId
        ? { type: 'DESELECT', slot_id: slot.slot_id }
        : { type: 'SELECT', slot_id: slot.slot_id, recipe_id: recipeId },
    );
  };

  const newSuggestions = () => {
    if (plan.slots.some((s) => s.selected_id)) setConfirmOpen(true);
    else runWithLoader([0, 1, 2], { type: 'RESET_WEEK', confirmed: false });
  };

  const onShare = async () => {
    const r = await shareGroceries(exportText);
    if (r.kind === 'shared') say('Lijst doorgegeven aan het deelmenu.');
    else if (r.kind === 'cancelled') say('Delen geannuleerd. Je lijst blijft bewaard.');
    else await onCopy();
  };
  const onCopy = async () => {
    const r = await copyGroceries(exportText);
    if (r.kind === 'copied') {
      setManualText(null);
      say('Boodschappenlijst gekopieerd');
    } else setManualText(exportText);
  };

  const detailRecipe = detail ? ctx.recipes.get(detail.id) ?? null : null;
  const detailSlot = detail ? plan.slots[detail.slot]! : null;

  const groceryProps = {
    rows,
    excluded: plan.excluded_grocery_keys,
    selectedCount,
    meals,
    shareSupported,
    manualText,
    onToggle: (key: string) => dispatch({ type: 'TOGGLE_IN_HOUSE', grocery_key: key }),
    onShare,
    onCopy,
  };

  return (
    <>
      <a className="skip-link" href="#main">Naar de gerechten</a>
      <header className="topbar">
        <div className="topbar__inner">
          <div>
            <h1 className="topbar__title">Weekmenu</h1>
            <p className="topbar__subtitle">3 gerechten · 2 personen</p>
          </div>
          <button type="button" className="btn btn--ghost" onClick={newSuggestions}>
            <RefreshCw size={18} aria-hidden="true" />
            Nieuwe suggesties
          </button>
        </div>
        <div className="topbar__inner topbar__progress">
          <p className="progress__label" aria-live="polite">{selectedCount} van 3 gekozen</p>
          <div className="progress" aria-hidden="true">
            <span className={`progress__fill progress__fill--${selectedCount % 2 ? 'odd' : 'even'}`} style={{ transform: `scaleX(${selectedCount / 3})` }} />
          </div>
        </div>
      </header>

      {notice && (
        <div className="notice" role="status">
          <p>{notice}</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setNotice(null)}>Oké</button>
        </div>
      )}

      <main id="main" className="layout">
        <div className="planner">
          {plan.slots.map((slot, i) => (
            <MealSlot
              key={slot.slot_id}
              index={i}
              slot={slot}
              recipes={ctx.recipes}
              taxonomy={ctx.taxonomy}
              sharedFor={sharedFor}
              busy={busy[i]!}
              onToggle={(id) => toggle(i, id)}
              onDetails={(id) => setDetail({ slot: i, id })}
              onRefresh={() => runWithLoader([i], { type: 'REFRESH_SLOT', slot_id: SLOT_IDS[i]! })}
            />
          ))}
          {showsDemo && (
            <p className="demo-note">Bij illustratieve demorecepten zijn de hoeveelheden en bereidingen niet getest.</p>
          )}
        </div>
        <aside className="sidebar" aria-labelledby="sidebar-title">
          <div className="sidebar__panel">
            <h2 id="sidebar-title" className="sidebar__title">Boodschappenlijst</h2>
            <GroceryList idPrefix="side" {...groceryProps} />
          </div>
        </aside>
      </main>

      <div className="bottombar">
        <p className="bottombar__status">
          {selectedCount === 3 ? 'Je weekmenu is klaar' : `Nog ${3 - selectedCount} ${3 - selectedCount === 1 ? 'gerecht' : 'gerechten'} kiezen`}
        </p>
        <button type="button" className="btn btn--primary" disabled={selectedCount === 0} onClick={() => setGroceryOpen(true)}>
          <ShoppingBasket size={18} aria-hidden="true" />
          Bekijk boodschappenlijst
        </button>
      </div>

      <Sheet open={groceryOpen} onClose={() => setGroceryOpen(false)} labelledBy="sheet-grocery-title">
        <div className="sheet-body">
          <h2 id="sheet-grocery-title" className="sheet-title">Boodschappenlijst</h2>
          <p className="sheet-subtitle">{selectedCount} {selectedCount === 1 ? 'gerecht' : 'gerechten'} · Colruyt</p>
          <GroceryList idPrefix="sheet" {...groceryProps} />
        </div>
      </Sheet>

      <RecipeDialog
        open={!!detail}
        recipe={detailRecipe}
        slotIndex={detail?.slot ?? 0}
        isSelected={!!detailSlot && detailSlot.selected_id === detail?.id}
        committedServings={detailSlot && detailSlot.selected_id === detail?.id ? detailSlot.selected_servings : null}
        shared={detailRecipe && detail ? sharedFor(detailRecipe, detail.slot) : []}
        taxonomy={ctx.taxonomy}
        profile={ctx.profile}
        onClose={() => setDetail(null)}
        onSelect={(servings) => {
          if (detail && dispatch({ type: 'SELECT', slot_id: SLOT_IDS[detail.slot]!, recipe_id: detail.id, servings })) setDetail(null);
        }}
        onSaveServings={(servings) => {
          if (detail && dispatch({ type: 'CHANGE_SERVINGS', slot_id: SLOT_IDS[detail.slot]!, servings })) say('Porties bewaard');
        }}
      />

      <Sheet open={confirmOpen} onClose={() => setConfirmOpen(false)} labelledBy="confirm-title" variant="alert" role="alertdialog">
        <div className="confirm">
          <h2 id="confirm-title" className="confirm__title">Nieuwe suggesties?</h2>
          <p>Je huidige keuzes gaan verloren.</p>
          <div className="confirm__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setConfirmOpen(false)} data-autofocus>Annuleren</button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setConfirmOpen(false);
                runWithLoader([0, 1, 2], { type: 'RESET_WEEK', confirmed: true });
              }}
            >
              Vernieuwen
            </button>
          </div>
        </div>
      </Sheet>

      <div className="toast-region" role="status" aria-live="polite">
        {toast && <p className="toast">{toast}</p>}
      </div>
    </>
  );
}
