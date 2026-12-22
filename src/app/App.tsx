import { RefreshCw, ShoppingBasket } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GroceryList } from '../components/GroceryList';
import { MealSlot } from '../components/MealSlot';
import { RecipeDialog } from '../components/RecipeDialog';
import { Sheet } from '../components/Sheet';
import { Toast } from '../components/Toast';
import { joinNl, slotTitle } from '../components/labels';
import { serializeGroceries } from '../domain/export';
import { groceryRows, reducePlan, SLOT_IDS } from '../domain/plan';
import { sharedIngredients } from '../domain/recommend';
import type { PlanAction, PlanState, Recipe } from '../domain/types';
import { canNativeShare, copyGroceries, shareGroceries } from '../platform/share';
import { browserStorage, loadPlan, savePlan } from '../platform/storage';
import { buildEngine } from './engine';

const { ctx, catalogue } = buildEngine();
const storage = browserStorage();
const initial = loadPlan(storage, ctx, catalogue.catalogue_version, 1);

/** A modal dialog makes the page behind it inert, so its messages have to appear inside the dialog. */
type ToastHost = 'page' | 'recipe' | 'grocery';

export function App() {
  const [plan, setPlan] = useState<PlanState>(initial.state);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { setNotice(initial.notice); }, []);
  const [toast, setToast] = useState<{ text: string; host: ToastHost }>({ text: '', host: 'page' });
  const [announcement, setAnnouncement] = useState({ text: '', id: 0 });
  const [detail, setDetail] = useState<{ slot: number; id: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [groceryOpen, setGroceryOpen] = useState(false);
  // A new object per failed attempt, so a repeated attempt moves focus to the text again.
  const [manualCopy, setManualCopy] = useState<{ text: string } | null>(null);
  const toastHost = useRef<ToastHost>('page');
  toastHost.current = detail ? 'recipe' : groceryOpen ? 'grocery' : 'page';
  const toastFor = (host: ToastHost) => (toast.host === host ? toast.text : '');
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
    setToast({ text: msg, host: toastHost.current });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast({ text: '', host: 'page' }), 4000);
  }, []);

  // Dishes change in place; tell screen readers. The short wait lets a closing dialog release the page first.
  const announceTimer = useRef<number>(0);
  const announce = useCallback((text: string) => {
    window.clearTimeout(announceTimer.current);
    announceTimer.current = window.setTimeout(() => setAnnouncement((a) => ({ text, id: a.id + 1 })), 100);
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
      setManualCopy(null);
      return true;
    },
    [say],
  );

  const selected = useMemo(
    () => plan.slots.map((s) => (s.selected_id ? ctx.recipes.get(s.selected_id) ?? null : null)),
    [plan],
  );
  const selectedCount = selected.filter(Boolean).length;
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

  const resetWeek = (confirmed: boolean) => {
    if (dispatch({ type: 'RESET_WEEK', confirmed })) announce('Nieuwe suggesties voor alle gerechten.');
  };
  const refreshSlot = (i: number) => {
    if (!dispatch({ type: 'REFRESH_SLOT', slot_id: SLOT_IDS[i]! })) return;
    const titles = planRef.current.slots[i]!.candidate_ids.map((id) => ctx.recipes.get(id)?.title_nl).filter((t): t is string => !!t);
    announce(`${slotTitle(i)}: ${joinNl(titles)}.`);
  };

  const newSuggestions = () => {
    if (plan.slots.some((s) => s.selected_id)) setConfirmOpen(true);
    else resetWeek(false);
  };

  const dismissNotice = () => {
    setNotice(null);
    // The button disappears with the notice; continue at the first dish.
    document.querySelector<HTMLElement>('#main button')?.focus();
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
      setManualCopy(null);
      say('Boodschappenlijst gekopieerd');
    } else setManualCopy({ text: exportText });
  };

  const detailRecipe = detail ? ctx.recipes.get(detail.id) ?? null : null;
  const detailSlot = detail ? plan.slots[detail.slot]! : null;

  const groceryProps = {
    rows,
    excluded: plan.excluded_grocery_keys,
    selectedCount,
    meals,
    shareSupported,
    manualCopy,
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
            <span className="progress__fill" style={{ transform: `scaleX(${selectedCount / 3})` }} />
          </div>
        </div>
      </header>

      <div role="status" aria-live="polite" className="visually-hidden">{notice}</div>
      <div role="status" aria-live="polite" className="visually-hidden">
        {announcement.text && <span key={announcement.id}>{announcement.text}</span>}
      </div>
      {notice && (
        <div className="notice">
          <p>{notice}</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={dismissNotice}>Oké</button>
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
              onToggle={(id) => toggle(i, id)}
              onDetails={(id) => setDetail({ slot: i, id })}
              onRefresh={() => refreshSlot(i)}
            />
          ))}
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

      <Sheet open={groceryOpen} onClose={() => setGroceryOpen(false)} labelledBy="sheet-grocery-title" toast={toastFor('grocery')}>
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
        toast={toastFor('recipe')}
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
                resetWeek(true);
              }}
            >
              Vernieuwen
            </button>
          </div>
        </div>
      </Sheet>

      <Toast message={toastFor('page')} />
    </>
  );
}
