// localStorage key: "1" while someone is signed in to /app on this browser. A
// plain module (not "use client"), so page.tsx, a server component, gets the string.
export const SIGNED_IN_HINT = "petbindr.web.signedIn";

// Sign-out (signOut.ts), here so the signed-out page reads them without loading Firebase.
/** localStorage: "1" while this browser's saved copy is left to clear (another tab had it open) */
export const CLEAR_LATER_KEY = "petbindr.web.clearSavedCopy";
/** localStorage: when changes were first seen left unsent in the saved copy (ms since 1970); after 30 days they no
 *  longer keep it (D35 a, leftCopy.ts) */
export const KEPT_SINCE_KEY = "petbindr.web.savedCopyKeptSince";
/** This tab's own sign-out is running (signOut.ts): a sign-out it didn't start (the server, another tab) leaves the
 *  copy marked to clear on a later signed-out visit (HomeApp, D35 a) */
export const signOutHereState = { running: false };
/** sessionStorage: what the sign-in page says after a sign-out ("otherTabs" / "kept" / "keptForOthers") */
export const SIGN_OUT_NOTE_KEY = "petbindr.web.signOutNote";
/** Sent on window when that note is written */
export const SIGN_OUT_NOTE_EVENT = "petbindr:signoutnote";
