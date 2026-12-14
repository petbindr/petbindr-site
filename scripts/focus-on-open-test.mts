// An editor that opens in place of the button that opened it takes the focus
// the button lost (focusOnOpen.ts, list 81 O3 axe pass): pressing Enter on
// "Add a Medication" left focus on the page itself.
// Run: node scripts/focus-on-open-test.mts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { focusIfLost } from "../app/app/focusOnOpen.ts";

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
check("EmergencyEditors: the contacts list's hook knows when a contact is open", readFileSync(join(dir, "EmergencyEditors.tsx"), "utf8").includes("useFocusOnOpen<HTMLFormElement>(!editing)"));

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
