import { useEffect, useRef } from 'react';

/**
 * Fallback when the clipboard is refused. Each failed attempt (a new `attempt` value) moves focus
 * to the selected text, so it scrolls into view and its label is announced.
 */
export function ManualCopy({ label, text, attempt }: { label: string; text: string; attempt: unknown }) {
  const box = useRef<HTMLLabelElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: 'nearest' });
  }, [attempt]);
  return (
    <label ref={box} className="manual-copy">
      {label}
      <textarea ref={field} readOnly rows={8} value={text} onFocus={(e) => e.currentTarget.select()} />
    </label>
  );
}
