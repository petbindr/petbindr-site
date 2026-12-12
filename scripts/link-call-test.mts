// Checks for app/s/callFunction.ts (sitter link page calls): a server that goes
// quiet counts as no signal, so a check-off queues instead of sitting on
// "Saving..." (hand-check 17). Run: node scripts/link-call-test.mts
import { createServer } from "node:http";
import { callFunctionAt, isLimitedError, isPassingError, OFFLINE_MESSAGE } from "../app/s/callFunction.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

const server = createServer((req, res) => {
  if (req.url === "/hang") return;  // never answers
  if (req.url === "/stall") { res.writeHead(200, { "Content-Type": "application/json" }); res.write('{"result":'); return; }
  if (req.url === "/garbled") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<html>captive portal</html>"); }
  if (req.url === "/empty") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end("{}"); }
  if (req.url === "/crash") { res.writeHead(502); return res.end("Bad gateway"); }
  if (req.url === "/internal") { res.writeHead(500, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: { status: "INTERNAL", message: "INTERNAL" } })); }
  if (req.url === "/limit") { res.writeHead(429, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", message: "Opened too many times today." } })); }
  if (req.url === "/fail") { res.writeHead(400, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: { status: "FAILED_PRECONDITION", message: "This link has ended." } })); }
  res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ result: { done: true, already: true } }));
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const err = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e.message);

check("an answer comes back", (await callFunctionAt<{ already: boolean }>(base, "ok", {}, 500)).already === true);
let t = Date.now();
check("no answer: no signal (queued)", (await err(callFunctionAt(base, "hang", {}, 300))) === OFFLINE_MESSAGE);
check("and it gave up at the timeout", Date.now() - t < 2000);
t = Date.now();
check("answer stops halfway: no signal, not an empty success", (await err(callFunctionAt(base, "stall", {}, 300))) === OFFLINE_MESSAGE);
check("and it gave up at the timeout", Date.now() - t < 2000);
check("a refusal keeps its message", (await err(callFunctionAt(base, "fail", {}, 500))) === "This link has ended.");
const errOf = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
check("a bare 502 is passing (kept in the queue)", isPassingError(await errOf(callFunctionAt(base, "crash", {}, 500))));
check("INTERNAL is passing", isPassingError(await errOf(callFunctionAt(base, "internal", {}, 500))));
check("a refusal isn't (taken off, told)", !isPassingError(await errOf(callFunctionAt(base, "fail", {}, 500))));
// Too many opens: says why, and what waited is still sent (Fresh list 73 #3)
const limit = await errOf(callFunctionAt(base, "limit", {}, 500));
check("too many opens: the server's message", limit?.message === "Opened too many times today.");
check("too many opens: limited, and passing (kept)", isLimitedError(limit) && isPassingError(limit));
check("no signal, a crash and a refusal aren't limited", !isLimitedError(new Error(OFFLINE_MESSAGE)) &&
  !isLimitedError(await errOf(callFunctionAt(base, "crash", {}, 500))) && !isLimitedError(await errOf(callFunctionAt(base, "fail", {}, 500))));
check("no signal is", isPassingError(new Error(OFFLINE_MESSAGE)));
// A 200 whose body can't be read isn't a success (it was undefined, and the
// check-off code's TypeError took the queued item off; review 2026-12-02 #15)
check("a 200 with an unreadable body is passing (kept)", isPassingError(await errOf(callFunctionAt(base, "garbled", {}, 500))));
check("a 200 with no result is passing (kept)", isPassingError(await errOf(callFunctionAt(base, "empty", {}, 500))));
server.closeAllConnections(); server.close();
check("no server at all: no signal", (await err(callFunctionAt("http://127.0.0.1:9", "ok", {}, 500))) === OFFLINE_MESSAGE);

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
