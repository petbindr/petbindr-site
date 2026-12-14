// localStorage key: "1" while someone is signed in to /app on this browser. A
// plain module (not "use client"), so page.tsx, a server component, gets the string.
export const SIGNED_IN_HINT = "petbindr.web.signedIn";

// Sign-out (signOut.ts), here so the signed-out page reads them without loading Firebase.
/** localStorage: "1" while this browser's saved copy is left to clear (another tab had it open) */
export const CLEAR_LATER_KEY = "petbindr.web.clearSavedCopy";
/** sessionStorage: what the sign-in page says after a sign-out ("otherTabs" / "kept" / "keptForOthers") */
export const SIGN_OUT_NOTE_KEY = "petbindr.web.signOutNote";
/** Sent on window when that note is written */
export const SIGN_OUT_NOTE_EVENT = "petbindr:signoutnote";
