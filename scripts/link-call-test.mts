// Checks for app/s/callFunction.ts (sitter link page calls): a server that goes
// quiet counts as no signal, so a check-off queues instead of sitting on
// "Saving..." (hand-check 17). Run: node scripts/link-call-test.mts
import { createServer } from "node:http";
import { callFunctionAt, OFFLINE_MESSAGE } from "../app/s/callFunction.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

const server = createServer((req, res) => {
  if (req.url === "/hang") return;  // never answers
  if (req.url === "/stall") { res.writeHead(200, { "Content-Type": "application/json" }); res.write('{"result":'); return; }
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
server.closeAllConnections(); server.close();
check("no server at all: no signal", (await err(callFunctionAt("http://127.0.0.1:9", "ok", {}, 500))) === OFFLINE_MESSAGE);

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
