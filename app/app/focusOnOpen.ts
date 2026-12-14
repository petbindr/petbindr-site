// Where focus goes when an editor opens in place of the button that opened it
// (list 81 O3, axe pass). Pressing Enter on "Add a Medication" or on a weight's
// Edit button removed that button, and focus fell back to the page itself: a
// keyboard or screen-reader user started over at the top. The editor takes the
// focus instead, as a whole (not its first field, so a phone shows no keyboard
// until a field is tapped); Tab then goes to its first field. A field with
// autoFocus, or a tap somewhere else first, keeps its own focus.
import { useEffect, useRef } from "react";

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

/** For the editor's outer element: `ref={useFocusOnOpen<HTMLFormElement>(open)}`.
 *  `open`: the editor is showing (a component that is only drawn while open: true). */
export function useFocusOnOpen<T extends HTMLElement>(open = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    // After the browser has dropped the removed button's focus
    const id = requestAnimationFrame(() => focusIfLost(ref.current, document));
    return () => cancelAnimationFrame(id);
  }, [open]);
  return ref;
}
