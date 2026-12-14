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

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
