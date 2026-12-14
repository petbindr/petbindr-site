// Checks for app/app/saving.ts (saves on /app with no signal, list 75 #4).
// Run: node scripts/saving-test.mts (about 5 s: one save waits out the limit)
import { NOT_DELETED, NOT_DELETED_REFUSED, NOT_SAVED, NOT_SAVED_REFUSED, NOT_FOUND, NOT_SAVED_OTHER, NOT_DELETED_OTHER, NOT_SENT_YET, QUEUE_AFTER_MS, notDeleted, notSaved, clearRefused, forgetQueued, onQueuedChange, queuedState, savedText, sendOrQueue } from "../app/app/saving.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const setOnline = (on: boolean) => Object.defineProperty(globalThis, "navigator", { value: { onLine: on }, configurable: true });
let changes = 0;
onQueuedChange(() => { changes++; });

// A refused save names the refusal, not the connection (list 77 #8)
const fsErr = (code: string) => Object.assign(new Error("x"), { code });
check("refused save (rules): says refused", notSaved(fsErr("permission-denied")) === NOT_SAVED_REFUSED);
check("precondition (not the rules): not called refused", notSaved(fsErr("failed-precondition")) === NOT_SAVED_OTHER);
check("refused save (storage-style code): says refused", notSaved(fsErr("firestore/permission-denied")) === NOT_SAVED_REFUSED);
check("refused delete: says refused", notDeleted(fsErr("permission-denied")) === NOT_DELETED_REFUSED);
check("no signal: says couldn't reach", notSaved(fsErr("unavailable")) === NOT_SAVED && notDeleted(fsErr("unavailable")) === NOT_DELETED);
check("no code at all: says couldn't reach", notSaved(new Error("x")) === NOT_SAVED && notSaved(null) === NOT_SAVED && notSaved("x") === NOT_SAVED);
check("storage refusal: says refused", notSaved(fsErr("storage/unauthorized")) === NOT_SAVED_REFUSED);
check("timeouts: say couldn't reach", notSaved(fsErr("deadline-exceeded")) === NOT_SAVED && notSaved(fsErr("auth/network-request-failed")) === NOT_SAVED && notSaved(fsErr("storage/retry-limit-exceeded")) === NOT_SAVED);
check("deleted elsewhere: says so", notSaved(fsErr("not-found")) === NOT_FOUND);
check("other server answers: not blamed on the connection", notSaved(fsErr("invalid-argument")) === NOT_SAVED_OTHER && notSaved(fsErr("resource-exhausted")) === NOT_SAVED_OTHER && notDeleted(fsErr("not-found")) === NOT_DELETED_OTHER);
check("other wording doesn't blame the connection", !/reach|connection/i.test(NOT_FOUND + NOT_SAVED_OTHER + NOT_DELETED_OTHER));
check("refused wording doesn't blame the connection", !/reach|connection/i.test(NOT_SAVED_REFUSED + NOT_DELETED_REFUSED));

// Online, the server answers: sent
setOnline(true);
check("answered at once: sent", (await sendOrQueue(Promise.resolve())) === "sent");
check("answered after 50 ms: sent", (await sendOrQueue(later(50, null))) === "sent");
check("nothing counted as waiting", queuedState().queued === 0 && changes === 0);

// A refusal while the form still waits: thrown to the form, as before
let thrown = "";
try { await sendOrQueue(Promise.reject(Object.assign(new Error("no"), { code: "permission-denied" }))); } catch (e) { thrown = (e as { code: string }).code; }
check("a refusal in time reaches the form", thrown === "permission-denied");

// Offline: no wait, kept on this device, counted until sent
setOnline(false);
let send!: () => void;
const t0 = Date.now();
const how = await sendOrQueue(new Promise<void>((r) => { send = r; }));
check("offline: queued at once", how === "queued" && Date.now() - t0 < 500);
check("one change waiting", queuedState().queued === 1 && changes === 1);
send();
await later(10, null);
check("sent later: nothing waiting", queuedState().queued === 0 && !queuedState().refused);

// Refused once sent: said in the notice until dismissed
let refuse!: (e: unknown) => void;
await sendOrQueue(new Promise<void>((_, j) => { refuse = j; }));
refuse(Object.assign(new Error("no"), { code: "permission-denied" }));
await later(10, null);
check("refused after queuing: notice says so", queuedState().refused && queuedState().queued === 0);
clearRefused();
check("dismissed", !queuedState().refused);

// Signed out with changes waiting (bug hunt fl80 S2): the next account doesn't see them, and
// the old saves settling later change nothing
let sendA!: () => void, refuseA!: (e: unknown) => void;
await sendOrQueue(new Promise<void>((r) => { sendA = r; }));
await sendOrQueue(new Promise<void>((_, j) => { refuseA = j; }));
check("two of A's changes waiting", queuedState().queued === 2);
forgetQueued();
check("signed out: nothing waiting shown", queuedState().queued === 0 && !queuedState().refused);
await sendOrQueue(new Promise(() => {}));
sendA(); refuseA(Object.assign(new Error("no"), { code: "permission-denied" }));
await later(10, null);
check("B's one change still counted after A's settle, no refusal shown", queuedState().queued === 1 && !queuedState().refused);
forgetQueued();

// Review fl80: a save still in its wait when the account signs out isn't counted for the next one
setOnline(true);
const inWait = sendOrQueue(new Promise(() => {}));
await later(50, null);
forgetQueued();
check("save waiting at sign-out: queued for the old account", (await inWait) === "queued");
check("... and not shown to the next one", queuedState().queued === 0);
setOnline(false);

// Online but the server doesn't answer (weak signal): queued after the limit, not before
setOnline(true);
const slow = Date.now();
check("weak signal: queued", (await sendOrQueue(new Promise(() => {}))) === "queued");
const waited = Date.now() - slow;
check(`... after about ${QUEUE_AFTER_MS / 1000} s (${waited} ms)`, waited >= QUEUE_AFTER_MS - 50 && waited < QUEUE_AFTER_MS + 1000);

// Wording
check("sent: the message as it was", savedText("Weight saved.", "sent") === "Weight saved.");
check("queued: says it's not sent yet", savedText("Weight saved.", "queued") === `Weight saved. ${NOT_SENT_YET}`);

console.log(`${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
