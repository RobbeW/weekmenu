export type ShareResult =
  | { kind: 'shared' } // handed to the share sheet; not proof a note was created
  | { kind: 'cancelled' }
  | { kind: 'unavailable' }
  | { kind: 'failed' };

export type CopyResult = { kind: 'copied' } | { kind: 'manual' };

export function canNativeShare(text: string, title = 'Boodschappenlijst'): boolean {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (!nav?.share || !window.isSecureContext) return false;
  try {
    return nav.canShare ? nav.canShare({ title, text }) : true;
  } catch {
    return false;
  }
}

/** Call directly from a click handler so user activation is not lost. */
export async function shareText(text: string, title: string): Promise<ShareResult> {
  if (!canNativeShare(text, title)) return { kind: 'unavailable' };
  try {
    await navigator.share({ title, text });
    return { kind: 'shared' };
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError' ? { kind: 'cancelled' } : { kind: 'failed' };
  }
}

export async function copyText(text: string): Promise<CopyResult> {
  try {
    if (!navigator.clipboard?.writeText || !window.isSecureContext) return { kind: 'manual' };
    await navigator.clipboard.writeText(text);
    return { kind: 'copied' };
  } catch {
    return { kind: 'manual' };
  }
}

export function shareGroceries(text: string): Promise<ShareResult> {
  return shareText(text, 'Boodschappenlijst');
}

export function copyGroceries(text: string): Promise<CopyResult> {
  return copyText(text);
}
