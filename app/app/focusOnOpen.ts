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
/** The card (or page) the opener sat in */
export type Area = Focusable & { isConnected: boolean; querySelectorAll(selector: "button"): ArrayLike<Button>; contains?(node: unknown): boolean };
export type Opener = { el: Button; key: string; index: number; area: Area | null };
type Buttons = { querySelectorAll(selector: "button"): ArrayLike<Button>; querySelector?(selector: "main"): unknown };

/** `data-focus-key` for a button whose words change on Save ("Add Notes" becomes "Edit Notes") */
const keyOf = (b: Button) => b.getAttribute("data-focus-key") || b.getAttribute("aria-label") || (b.textContent || "").trim();

export function describe(el: Button, doc: Buttons): Opener {
  const key = keyOf(el);
  const area = (el.closest("section, [role=dialog], main") as Area | null) || null;
  const same = Array.from((area || doc).querySelectorAll("button")).filter((b) => keyOf(b) === key);
  return { el, key, index: Math.max(0, same.indexOf(el)), area };
}

/** The opener to keep when an editor opens. A list that shows again after one of
 *  its rows was edited was last clicked in that row's editor (its Save, now gone):
 *  it keeps the button that opened the list itself. */
export function nextOpener(kept: Opener | null, last: (Opener & { inEditor: boolean }) | null): Opener | null {
  if (kept && last && last.inEditor && !last.el.isConnected) return kept;
  return last;
}

/** Gives focus back after an editor closes, only to the button that opened it
 *  (itself, or drawn anew in its card; a deleted row's neighbour in that card),
 *  else to the card, else to the page's main part. Never to a button elsewhere
 *  that happens to say the same (review fl85 c-8).
 *  "button": done. "default": the card or page took it, try again later.
 *  false: nothing to do, or a tap elsewhere keeps its focus. */
export function focusBack(opener: Opener, doc: Buttons & { activeElement: unknown; body: unknown }): "button" | "default" | false {
  const area = opener.area?.isConnected ? opener.area : null;
  const same = Array.from((area || doc).querySelectorAll("button")).filter((b) => keyOf(b) === opener.key);
  // Its card gone too: the index was counted in that card, not on the page, so no
  // button elsewhere is it (review fl87 c-1); only an opener outside any card
  // (index counted on the whole page) looks there
  const target = opener.el.isConnected ? opener.el
    : area ? same[Math.min(opener.index, same.length - 1)]
    : opener.area ? undefined : same[opener.index];
  const fallback = target ? null : area || (doc.querySelector?.("main") as Area | null) || null;
  const to = target || fallback;
  if (!to) return false;
  const active = doc.activeElement as { contains?(node: unknown): boolean } | null;
  if (active && active !== doc.body && !active.contains?.(to)) return false;
  if (fallback && !fallback.hasAttribute("tabindex")) fallback.setAttribute("tabindex", "-1");
  to.focus();
  return target ? "button" : "default";
}

// The last button pressed: a click also covers Enter and Space, and Safari
// doesn't focus a button that is clicked. Each click gets a sequence number and an
// editor takes the newest click nobody took yet when it mounts, however late its code
// loads (EditRecord's dynamic import on a slow first visit: review fl87 c-2)
type Click = Opener & { inEditor: boolean; seq: number };
/** The click if no editor took it yet, or if this editor took it itself (`mine`: React
 *  runs an effect twice in development, and the second run must find the same opener:
 *  review fl88 A-1), else null */
export const unusedClick = <T extends { seq: number }>(click: T | null, taken: number, mine = 0): T | null =>
  click && (click.seq > taken || click.seq === mine) ? click : null;

/** The clicks, numbered. A click is open for the editor it opens until its action is
 *  done: two frames after it (React has drawn and mounted what it opened by then), or,
 *  when an editor's code is still loading then (`hold`, from the loading placeholder),
 *  two frames after the last load ends. A click that opened nothing (a tab, a toggle,
 *  Remove) then ends, so an editor mounting later without a click of its own (a
 *  re-keyed parent, an open from code) doesn't take it (review fl88 A-2).
 *  `later`: runs a function after the frames (two animation frames in the browser). */
export function clickMarks<O>(later: (fn: () => void) => void) {
  type C = O & { seq: number };
  let last: C | null = null, seq = 0, taken = 0, holds = 0, waiting = 0;
  const done = (n: number) => {
    if (holds > 0) waiting = Math.max(waiting, n);
    else taken = Math.max(taken, n);
  };
  return {
    /** A button was clicked */
    click(opener: O) { const n = ++seq; last = { ...opener, seq: n }; later(() => done(n)); },
    /** What an editor mounting now takes: the newest click still open (or the one it took) */
    take(mine: { current: number }): C | null {
      const click = unusedClick(last, taken, mine.current);
      if (click) { mine.current = click.seq; taken = Math.max(taken, click.seq); }
      return click;
    },
    /** An editor's code is loading; returns the call for when it has loaded */
    hold(): () => void {
      holds++;
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        if (--holds === 0 && waiting) { const n = waiting; waiting = 0; later(() => done(n)); }
      };
    },
  };
}
const twoFrames = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));
const marks = clickMarks<Opener & { inEditor: boolean }>(twoFrames);
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.("button");
    if (el) marks.click({ ...describe(el, document), inEditor: !!el.closest("[data-editor]") });
  }, true);
}
/** For an editor's loading placeholder (`dynamic(..., { loading })`): the click that
 *  opened it stays open until the editor has loaded and mounted (review fl88 A-2) */
export function useClickHold() {
  useEffect(() => marks.hold(), []);
}

/** For the editor's outer element: `ref={useFocusOnOpen<HTMLFormElement>(open)}`.
 *  `open`: the editor is showing (a component that is only drawn while open: true). */
export function useFocusOnOpen<T extends HTMLElement>(open = true) {
  const ref = useRef<T>(null);
  const opener = useRef<Opener | null>(null);
  // A return that found focus on something else (a tap elsewhere) is dropped: a
  // later try, on unmount, would pull focus from where the person went (c-3, fl82)
  const declined = useRef(false);
  // The click this editor took (sequence number)
  const took = useRef(0);
  // Two frames: an editor opening in this one's place takes the focus first
  const goBack = useCallback((editor: HTMLElement | null) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      // still drawn: not closed (React runs effects twice in development)
      if (editor?.isConnected || !opener.current || declined.current) return;
      const went = focusBack(opener.current, document);
      if (went === "button") opener.current = null;
      else if (went === false && document.activeElement && document.activeElement !== document.body) declined.current = true;
    }));
  }, []);
  useEffect(() => {
    if (!open) return;
    const editor = ref.current;
    declined.current = false;
    opener.current = nextOpener(opener.current, marks.take(took));
    editor?.setAttribute("data-editor", "");
    // After the browser has dropped the removed button's focus
    const id = requestAnimationFrame(() => focusIfLost(ref.current, document));
    return () => { cancelAnimationFrame(id); goBack(editor); };
  }, [open, goBack]);
  // A sent visit report stays up until its Close: back to the button from there
  useEffect(() => () => goBack(null), [goBack]);
  return ref;
}
