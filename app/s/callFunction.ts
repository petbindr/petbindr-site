// The sitter link page's calls to the server, split out of SitterLinkView so
// scripts/link-call-test.mts can check the timeout.

export const OFFLINE_MESSAGE = "Couldn't reach PetBindr. Check your connection and try again.";

// A request that reaches no answer in this long counts as no signal: with one
// bar (or a server that went quiet) fetch can hang for minutes, and the row sat
// on "Saving..." without ever queueing (hand-check 17). Re-sending a check-off is
// safe: the server answers "already" for one that did arrive.
export const CALL_TIMEOUT_MS = 15_000;

/** Calls a callable Cloud Function over plain fetch (the link page has no Firebase SDK) */
export async function callFunctionAt<T>(base: string, name: string, data: Record<string, unknown>, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  let json: { result?: unknown; error?: { status?: string; message?: string } };
  try {
    try {
      res = await fetch(`${base}/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data }),
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
    } catch {
      // No signal, timed out or the request was blocked: the browser's own text
      // ("Load failed", "Failed to fetch") meant nothing to a sitter next to the pet
      throw new Error(OFFLINE_MESSAGE);
    }
    json = await res.json().catch(() => ({}));
    // The answer's body stopped arriving: no signal too, not an empty success
    if (controller.signal.aborted) throw new Error(OFFLINE_MESSAGE);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || json.error) {
    // Unexpected server errors come back as the bare word "INTERNAL"
    const status = json?.error?.status;
    const friendly = status && !["INTERNAL", "UNAVAILABLE", "UNKNOWN", "DEADLINE_EXCEEDED"].includes(status);
    const err = new Error(friendly && json.error?.message ? json.error.message : "Something went wrong. Please try again.");
    (err as Error & { status?: string }).status = status;
    throw err;
  }
  return json.result as T;
}
