"use client";

// petbindr.com/app: PetBindr in the browser, for co-owners without an iPhone
// (user panel: Priya has Android). Sign up / sign in with the same account as
// the app, then Today across all your pets with check-offs, and your pets
// (SignedIn.tsx). Reads and writes Firestore directly, so the same rules apply
// as in the app: a co-owner here can do exactly what a co-owner can do on
// iPhone. Check-offs are saved the way the app saves them (same IDs and
// fields), so the app, the alerts and the widget see them like any other.
//
// Faster on a phone (list 75 #5, web review section 4): this file has no
// Firebase in it. The sign-in form is in the page's HTML and works at once;
// Firebase and the signed-in screens load after. Someone signed in on this
// browser before (SIGNED_IN_HINT, set by the script in page.tsx) sees
// "Loading…" instead of the form while that happens.

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { User } from "firebase/auth";
import { track } from "@vercel/analytics";
import { signupSource } from "@/lib/signupSource";
import { Card, Field, LinkButton } from "./ui";
import { SIGNED_IN_HINT, CLEAR_LATER_KEY, KEPT_SINCE_KEY, SIGN_OUT_NOTE_KEY, SIGN_OUT_NOTE_EVENT, signOutHereState } from "./signedInHint";


const loadSignedIn = () => import("./SignedIn");
const SignedInApp = dynamic(loadSignedIn, { ssr: false, loading: () => <Loading /> });

function Loading() {
  return <p className="font-inter text-center text-(--slate-gray)">Loading…</p>;
}

export default function HomeApp() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [configured, setConfigured] = useState(true);

  // The service worker (app/app/swSource.ts): notifications (list 75 #13) and opening
  // /app with no signal (#14). Same URL and scope as webPush.ts registerWorker. Not in
  // `next dev`, where it would keep old files.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/app-sw.js", { scope: "/app", updateViaCache: "none" }).catch(() => {});
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    // Signed in here before: fetch the signed-in screens alongside Firebase
    try { if (localStorage.getItem(SIGNED_IN_HINT) === "1") loadSignedIn(); } catch {}
    (async () => {
      const [{ firebase, webAppConfigured, restartFirestore }, { onAuthStateChanged }] = await Promise.all([import("./firebase"), import("firebase/auth")]);
      if (cancelled) return;
      if (!webAppConfigured) { setConfigured(false); return; }
      let wasSignedIn = false;
      // Signed out in this page at some point: a later sign-in starts a new database (restartFirestore)
      let sawSignedOut = false;
      let latest = 0;
      stop = onAuthStateChanged(firebase().auth, (u) => {
        const seq = ++latest;
        const signedIn = !!u && !u.isAnonymous;
        try { if (signedIn) localStorage.setItem(SIGNED_IN_HINT, "1"); else localStorage.removeItem(SIGNED_IN_HINT); } catch {}
        if (!signedIn) delete document.documentElement.dataset.pbSignedIn;
        // Every tab, not only the one that signed out: the count was the old account's (review fl80)
        if (!signedIn) import("./saving").then((m) => m.forgetQueued()).catch(() => {});
        // A saved copy another tab kept from being cleared at sign-out (list 75 #9)
        try { if (!signedIn && localStorage.getItem(CLEAR_LATER_KEY) === "1") import("./signOut").then((m) => m.clearLeftCopy()).catch(() => {}); } catch {}
        // Signed out by the server (account disabled, sign-in revoked) or in another tab, with no check first: the copy
        // is marked to clear on a later signed-out visit, kept only while changes wait in it, 30 days at most (D35 a).
        // After the look above, so it doesn't clear a copy this tab's database still has open
        try { if (wasSignedIn && !signedIn && !signOutHereState.running) localStorage.setItem(CLEAR_LATER_KEY, "1"); } catch {}
        // An older Sign Out Anyway's 30 days stop once everything is sent (review fl81 c-3); after a
        // restart below, so it doesn't wait on the database being stopped (review fl82 c-2)
        const forgetKeptClock = () => {
          try { if (localStorage.getItem(KEPT_SINCE_KEY) !== null) import("./signOut").then((m) => m.forgetKeptClockOnceSent()).catch(() => {}); } catch {}
        };
        wasSignedIn = signedIn;
        if (!signedIn) { sawSignedOut = true; setUser(null); return; }
        if (!sawSignedOut) { forgetKeptClock(); setUser(u); return; }
        sawSignedOut = false;
        restartFirestore().finally(() => { forgetKeptClock(); if (seq === latest && !cancelled) setUser(u); });
      });
    })();
    return () => { cancelled = true; stop?.(); };
  }, []);

  if (!configured) {
    return <Card title="Coming soon"><p className="font-inter">PetBindr in your browser is almost ready.</p></Card>;
  }
  if (user) return <SignedInApp user={user} />;
  // Not known yet (Firebase still loading) or signed out: the form, the same element
  // either way so nothing typed is lost. Hidden by CSS (page.tsx) while a
  // signed-in-before browser waits.
  return (
    <>
      {user === undefined && <div className="pb-when-signed-in"><Loading /></div>}
      <div className={user === undefined ? "pb-when-signed-out" : undefined}><SignedOut /></div>
    </>
  );
}

// MARK: - Signed out

// Where this visit came from, for the new account's profile. A link into /app
// (the sitter page's "Make a free binder") carries utm_source; otherwise the
// visit's landing page (lib/signupSource), which for a sitter was the sitter page.
function arrivalSource(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const q = new URLSearchParams(window.location.search);
    const here = { source: q.get("utm_source"), medium: q.get("utm_medium"), campaign: q.get("utm_campaign") };
    const found = here.source ? here : signupSource();
    for (const [k, v] of Object.entries(found)) if (v) out[k] = String(v).trim().slice(0, 100);
  } catch { /* no source */ }
  return out;
}

/** Arrived from a sitter page's "Make a free binder": someone starting their own */
function fromSitterLink(): boolean {
  try { return new URLSearchParams(window.location.search).get("utm_source") === "sitterlink"; } catch { return false; }
}

function SignedOut() {
  // Read after the first draw: the form is in the page's HTML, drawn without the link's
  // query, so the first browser draw must match it (else React redraws it, losing what was typed)
  const [newOwner, setNewOwner] = useState(false);
  const [mode, setMode] = useState<"in" | "up" | "reset">("in");
  useEffect(() => { if (fromSitterLink()) { setNewOwner(true); setMode("up"); } }, []);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const cleanEmail = email.trim();
    try {
      // Firebase loads after the page is drawn (list 75 #5); usually it's there by now
      const [{ firebase, firebaseSettled }, { signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendPasswordResetEmail: firebaseResetEmail },
        { doc, setDoc, serverTimestamp }, { httpsCallable }] = await Promise.all([
        import("./firebase"), import("firebase/auth"), import("firebase/firestore"), import("firebase/functions"),
      ]);
      const { auth, functions } = firebase();
      if (mode === "in") {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      } else if (mode === "up") {
        const displayName = name.trim();
        if (!displayName) throw new Error("Add your name, so people know who checked things off.");
        const result = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(result.user, { displayName });
        track("app_signup");
        // The same profile the app makes at sign-up (UserProfile.swift), plus
        // where the sign-up came from (the app ignores fields it doesn't know)
        const source = arrivalSource();
        // The sign-in above may have started a new database (restartFirestore): write to that one (review fl82 c-1)
        const { db: profileDb } = await firebaseSettled();
        await setDoc(doc(profileDb, "users", result.user.uid), {
          id: result.user.uid, email: result.user.email || cleanEmail, displayName,
          createdAt: serverTimestamp(), showOverdueReminders: true, overdueReminderPetIds: [],
          ...(Object.keys(source).length ? { signupSource: { ...source, via: "web" } } : {}),
        });
        try { await httpsCallable(functions, "sendVerificationEmail")(); } catch { /* the app nudges later */ }
      } else {
        try {
          await httpsCallable(functions, "sendPasswordResetEmail")({ email: cleanEmail });
        } catch {
          await firebaseResetEmail(auth, cleanEmail);
        }
        setNotice(`If ${cleanEmail} has a PetBindr account, a link to reset the password is on its way.`);
      }
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // After Sign Out (signOut.ts): said once, above the form
  const [signOutNote, setSignOutNote] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const n = sessionStorage.getItem(SIGN_OUT_NOTE_KEY);
        if (!n) return;
        sessionStorage.removeItem(SIGN_OUT_NOTE_KEY);
        setSignOutNote(n === "kept"
          ? "You're signed out. The changes not sent yet stay in this browser and send after you sign in here again (within 30 days)."
          : n === "keptForOthers"
          ? "You're signed out. This browser keeps its saved copy of pet details: some changes made here haven't been sent yet (from another tab or account). They send when that account signs in here again; the copy is removed after that."
          : "You're signed out. Close any other PetBindr tabs: this browser's saved copy of your pets' details is removed once they're closed and this page opens again.");
      } catch { /* blocked */ }
    };
    read();
    window.addEventListener(SIGN_OUT_NOTE_EVENT, read);
    return () => window.removeEventListener(SIGN_OUT_NOTE_EVENT, read);
  }, []);

  const title = mode === "in" ? "Sign in to PetBindr" : mode === "up" ? (newOwner ? "Start a free binder for your pet" : "Create your PetBindr account") : "Reset your password";
  return (
    <div className="space-y-6">
      <header className="text-center space-y-2">
        <h1 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "clamp(26px, 6vw, 34px)" }}>{title}</h1>
        <p className="font-inter text-(--charcoal)">
          {mode === "up"
            ? (newOwner
              ? "Create your free account, then add your pet: feedings, meds and vet info in one place. Works on any phone or computer."
              : "Add your own pet, or use the email a pet's owner will invite you with. Works on any phone or computer.")
            : "The same account as the PetBindr iPhone app."}
        </p>
      </header>
      {signOutNote && <p className="font-inter text-(--charcoal) text-center" role="status" style={{ fontSize: "15px" }}>{signOutNote}</p>}
      <Card>
        <form onSubmit={submit} className="space-y-4">
          {mode === "up" && <Field label="Your name" value={name} onChange={setName} autoComplete="name" />}
          <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" />
          {mode !== "reset" && (
            <Field label="Password" type="password" value={password} onChange={setPassword}
              autoComplete={mode === "up" ? "new-password" : "current-password"} />
          )}
          {error && <p className="font-inter" style={{ color: "var(--error-red)" }} role="alert">{error}</p>}
          {notice && <p className="font-inter" style={{ color: "var(--success-green)" }} role="status">{notice}</p>}
          <button className="btn-coral w-full" type="submit" disabled={busy}>
            {busy ? "One moment…" : mode === "in" ? "Sign In" : mode === "up" ? "Create Account" : "Send Reset Link"}
          </button>
        </form>
      </Card>
      <div className="text-center space-y-2 font-inter">
        {mode !== "in" && <LinkButton onClick={() => { setMode("in"); setError(null); setNotice(null); }}>I have an account: sign in</LinkButton>}
        {mode !== "up" && <LinkButton onClick={() => { setMode("up"); setError(null); setNotice(null); }}>New here? Create an account</LinkButton>}
        {mode === "in" && <LinkButton onClick={() => { setMode("reset"); setError(null); }}>Forgot password?</LinkButton>}
      </div>
      <p className="font-inter text-center text-(--slate-gray)" style={{ fontSize: "14px" }}>
        Your pets&apos; info is only shown to the people you share it with.{" "}
        <a href="/security" className="underline text-(--bindr-navy)">How we protect it</a>
      </p>
    </div>
  );
}

function authMessage(err: unknown): string {
  const code = (err as { code?: string }).code || "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) return "That email and password don't match.";
  if (code.includes("email-already-in-use")) return "There's already an account with that email. Sign in instead.";
  if (code.includes("weak-password")) return "Use a password with at least 6 characters.";
  if (code.includes("invalid-email")) return "That email doesn't look right.";
  if (code.includes("too-many-requests")) return "Too many tries. Wait a minute and try again.";
  if (code.includes("network") || (err as Error).name === "ChunkLoadError") return "Couldn't reach PetBindr. Check your connection and try again.";
  return (err as Error).message || "Something went wrong. Please try again.";
}

