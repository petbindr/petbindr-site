// Where focus goes when an editor opens in place of the button that opened it
// (list 81 O3, axe pass). Pressing Enter on "Add a Medication" or on a weight's
// Edit button removed that button, and focus fell back to the page itself: a
// keyboard or screen-reader user started over at the top. The editor takes the
// focus instead, as a whole (not its first field, so a phone shows no keyboard
// until a field is tapped); Tab then goes to its first field. A field with
// autoFocus, or a tap somewhere else first, keeps its own focus.
// After Save or Cancel the focus goes back to the button that opened the editor
// (list 82): the editor is gone by then, so focus had fallen to the page again.
import { useCallback, useEffect, useRef } from "react";

/** What `focusIfLost` reads of the document */
export type FocusDoc = { activeElement: Element | null; body: Element | null };
/** What `focusIfLost` needs of the editor */
export type Focusable = { hasAttribute(name: string): boolean; setAttribute(name: string, value: string): void; focus(): void };

/** Focuses `editor` when nothing else has focus. True when it did. */
export function focusIfLost(editor: Focusable | null, doc: FocusDoc): boolean {
  if (!editor) return false;
  if (doc.activeElement && doc.activeElement !== doc.body) return false;
  // Focusable from code only: not an extra Tab stop
  if (!editor.hasAttribute("tabindex")) editor.setAttribute("tabindex", "-1");
  editor.focus();
  return true;
}

// The way back. The opening button is usually removed while its editor is open
// and drawn anew afterwards, so it is remembered by what it says and which one
// of those it was (every weight has its own "Edit")

export type Button = {
  isConnected: boolean; textContent: string | null;
  getAttribute(name: string): string | null; closest(selector: string): unknown; focus(): void;
};
export type Opener = { el: Button; key: string; index: number };
type Buttons = { querySelectorAll(selector: "button"): ArrayLike<Button> };

/** `data-focus-key` for a button whose words change on Save ("Add Notes" becomes "Edit Notes") */
const keyOf = (b: Button) => b.getAttribute("data-focus-key") || b.getAttribute("aria-label") || (b.textContent || "").trim();

export function describe(el: Button, doc: Buttons): Opener {
  const key = keyOf(el);
  const same = Array.from(doc.querySelectorAll("button")).filter((b) => keyOf(b) === key);
  return { el, key, index: Math.max(0, same.indexOf(el)) };
}

/** The opener to keep when an editor opens. A list that shows again after one of
 *  its rows was edited was last clicked in that row's editor (its Save, now gone):
 *  it keeps the button that opened the list itself. */
export function nextOpener(kept: Opener | null, last: (Opener & { inEditor: boolean }) | null): Opener | null {
  if (kept && last && last.inEditor && !last.el.isConnected) return kept;
  return last;
}

/** Focuses the opener if focus was lost, or sits on an editor around it (the
 *  contact list, which took focus as a whole). False when there's no such button
 *  now: a tap elsewhere keeps its focus, and the caller can try again later. */
export function focusBack(opener: Opener, doc: Buttons & { activeElement: unknown; body: unknown }): boolean {
  const same = Array.from(doc.querySelectorAll("button")).filter((b) => keyOf(b) === opener.key);
  // a deleted row: the neighbour's button
  const target = opener.el.isConnected ? opener.el : same[Math.min(opener.index, same.length - 1)];
  if (!target) return false;
  const active = doc.activeElement as { contains?(node: unknown): boolean } | null;
  if (active && active !== doc.body && !active.contains?.(target)) return false;
  target.focus();
  return true;
}

// The last button pressed: a click also covers Enter and Space, and Safari
// doesn't focus a button that is clicked
let lastClicked: (Opener & { inEditor: boolean }) | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.("button");
    if (el) lastClicked = { ...describe(el, document), inEditor: !!el.closest("[data-editor]") };
  }, true);
}

/** For the editor's outer element: `ref={useFocusOnOpen<HTMLFormElement>(open)}`.
 *  `open`: the editor is showing (a component that is only drawn while open: true). */
export function useFocusOnOpen<T extends HTMLElement>(open = true) {
  const ref = useRef<T>(null);
  const opener = useRef<Opener | null>(null);
  // A return that found focus on something else (a tap elsewhere) is dropped: a
  // later try, on unmount, would pull focus from where the person went (c-3, fl82)
  const declined = useRef(false);
  // Two frames: an editor opening in this one's place takes the focus first
  const goBack = useCallback((editor: HTMLElement | null) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      // still drawn: not closed (React runs effects twice in development)
      if (editor?.isConnected || !opener.current || declined.current) return;
      if (focusBack(opener.current, document)) opener.current = null;
      else if (document.activeElement && document.activeElement !== document.body) declined.current = true;
    }));
  }, []);
  useEffect(() => {
    if (!open) return;
    const editor = ref.current;
    declined.current = false;
    opener.current = nextOpener(opener.current, lastClicked);
    editor?.setAttribute("data-editor", "");
    // After the browser has dropped the removed button's focus
    const id = requestAnimationFrame(() => focusIfLost(ref.current, document));
    return () => { cancelAnimationFrame(id); goBack(editor); };
  }, [open, goBack]);
  // A sent visit report stays up until its Close: back to the button from there
  useEffect(() => () => goBack(null), [goBack]);
  return ref;
}
