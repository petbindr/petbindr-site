// Firebase for the web app (petbindr.com/app). The config is public (it only
// identifies the project); what anyone can read or write is decided by the
// same Firestore rules as the iPhone app.
//
// The "PetBindr Web" app registered in Firebase (2026-11-12). Web API keys
// aren't secrets: they're in every page that uses Firebase. Vercel env vars
// NEXT_PUBLIC_FIREBASE_API_KEY / NEXT_PUBLIC_FIREBASE_APP_ID override them.
// For local testing against the emulators: NEXT_PUBLIC_USE_EMULATORS=1
const WEB_API_KEY = "AIzaSyC-Yc92DGkgvm9X63WhEQViyyIpYvgDyzE";
const WEB_APP_ID = "1:116519914036:web:680378a11f742f9cb09861";

import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, connectAuthEmulator, type Auth } from "firebase/auth";
import { initializeFirestore, getFirestore, terminate, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, type Firestore } from "firebase/firestore";
import { getFunctions, connectFunctionsEmulator, type Functions } from "firebase/functions";
import { getStorage, connectStorageEmulator, type FirebaseStorage } from "firebase/storage";

const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === "1";
const apiKey = useEmulators ? "demo-key" : (process.env.NEXT_PUBLIC_FIREBASE_API_KEY || WEB_API_KEY);

/** False until the web app is registered in Firebase and its key is set */
export const webAppConfigured = !!apiKey;

// Auth, functions and storage are the same for the whole page: their emulators are connected once
let emulatorsConnected = false;
let cached: { app: FirebaseApp; auth: Auth; db: Firestore; functions: Functions; storage: FirebaseStorage } | null = null;

export function firebase() {
  if (cached) return cached;
  const app = getApps()[0] || initializeApp({
    apiKey,
    authDomain: "petbindr-2d4bd.firebaseapp.com",
    projectId: "petbindr-2d4bd",
    storageBucket: "petbindr-2d4bd.firebasestorage.app",
    appId: useEmulators ? undefined : (process.env.NEXT_PUBLIC_FIREBASE_APP_ID || WEB_APP_ID),
  });
  const auth = getAuth(app);
  // Kept on the device (IndexedDB): a check-off made with no signal is sent when the
  // signal's back, even after the tab was closed (in memory only, it was lost)
  let db: Firestore;
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    db = getFirestore(app); // already set up (hot reload), or storage not available
  }
  const functions = getFunctions(app, "us-central1");
  const storage = getStorage(app);
  if (useEmulators) {
    // Auth, functions and storage once per page; a new database (after forgetFirestore) again
    if (!emulatorsConnected) {
      connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
      connectFunctionsEmulator(functions, "127.0.0.1", 5001);
      connectStorageEmulator(storage, "127.0.0.1", 9199);
    }
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    emulatorsConnected = true;
  }
  cached = { app, auth, db, functions, storage };
  return cached;
}

/** After the database was shut down to clear this browser's copy at sign-out (signOut.ts):
 *  the next firebase() starts a new one. Emulator settings are applied again then. */
export function forgetFirestore() {
  cached = null;
}

/** Signed in again in a tab that was signed out (bug hunt fl82 c-1): another tab clearing
 *  this browser's saved copy shuts down every tab's database (Firestore stops the other
 *  clients so the delete can go through) without telling them, and this tab kept the
 *  stopped one: its pages never loaded and a check-off said "saved on this device" but
 *  was never kept. A new database for the new sign-in, whether or not it was stopped. */
export async function restartFirestore() {
  const db = cached?.db;
  if (!db) return;
  const run = (async () => {
    // Stopped before it's forgotten: a new one can't be set up on the app while it runs
    try { await terminate(db); } catch { /* already stopped */ }
    if (cached?.db === db) cached = null;
  })();
  restarting = run;
  try { await run; } finally { if (restarting === run) restarting = null; }
}

let restarting: Promise<void> | null = null;

/** firebase() once a restart that's running is done (review fl82 c-1): a sign-up's own
 *  profile write, made right after the sign-in that started the restart, else went to the
 *  database being stopped and the new account never got its profile. */
export async function firebaseSettled() {
  while (restarting) { try { await restarting; } catch { /* done either way */ } }
  return firebase();
}
