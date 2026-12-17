// An editor that opens in place of the button that opened it takes the focus
// the button lost (focusOnOpen.ts, list 81 O3 axe pass): pressing Enter on
// "Add a Medication" left focus on the page itself.
// Run: node scripts/focus-on-open-test.mts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clickMarks, describe, focusBack, focusIfLost, nextOpener, unusedClick, type Area, type Button } from "../app/app/focusOnOpen.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

function editor(tabindex?: string) {
  const attrs = new Map<string, string>(tabindex === undefined ? [] : [["tabindex", tabindex]]);
  return { attrs, focused: 0, hasAttribute: (n: string) => attrs.has(n), setAttribute: (n: string, v: string) => { attrs.set(n, v); },
    focus() { this.focused++; } };
}
const body = { tag: "body" } as unknown as Element, field = { tag: "input" } as unknown as Element;

let e = editor();
check("focus on the page itself (the opening button was removed): the editor takes it", focusIfLost(e, { activeElement: body, body }) && e.focused === 1);
check("...focusable from code only, not an extra Tab stop", e.attrs.get("tabindex") === "-1");
e = editor();
check("no focused element at all: the editor takes it", focusIfLost(e, { activeElement: null, body }) && e.focused === 1);
e = editor();
check("a field with autoFocus already has it: left alone", !focusIfLost(e, { activeElement: field, body }) && e.focused === 0 && !e.attrs.has("tabindex"));
e = editor("0");
check("an editor with its own tabindex keeps it", focusIfLost(e, { activeElement: body, body }) && e.attrs.get("tabindex") === "0");
check("no editor drawn (closed before the next frame): nothing", !focusIfLost(null, { activeElement: body, body }));

// After Save or Cancel: back to the button that opened it (list 82)
let focused = "";
function button(id: string, text: string, attrs: Record<string, string> = {}): Button {
  return { isConnected: true, textContent: text, getAttribute: (n) => attrs[n] ?? null, closest: () => null, focus: () => { focused = id; } };
}
const page = (buttons: Button[], activeElement: unknown = body) => ({ querySelectorAll: () => buttons, activeElement, body });
const gone = (b: Button) => { (b as { isConnected: boolean }).isConnected = false; return b; };
const back = (opener: ReturnType<typeof describe>, buttons: Button[], active?: unknown) => { focused = ""; focusBack(opener, page(buttons, active)); return focused; };

const rows = () => [button("a", "Edit"), button("b", "Edit"), button("c", "Edit")];
const before = rows(), second = describe(before[1], page(before));
before.forEach(gone);
check("the second row's Edit, drawn anew: focus goes to the second", back(second, rows()) === "b");
const kept = rows().slice(0, 2);
const list = { isConnected: true, querySelectorAll: () => kept, hasAttribute: () => true, setAttribute: () => {}, focus: () => {} };
check("...its row deleted and it was the last: the neighbour's", back({ ...second, index: 2, area: list }, kept) === "b");
check("...no such button now: nothing", back(second, [button("x", "Add a Vaccine")]) === "");
check("...a tap elsewhere keeps its focus", back(second, rows(), { contains: () => false }) === "");
check("...focus on an editor around it (the contact list): on to the button", back(second, rows(), { contains: () => true }) === "b");
const stays = button("s", "Close");
check("a button that never left gets it", back(describe(stays, page([stays])), [stays]) === "s");
// Only the button that opened it, else its card or the page (review fl85 c-8)
function card(id: string, buttons: Button[]): Area & { isConnected: boolean } {
  const attrs = new Map<string, string>();
  return { isConnected: true, querySelectorAll: () => buttons, hasAttribute: (n) => attrs.has(n),
    setAttribute: (n, v) => { attrs.set(n, v); }, focus: () => { focused = id; } };
}
const inCard = (b: Button, area: Area) => { b.closest = () => area; return b; };
const mine = button("m", "Edit"), myCard = card("card", []);
const openedIn = describe(inCard(mine, myCard), page([button("z", "Edit"), mine]));
gone(mine);
const elsewhere = [button("z", "Edit")];
check("its button gone from its card: the card, not another card's button of the same name", back(openedIn, elsewhere) === "card");
check("...and says so, to try again later", focusBack(openedIn, page(elsewhere)) === "default");
myCard.querySelectorAll = () => [button("m2", "Edit")];
check("...drawn anew in its card: that one", back(openedIn, elsewhere) === "m2");
(myCard as { isConnected: boolean }).isConnected = false;
const main = card("main", []);
const whole = (buttons: Button[]) => ({ ...page(buttons), querySelector: () => main });
focused = ""; focusBack({ ...openedIn, index: 1 }, whole(elsewhere));
check("...card gone too and no button in the same place: the page's main part", focused === "main");
// Review fl87 c-1: describe counts the index in the card (0 here), so with the card gone a page-wide
// search found another card's first "Edit"
check("...card gone too: never another card's button at the same index", openedIn.index === 0 &&
  (focused = "", focusBack(openedIn, whole(elsewhere)), focused === "main"));
const looseEl = button("l", "Edit"), loose = describe(looseEl, page([button("k", "Edit"), looseEl]));
gone(loose.el);
check("...an opener outside any card is still found again on the page", loose.area === null && back(loose, [button("k2", "Edit"), button("l2", "Edit")]) === "l2");
check("a click no editor took yet opens the editor now showing, however late it mounts", unusedClick({ seq: 5 }, 4) !== null);
check("...a click an editor already took does not open the next one", unusedClick({ seq: 5 }, 5) === null);
check("...no click at all: nothing", unusedClick(null, 0) === null);
check("...React's second effect run in development finds the click this editor took (review fl88 A-1)", unusedClick({ seq: 5 }, 5, 5) !== null);
check("...but another editor's taken click stays taken", unusedClick({ seq: 5 }, 5, 3) === null);
check("...the hook passes its own taken number", /marks\.take\(took\)/.test(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/app/focusOnOpen.ts"), "utf8")));

// A click that opened nothing ends when its action is done (review fl88 A-2)
{
  let frames: (() => void)[] = [];
  const pass = () => { const f = frames; frames = []; f.forEach((fn) => fn()); };
  const m = clickMarks<{ id: string }>((fn) => frames.push(fn));
  const mine = () => ({ current: 0 });
  m.click({ id: "tab" }); pass();
  check("a click that opened nothing: an editor mounting later (re-keyed, no click) doesn't take it", m.take(mine()) === null);
  m.click({ id: "add" });
  check("a click whose editor mounts before the frames pass: taken", m.take(mine())?.id === "add");
  m.click({ id: "edit" });
  const end = m.hold(); pass();
  check("...an editor still loading after the frames: its click stays open", m.take({ current: 0 }) !== null);
  m.click({ id: "slow" });
  const end2 = m.hold(); pass();
  end2(); end2();
  check("...ending a load twice counts once", m.take({ current: 0 })?.id === "slow");
  m.click({ id: "slow2" }); pass();
  const own = { current: 0 };
  end(); pass();
  check("...until the last load ends and two more frames pass", m.take(own) === null);
  m.click({ id: "x" });
  const late = m.hold(); pass(); late();
  check("...an editor mounting right as its load ends (same frame) still takes it", m.take(own)?.id === "x");
  pass();
  check("...and keeps it on React's second effect run in development (A-1)", m.take(own)?.id === "x");
  check("...another editor then gets nothing", m.take(mine()) === null);
  m.click({ id: "y" }); m.click({ id: "z" }); pass();
  check("two clicks in one frame: both end", m.take(mine()) === null);
}
check("...the hook takes it by number, not by time", !readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/app/focusOnOpen.ts"), "utf8").includes("Date.now"));
const add = button("n", "Add Notes", { "data-focus-key": "notes" }), addKey = describe(add, page([add]));
gone(add);
check("a button whose words change on Save is found by its key", back(addKey, [button("o", "Edit Notes", { "data-focus-key": "notes" })]) === "o");
check("an icon button goes by its label", describe(button("r", "✕", { "aria-label": "Remove time 1" }), page([])).key === "Remove time 1");
const saveInRow = { ...describe(gone(button("v", "Save contact")), page([])), inEditor: true };
check("a list shown again after a row's editor keeps the button that opened the list", nextOpener(second, saveInRow) === second);
check("...a first opening takes the button just pressed", nextOpener(null, saveInRow) === saveInRow);
const nextAdd = { ...describe(button("y", "Add a Reminder"), page([])), inEditor: false };
check("...and so does the next opening from outside", nextOpener(second, nextAdd) === nextAdd);
check("the notes buttons carry their keys", readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/app/AddToRecord.tsx"), "utf8").includes('data-focus-key="notes"')
  && readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/app/EmergencyCard.tsx"), "utf8").includes('data-focus-key="emergency-notes"'));
// Bug hunt fl82 c-2: History's "Add Note or Reading" reads "Change …" once saved, so without a key the
// return went to the next row's button
check("History's note buttons carry a key per row", readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/app/History.tsx"), "utf8")
  .includes("data-focus-key={`note-${row.key}`}"));
const rowsWithNotes = () => [button("r1", "Add Note or Reading", { "data-focus-key": "note-1" }),
  button("r2", "Change Note or Reading", { "data-focus-key": "note-2" }), button("r3", "Add Note or Reading", { "data-focus-key": "note-3" })];
const old2 = button("old2", "Add Note or Reading", { "data-focus-key": "note-2" });
const opened2 = describe(old2, page([button("a", "Add Note or Reading", { "data-focus-key": "note-1" }), old2]));
gone(old2); // hidden while its editor is open, drawn anew after
check("...a note saved on the second row: focus back on the second row's button", back(opened2, rowsWithNotes()) === "r2");

// Every editor that replaces its opening button uses it, on its outer element
const dir = join(dirname(fileURLToPath(import.meta.url)), "../app/app");
const uses: Record<string, number> = { "CareEditor.tsx": 2, "HealthEditors.tsx": 3, "EditRecord.tsx": 1, "EmergencyCard.tsx": 1,
  "EmergencyEditors.tsx": 3, "History.tsx": 1, "SitterMode.tsx": 1, "AddToRecord.tsx": 1 };
for (const [file, n] of Object.entries(uses)) {
  const src = readFileSync(join(dir, file), "utf8");
  const hooks = (src.match(/const focusRef = useFocusOnOpen</g) || []).length;
  const refs = (src.match(/<(form|div) ref=\{focusRef\}/g) || []).length;
  check(`${file}: ${n} editor(s) take the focus on open`, hooks === n && refs === n && src.includes('from "./focusOnOpen"'));
}
// The editors that are open only while something is being edited say so
const health = readFileSync(join(dir, "HealthEditors.tsx"), "utf8");
check("HealthEditors: on opening an editor, not when the list shows", (health.match(/useFocusOnOpen<HTMLFormElement>\(editing !== null\)/g) || []).length === 3);
check("AddToRecord: on choosing what to add", readFileSync(join(dir, "AddToRecord.tsx"), "utf8").includes("useFocusOnOpen<HTMLFormElement>(mode !== null)"));

// Review fl81 c-1/c-2: a hook after an early return runs a different number of times from one draw to the next,
// and React throws (the visit report once sent; a contact's editor in the emergency contacts). Every call comes
// before any return of its component (a component: a top-level function; a return at its own depth, 2 spaces,
// or inside one of its if blocks, 4 spaces; a cleanup's `return () =>` doesn't count)
function hookAfterReturn(src: string): string[] {
  const lines = src.split("\n");
  const found: string[] = [];
  let returned: number | null = null;
  let opener = "";
  lines.forEach((line, i) => {
    if (/^(export )?(default )?function /.test(line)) { returned = null; opener = ""; return; }
    // the component's own block that a 4-space line is in: an if counts, a helper function or callback doesn't
    if (/^ {2}\S/.test(line)) opener = line;
    const ownReturn = /^ {2}return\b/.test(line) || (/^ {4}return\b/.test(line) && /^ {2}(\} else|if \()/.test(opener));
    if (ownReturn && !/return \(\) =>/.test(line)) returned ??= i + 1;
    if (line.includes("useFocusOnOpen<") && returned !== null) found.push(`line ${i + 1} after the return on ${returned}`);
  });
  return found;
}
for (const file of Object.keys(uses)) {
  const late = hookAfterReturn(readFileSync(join(dir, file), "utf8"));
  check(`${file}: no focus hook after an early return${late.length ? ` (${late.join("; ")})` : ""}`, late.length === 0);
}
check("the check finds one (the sent visit report as it was)", hookAfterReturn("function F() {\n  if (sentAt) {\n    return (<p/>);\n  }\n  const focusRef = useFocusOnOpen<HTMLDivElement>();\n}").length === 1);
check("SitterMode: the visit report's hook knows when it's sent", readFileSync(join(dir, "SitterMode.tsx"), "utf8").includes("useFocusOnOpen<HTMLDivElement>(!sentAt)"));
const petPage = readFileSync(join(dir, "PetPage.tsx"), "utf8");
check("PetPage: every dynamic editor holds its click while it loads (A-2)", [...petPage.matchAll(/^const (\w+) = dynamic\(.*$/gm)].every((l) => /loading: Loading(Text|Quiet) \}\);$/.test(l[0])));
check("EmergencyEditors: the contacts list's hook knows when a contact is open", readFileSync(join(dir, "EmergencyEditors.tsx"), "utf8").includes("useFocusOnOpen<HTMLFormElement>(!editing)"));

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
