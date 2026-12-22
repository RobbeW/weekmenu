import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Toast } from './Toast';

interface Props {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  variant?: 'sheet' | 'alert';
  role?: 'dialog' | 'alertdialog';
  closeLabel?: string;
  toast?: string;
  children: ReactNode;
}

/**
 * Native <dialog> with showModal(): the page behind becomes inert, Escape closes,
 * and the browser returns focus to the control that opened it.
 */
export function Sheet({ open, onClose, labelledBy, variant = 'sheet', role = 'dialog', closeLabel = 'Sluiten', toast = '', children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement as HTMLElement | null;
      d.showModal();
      // The scrollable panel would otherwise take initial focus; start on a real control instead.
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && d.open) {
      d.close();
      returnTo.current?.focus();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`dialog dialog--${variant}`}
      aria-labelledby={labelledBy}
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // click on the backdrop
      }}
    >
      {/* Outside the scrolling panel, so it stays in reach at the end of a long recipe. */}
      {variant === 'sheet' && (
        <button type="button" className="btn btn--icon dialog__close" onClick={onClose} aria-label={closeLabel} data-autofocus>
          <X size={20} aria-hidden="true" />
        </button>
      )}
      <div className="dialog__panel">{children}</div>
      <Toast message={toast} />
    </dialog>
  );
}
