"use client";

// Signed in on petbindr.com/app (HomeApp.tsx loads this once someone is signed in,
// so the sign-in page doesn't wait for it, list 75 #5).
// petbindr.com/app: PetBindr in the browser, for co-owners without an iPhone
// (user panel: Priya has Android). Sign up / sign in with the same account as
// the app, then Today across all your pets with check-offs, and your pets.
// Reads and writes Firestore directly, so the same rules apply as in the app:
// a co-owner here can do exactly what a co-owner can do on iPhone. Check-offs
// are saved the way the app saves them (same IDs and fields), so the app, the
// alerts and the widget see them like any other.

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { type User } from "firebase/auth";
import {
  collection, doc, getDoc, onSnapshot, query, where, setDoc, deleteDoc, updateDoc,
  deleteField, Timestamp, serverTimestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { firebase } from "./firebase";
import { NOT_SENT_YET, clearRefused, notSaved, onQueuedChange, queuedState, sendOrQueue } from "./saving";
import { undoOwnDose, undoOwnMeal, setOwnMealAmount, DOSE_KEPT, MEAL_KEPT } from "./undo";
import { feedingChanges, newId, timeAt } from "./care";
import { Card } from "./ui";
import { glucoseUnitFor, glucoseText, parseGlucose, unitLabel, type GlucoseUnit } from "../s/glucose";
import { medsWithReadings } from "./glucoseSeen";
// Loaded when opened: the pet page has the editors (list 75 #5)
const PetPage = dynamic(() => import("./PetPage").catch(notKept), { loading: () => <p className="font-inter text-(--slate-gray)">Loading…</p> });
const SitterLinkMaker = dynamic(() => import("./SitterLinkMaker").catch(notKept));
// Cards further down Today, each its own file (list 76 #10)
const VisitReports = dynamic(() => import("./VisitReports").catch(notKept));
const AccountCard = dynamic(() => import("./AccountCard").catch(notKept));
const SitInvites = dynamic(() => import("./SitterMode").then((m) => m.SitInvites, () => NeedsConnection));
const MyClients = dynamic(() => import("./SitterMode").then((m) => m.MyClients, () => NeedsConnection));
// Everything this page and the pet page load on demand, loaded from where each is used (so
// they're the same files, see PetPage's petPageParts), for the offline copy.
// scripts/app-screens-test.mts checks that every dynamic import in this file is in it.
const todayParts = (): Promise<unknown>[] => [
  import("./PetPage").then((m) => Promise.allSettled(m.petPageParts())),
  import("./SitterLinkMaker"), import("./VisitReports"), import("./AccountCard"), import("./SitterMode"), import("./signOut"),
];
import { IPHONE_APP_NOT_OUT } from "./iphoneApp";
import { pushStateHere, tidyHere, turnOffHere, turnOnHere, type Entry as PushEntry, type PushState } from "./webPush";
import type { PetView } from "./SitterMode";
import { endedNotices, toSit, isLive, clientsFrom, sitsByPet, keepListening, withoutView, may, doneToday, livingSits, type Sit, type ShareDoc } from "./sitter";
import { SPECIES_GROUPS } from "./species";
import { NeedsConnection, notKept } from "./needsConnection";
import { keepForOffline } from "./offlineFiles";
import {
  tasksFor, countsToward, flagsOverdue, startOfDay, feedingLogDoc, validZone, dayInput, birthdayAt, awayLabels, medicationLogDoc, doseLogId, mayChangeDose, doseChangeFields,
  type PetDay, type TodayTask, type FeedingAmount, type MedicationSchedule,
  type FeedingLog, type MedicationLog, type FeedingSchedule,
} from "./today";

// homeTimeZone: the household's zone, kept on the pet by the server (Fresh list 16)
type Pet = { id: string; name: string; species?: string; breed?: string; isDeceased?: boolean; ownerId?: string; homeTimeZone?: string };

/** A part of a pet's day whose read can fail */
type ReadPart = "feeding times" | "meals" | "medications" | "doses";

const AMOUNT_TEXT: Record<FeedingAmount, string> = { all: "Ate it all", some: "Ate some", none: "Didn't eat" };


// Changes kept on this device with no signal (saving.ts): one notice at the
// bottom of every signed-in page until they're sent, so nobody enters them again
let lastQueued = queuedState();
const queuedSnapshot = () => {
  const now = queuedState();
  if (now.queued !== lastQueued.queued || now.refused !== lastQueued.refused) lastQueued = now;
  return lastQueued;
};
const noQueued = { queued: 0, refused: false };

function QueuedNotice() {
  const { queued, refused } = useSyncExternalStore(onQueuedChange, queuedSnapshot, () => noQueued);
  // Room under the page's last line while the notice is up, or it covers the
  // end of the page with no way to scroll past (132 px on a phone, list 80 S2)
  const makeRoom = useCallback((el: HTMLDivElement | null) => {
    const main = el?.closest("main");
    if (!el || !main) return;
    const watch = new ResizeObserver(() => { main.style.paddingBottom = `${el.offsetHeight}px`; });
    watch.observe(el);
    return () => { watch.disconnect(); main.style.paddingBottom = ""; };
  }, []);
  if (!queued && !refused) return null;
  return (
    <div ref={makeRoom} className="fixed inset-x-0 bottom-0 z-50 px-4 pb-4 print:hidden" role="status">
      <div className="max-w-xl mx-auto rounded-xl p-3 font-inter shadow-lg" style={{ background: "var(--pure-white)", border: "1px solid var(--amber-text, #9C5F0E)", fontSize: "15px" }}>
        {queued > 0 && (
          <p className="text-(--charcoal)">
            <strong>{queued === 1 ? "A change is" : `${queued} changes are`} saved on this device.</strong> {NOT_SENT_YET} No need to enter {queued === 1 ? "it" : "them"} again.
          </p>
        )}
        {refused && (
          <p className={queued ? "mt-2" : ""} style={{ color: "var(--error-red)" }}>
            A change made with no connection wasn&apos;t saved when it was sent: your access may have changed, or someone changed or removed it since. Check it and make the change again if it&apos;s still needed.{" "}
            <button className="underline" onClick={clearRefused}>OK</button>
          </p>
        )}
      </div>
    </div>
  );
}


// MARK: - Signed in

/** Everything once signed in, with the notice for changes not sent yet */
export default function SignedInApp({ user }: { user: User }) {
  return <><SignedIn user={user} /><QueuedNotice /></>;
}

function SignedIn({ user }: { user: User }) {
  const { db } = firebase();
  const [ownPets, setOwnPets] = useState<Pet[]>([]);
  const [coPets, setCoPets] = useState<Pet[]>([]);
  // answered: any snapshot (or a failure); server: confirmed by PetBindr, not only this device's copy
  const [loaded, setLoaded] = useState({ own: false, co: false, ownServer: false, coServer: false });
  const [days, setDays] = useState<Record<string, Partial<PetDay>>>({});
  // Reads that failed, per pet (list 75 #4): said on Today instead of showing
  // an empty list (a failed log read showed meals and doses as not done)
  const [readFailed, setReadFailed] = useState<Record<string, ReadPart[]>>({});
  const [petsFailed, setPetsFailed] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [myName, setMyName] = useState(user.displayName || "");
  // The household's zone, which the server gives a new pet (Add a Pet's birthday is that day there)
  const [homeZone, setHomeZone] = useState<string | undefined>(undefined);
  // The app's "Show overdue" setting (users/{uid}): which pets' late rows say "Overdue"
  const [overdueSetting, setOverdueSetting] = useState<{ showOverdueReminders?: unknown; overdueReminderPetIds?: unknown } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [verified, setVerified] = useState(user.emailVerified);
  // Sitter mode: shares made out to this account, and the server's copy of each shared pet
  const [sits, setSits] = useState<Sit[]>([]);
  const [sitsLoaded, setSitsLoaded] = useState(false);
  const [views, setViews] = useState<Record<string, PetView>>({});
  // A pet's page is "#pet/<id>", so the browser's Back button returns to Today
  const [openPetId, setOpenPetId] = useState<string | null>(null);
  // Offline (list 76 #8): the pet page and its Emergency card open with no signal after one
  // visit, also when no pet was opened then (its file was never kept: "This page couldn't load").
  // Every screen loaded on demand (list 76 #10) is loaded and kept the same way.
  useEffect(() => { void keepForOffline("/app-sw.js", "/app", todayParts); }, []);
  useEffect(() => {
    const read = () => setOpenPetId(/^#pet\/(.+)$/.exec(window.location.hash)?.[1] || null);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const [verifyNote, setVerifyNote] = useState<string | null>(null);

  async function checkVerified() {
    await user.reload();
    if (firebase().auth.currentUser?.emailVerified) {
      setVerified(true);
      setVerifyNote(null);
    } else {
      setVerifyNote("Not confirmed yet. Open the link in the email from PetBindr, then try again.");
    }
  }

  async function resendVerification() {
    try {
      await httpsCallable(firebase().functions, "sendVerificationEmail")();
      setVerifyNote(`Sent again to ${user.email}.`);
    } catch {
      setVerifyNote("Couldn't send it right now. Try again in a few minutes.");
    }
  }

  // Refresh "now" each minute so a new day starts on its own
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  // Sign Out (list 75 #9): clears this browser's saved copy of pet details, after a
  // warning if changes are still waiting to be sent (signOut.ts)
  // ("failed": its code couldn't load, e.g. with no signal after a new version of the site;
  // it stayed on "Signing Out…" for good. List 75 review)
  // ("sent": the box was up and the changes then sent; it said "haven't been sent" for good
  // before, list 80 S2. Its Sign Out checks again, for a change made meanwhile)
  const [signingOut, setSigningOut] = useState<null | "busy" | "unsent" | "sent" | "failed">(null);
  useEffect(() => {
    if (signingOut !== "unsent") return;
    let stop = () => {};
    let closed = false;
    import("./signOut").then(({ watchUntilSent }) => {
      if (!closed) stop = watchUntilSent(() => setSigningOut((s) => (s === "unsent" ? "sent" : s)));
    }, () => {});
    return () => { closed = true; stop(); };
  }, [signingOut]);
  async function startSignOut() {
    setSigningOut("busy");
    try {
      const { hasUnsentChanges } = await import("./signOut");
      if (await hasUnsentChanges()) setSigningOut("unsent");
      else await finishSignOut(false);
    } catch { setSigningOut("failed"); }
  }
  async function finishSignOut(keepSavedCopy: boolean) {
    setSigningOut("busy");
    try {
      const { signOutHere } = await import("./signOut");
      await signOutHere({ keepSavedCopy });
    } catch { setSigningOut("failed"); }
  }

  // Retention counts (weekly metrics email): today's UTC date on users/{uid}.lastActiveDay,
  // at most once a day per browser (same field and format as the iOS app; the rules check it)
  const activeDay = now.toISOString().slice(0, 10);
  useEffect(() => {
    const key = `lastActiveDayWritten.${user.uid}`;
    try { if (localStorage.getItem(key) === activeDay) return; } catch {}
    setDoc(doc(db, "users", user.uid), { lastActiveDay: activeDay }, { merge: true })
      .then(() => { try { localStorage.setItem(key, activeDay); } catch {} })
      .catch(() => {});
  }, [db, user.uid, activeDay]);

  useEffect(() => {
    // Live: right after signing up here the profile isn't saved yet, and a one-time
    // read missed it, so check-offs went out with the email address as the name
    const me = onSnapshot(doc(db, "users", user.uid), (d) => {
      const n = d.exists() ? (d.data().displayName as string) : "";
      if (n) setMyName(n);
      if (d.exists()) setHomeZone(validZone(d.data().homeTimeZone) || validZone(d.data().timeZone));
      if (d.exists()) setOverdueSetting({ showOverdueReminders: d.data().showOverdueReminders, overdueReminderPetIds: d.data().overdueReminderPetIds });
    }, () => {});
    // "No pets" only once PetBindr has said so: with no signal on a first visit this
    // device's empty copy read as "no pets" and offered "Add your pet" (list 75 #4).
    // Pets from either list, or a sit, are enough to show Today offline (petsKnown below).
    const own = onSnapshot(query(collection(db, "pets"), where("ownerId", "==", user.uid)), { includeMetadataChanges: true }, (s) => {
      setOwnPets(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Pet, "id">) })));
      setLoaded((l) => ({ ...l, own: true, ownServer: l.ownServer || !s.metadata.fromCache }));
    }, () => { setPetsFailed(true); setLoaded((l) => ({ ...l, own: true, ownServer: true })); });
    const co = onSnapshot(query(collection(db, "pets"), where("coOwnerIds", "array-contains", user.uid)), { includeMetadataChanges: true }, (s) => {
      setCoPets(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Pet, "id">) })));
      setLoaded((l) => ({ ...l, co: true, coServer: l.coServer || !s.metadata.fromCache }));
    }, () => { setPetsFailed(true); setLoaded((l) => ({ ...l, co: true, coServer: true })); });
    // Shares made out to me (any status: invites to accept, sits now and coming up)
    // An invite just accepted here counts once the server has it: listening to the
    // pet's schedule before then was refused, and the listener stopped for good
    const shared = onSnapshot(query(collection(db, "petShares"), where("sharedWithUserId", "==", user.uid)), { includeMetadataChanges: true }, (s) => {
      setSits(s.docs.map((d) => toSit({ ...(d.data() as Omit<ShareDoc, "id">), id: d.id, ...(d.metadata.hasPendingWrites ? { status: "accepting" } : {}) })).filter((x): x is Sit => !!x));
      setSitsLoaded(true);
    }, () => setSitsLoaded(true));
    return () => { me(); own(); co(); shared(); };
  }, [db, user.uid]);

  // Email invites to sit wait until the email is confirmed; the app claims them
  // on Home, so do the same here (they then show as invites to accept)
  useEffect(() => {
    if (!verified) return;
    (async () => {
      try {
        await user.getIdToken(true);
        await httpsCallable(firebase().functions, "claimMyPendingShares")();
      } catch { /* they show on the next visit */ }
    })();
  }, [user, verified]);

  // Sits now or within a week, one per pet; the pet's details come from the
  // copy the server keeps with only what the share allows (sitterPetViews)
  const ownIds = new Set([...ownPets, ...coPets].map((p) => p.id));
  const sitPets = [...sitsByPet(sits, now).values()].filter((s) => !ownIds.has(s.petId));
  const sitKey = sitPets.map((s) => `${s.petId}:${isLive(s, now) ? 1 : 0}`).join(",");
  useEffect(() => {
    // Live, so a pet going into memorial (or renamed, or moved zone) while the page is open
    // shows at once: read once, home info kept asking about a memorial pet until a reload (fl84 O6 c-1)
    let refreshed = false;
    const stops = sitPets.map((s) => keepListening((refused) => onSnapshot(doc(db, "sitterPetViews", user.uid, "sharedPets", s.petId),
      { includeMetadataChanges: true }, (snap) => {
        if (!snap.exists()) {
          // Deleted (not just missing from this device's copy): what it said goes too (review fl85 c-6)
          if (!snap.metadata.fromCache) setViews((v) => withoutView(v, s.petId));
          // Shared before the copies existed: ask the server to make them, once (this listener then gets it)
          if (!refreshed && !snap.metadata.fromCache) {
            refreshed = true;
            httpsCallable(firebase().functions, "refreshMySharedPets")().catch(() => { /* shown from the share */ });
          }
          return;
        }
        const d = snap.data();
        setViews((v) => ({ ...v, [s.petId]: {
          name: (d.name as string) || s.petName, ownerId: d.ownerId as string, coOwnerIds: (d.coOwnerIds as string[]) || [],
          species: d.species as string | undefined, breed: d.breed as string | undefined, isDeceased: d.isDeceased === true,
          homeTimeZone: validZone(d.homeTimeZone),
        } }));
      }, () => {
        // Not open to me (yet, or any more: the share ended or the pet changed hands, which
        // the server's delete can't reach past the rules): what it said goes, and it's asked again (review fl86 c-2)
        setViews((v) => withoutView(v, s.petId));
        refused();
      })));
    return () => stops.forEach((stop) => stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, user.uid, sitKey]);

  const pets = useMemo(() => {
    const seen = new Set<string>();
    return [...ownPets, ...coPets]
      .filter((p) => !p.isDeceased && !seen.has(p.id) && seen.add(p.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [ownPets, coPets]);
  const petKey = pets.map((p) => p.id).join(",");
  // Both lists answered, and either some pet is known (from this device's copy too: offline,
  // every answer is from it, even for a list already synced) or PetBindr confirmed both
  const petsKnown = loaded.own && loaded.co && sitsLoaded
    && (ownPets.length + coPets.length > 0 || sits.length > 0 || (loaded.ownServer && loaded.coServer));
  // Same array until the pets change: a new one each minute reset the link maker's pet choice
  const linkPets = useMemo(() => pets.filter((p) => !p.isDeceased).map((p) => ({ id: p.id, name: p.name, tz: p.homeTimeZone })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [petKey, pets.map((p) => `${p.name}\u0000${p.homeTimeZone ?? ""}`).join("|")]);

  // Pets on Today: my own, and pets I'm sitting for right now, with only what
  // the share allows (feeding and medications have their own switches)
  const livePets = sitPets.filter((s) => isLive(s, now) && !views[s.petId]?.isDeceased);
  // Each pet's days and times are its home time zone's (tz; a sit's pet with none yet: the share's, as the app;
  // undefined: this browser's, review fl93 e)
  const taskPets: { id: string; name: string; feeding: boolean; meds: boolean; tz?: string }[] = [
    ...pets.map((p) => ({ id: p.id, name: p.name, feeding: true, meds: true, tz: validZone(p.homeTimeZone) })),
    ...livePets.map((s) => ({ id: s.petId, name: views[s.petId]?.name || s.petName, feeding: may(s, "canViewFoodInstructions"), meds: may(s, "canViewMedications"), tz: validZone(views[s.petId]?.homeTimeZone) || validZone(s.petTimeZone) })),
  ];
  const taskKey = taskPets.map((p) => `${p.id}:${p.feeding ? 1 : 0}${p.meds ? 1 : 0}`).join(",");

  // Each pet's schedules and the last two days of check-offs, live. Moved on at
  // midnight (dayKey): `since` stayed at the page's first day, so a tab left open
  // for a week listened to a week of logs (2026-11-29 review).
  const dayKey = startOfDay(now).getTime();
  useEffect(() => {
    // Two days back: a pet's home day can start up to a day before this browser's
    const since = Timestamp.fromDate(new Date(dayKey - 2 * 86400000));
    const stops: (() => void)[] = [];
    // Keep what's shown for pets still here (no blank Today at midnight); drop the rest
    const ids = new Set(taskPets.map((p) => p.id));
    setDays((d) => Object.fromEntries(Object.entries(d).filter(([id]) => ids.has(id))));
    setReadFailed({});
    for (const pet of taskPets) {
      const set = (patch: Partial<PetDay>) =>
        setDays((d) => ({ ...d, [pet.id]: { ...d[pet.id], petId: pet.id, petName: pet.name, ...patch } }));
      const fail = (part: ReadPart) => setReadFailed((f) => ({ ...f, [pet.id]: [...(f[pet.id] || []).filter((x) => x !== part), part] }));
      const base = `pets/${pet.id}`;
      if (!pet.feeding) set({ feeding: null, feedingLogs: [] });
      if (!pet.meds) set({ medications: [], medicationLogs: [] });
      if (pet.feeding) stops.push(onSnapshot(doc(db, `${base}/feedingSchedule/schedule`),
        (s) => set({ feeding: s.exists() ? (s.data() as FeedingSchedule) : null }), () => { set({ feeding: null }); fail("feeding times"); }));
      // With metadata changes: a check-off saved here with no signal shows "Not sent yet"
      // (it looked done; closing the tab then lost it and the owner gave the dose again)
      if (pet.feeding) stops.push(onSnapshot(query(collection(db, `${base}/feedingLogs`), where("date", ">=", since)), { includeMetadataChanges: true },
        (s) => set({ feedingLogs: s.docs.map((d) => ({ ...(d.data() as FeedingLog), id: d.id, pending: d.metadata.hasPendingWrites })) }), () => { set({ feedingLogs: [] }); fail("meals"); }));
      if (pet.meds) stops.push(onSnapshot(collection(db, `${base}/medicationSchedules`),
        (s) => set({ medications: s.docs.map((d) => ({ ...(d.data() as MedicationSchedule), id: d.id })) }), () => { set({ medications: [] }); fail("medications"); }));
      if (pet.meds) stops.push(onSnapshot(query(collection(db, `${base}/medicationLogs`), where("actualTime", ">=", since)), { includeMetadataChanges: true },
        (s) => set({ medicationLogs: s.docs.map((d) => ({ ...(d.data() as MedicationLog), id: d.id, pending: d.metadata.hasPendingWrites })) }), () => { set({ medicationLogs: [] }); fail("doses"); }));
    }
    return () => stops.forEach((s) => s());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, taskKey, dayKey]);

  // Names for doses (the log keeps only the user's ID)
  // and for whoever last changed one ("Skipped by" names them even if they gave no dose that day, review 2026-12-01 #15)
  const doseUserIds = Object.values(days).flatMap((d) => (d.medicationLogs || []).flatMap((l) => [l.ownerId || "", l.changedBy || ""])).filter(Boolean);
  useEffect(() => {
    for (const uid of new Set(doseUserIds)) {
      if (names[uid]) continue;
      // Name only: other people's profiles are private (publicProfiles, 2026-11-14)
      getDoc(doc(db, "publicProfiles", uid)).then((d) => {
        if (d.exists()) setNames((n) => ({ ...n, [uid]: (d.data().displayName as string) || "Someone" }));
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doseUserIds.join(",")]);

  const tasks: TodayTask[] = taskPets.flatMap((pet) => {
    const d = days[pet.id];
    if (!d) return [];
    return tasksFor({
      petId: pet.id, petName: pet.name, timeZone: pet.tz, feeding: d.feeding ?? null, feedingLogs: d.feedingLogs || [],
      medications: d.medications || [], medicationLogs: d.medicationLogs || [],
    }, now, { ...names, [user.uid]: myName || "You" })
      // A sitter's day: only from the sit's start to its end (a sit starting at
      // 5 PM doesn't owe this morning's breakfast)
      .filter((t) => {
        const sit = livePets.find((s) => s.petId === pet.id);
        return !sit || ((!sit.start || t.time >= sit.start) && (!sit.end || t.time < sit.end));
      });
  }).sort((a, b) => a.time.getTime() - b.time.getTime());
  // Medications someone takes blood glucose readings with: their rows offer one (list 75 #7)
  const medLogsLoaded = Object.values(days).flatMap((d) => d.medicationLogs || []);
  const glucoseMeds = useMemo(() => medsWithReadings(
    Object.values(days).flatMap((d) => (d.medications || []).map((m) => m.id)), medLogsLoaded, new Date(), browserStorage()),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [medLogsLoaded.map((l) => `${l.id}:${l.glucose ?? ""}`).join(","), Object.values(days).map((d) => (d.medications || []).map((m) => m.id).join(",")).join("|")]);
  const glucoseUnit = useMemo(() => glucoseUnitFor(null, typeof navigator === "undefined" ? undefined : navigator.language), []);
  const clients = clientsFrom(livingSits(sits.filter((s) => !ownIds.has(s.petId)), views), now);
  const reportItems = (petIds: string[]) => doneToday(tasks, petIds, user.uid, days);

  if (openPetId) {
    // Back to Today, not "history.back()": opened from a link or after a reload, that left petbindr.com
    // A pet I'm sitting for: read-only, from the server's copy and the share's switches
    const sit = !ownIds.has(openPetId) ? sitPets.find((s) => s.petId === openPetId) : undefined;
    if (sit) {
      // The app's HealthStore.canAddRecord: "Can Add Health Records" (canEdit) with Health Records on; the rules add a sit that's on
      const canAddRecords = isLive(sit, now) && may(sit, "canEdit") && may(sit, "canViewHealthRecords");
      return <PetPage petId={openPetId} sitter={{ uid: user.uid, live: isLive(sit, now), ownerName: sit.ownerName, canAddRecords, ownerId: sit.ownerId, contacts: may(sit, "canViewEmergencyContacts"), petTimeZone: sit.petTimeZone }} onBack={() => { window.location.hash = ""; }} />;
    }
    if (!petsKnown) return <p className="font-inter text-(--slate-gray)">Loading…</p>;
    return <PetPage petId={openPetId} onBack={() => { window.location.hash = ""; }} />;
  }

  // Not doses the pause excused, until they're checked off (D42)
  const counted = tasks.filter(countsToward);
  const doneCount = counted.filter((t) => t.done).length;
  // Per pet: pets can have different home zones (review 2026-12-01 #15)
  const away = awayLabels(taskPets, now);
  const ready = petsKnown;
  const failedLines = taskPets.filter((p) => readFailed[p.id]?.length).map((p) => {
    const parts = readFailed[p.id];
    const unsure = parts.includes("meals") || parts.includes("doses");
    return `Couldn't load ${p.name}'s ${parts.join(", ")}. ${unsure ? "Rows below may look not done when they were: check before doing one again. " : ""}Reload the page to try again.`;
  });
  const sitting = clients.length > 0;
  const first = (myName || "").split(" ")[0];

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "clamp(24px, 6vw, 32px)" }}>
          {first ? `Hi, ${first}` : "PetBindr"}
        </h1>
        <button className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} disabled={signingOut === "busy" || signingOut === "unsent" || signingOut === "sent"} onClick={startSignOut}>
          {signingOut === "busy" ? "Signing Out…" : "Sign Out"}
        </button>
      </header>

      {signingOut === "failed" && (
        <p className="font-inter" role="alert" style={{ fontSize: "15px", color: "var(--error-red, #b42318)" }}>
          Couldn&apos;t sign out: no connection to PetBindr. Nothing was changed; try again when you&apos;re back online.
        </p>
      )}

      {signingOut === "unsent" && (
        <div className="rounded-xl px-4 py-3 font-inter space-y-3" role="alertdialog" aria-labelledby="unsent-title" aria-describedby="unsent-text"
          style={{ background: "var(--pure-white)", border: "2px solid var(--amber-text, #9C5F0E)" }}>
          <p id="unsent-title" className="font-semibold text-(--charcoal)">Not Sent Yet</p>
          <p id="unsent-text" className="text-(--charcoal)" style={{ fontSize: "15px" }}>
            Some changes haven&apos;t been sent yet (no connection). If you sign out now, they stay in this browser and only
            send after you sign in here again. Your pets&apos; details saved for offline use stay here until then too. If
            you don&apos;t sign in here within 30 days, they may be cleared.
          </p>
          <div className="flex flex-wrap gap-3">
            <button className="btn-coral" style={{ padding: "8px 16px" }} onClick={() => setSigningOut(null)} autoFocus>Stay Signed In</button>
            <button className="btn-ghost" style={{ padding: "8px 16px", color: "var(--error-red)" }} onClick={() => finishSignOut(true)}>Sign Out Anyway</button>
          </div>
        </div>
      )}

      {signingOut === "sent" && (
        <div className="rounded-xl px-4 py-3 font-inter space-y-3" role="alertdialog" aria-labelledby="sent-title" aria-describedby="sent-text"
          style={{ background: "var(--pure-white)", border: "2px solid var(--bindr-navy)" }}>
          <p id="sent-title" className="font-semibold text-(--charcoal)">Nothing Left to Send</p>
          <p id="sent-text" className="text-(--charcoal)" style={{ fontSize: "15px" }}>
            No changes are waiting to be sent. You can sign out now.
          </p>
          <div className="flex flex-wrap gap-3">
            <button className="btn-coral" style={{ padding: "8px 16px" }} onClick={startSignOut} autoFocus>Sign Out</button>
            <button className="btn-ghost" style={{ padding: "8px 16px" }} onClick={() => setSigningOut(null)}>Stay Signed In</button>
          </div>
        </div>
      )}

      {!verified && (
        <Card title="Confirm your email">
          <p className="font-inter text-(--charcoal)">
            We sent a link to <strong>{user.email}</strong>. Open it to confirm your email; invites to co-own a pet, or pets handed over to you, show up after that. You can add your own pet right away.
          </p>
          {verifyNote && <p className="font-inter mt-2" style={{ fontSize: "15px", color: "var(--slate-gray)" }} role="status">{verifyNote}</p>}
          <div className="flex flex-wrap gap-2 mt-3">
            <button className="btn-coral" style={{ padding: "10px 16px" }} onClick={checkVerified}>I&apos;ve Confirmed It</button>
            <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={resendVerification}>Send It Again</button>
          </div>
        </Card>
      )}

      {verified && <CoOwnerInviteOffers user={user} />}
      {verified && <TransferOffers user={user} />}
      <SitInvites sits={sits.filter((s) => !ownIds.has(s.petId))} now={now} />

      {!ready ? (
        <SlowLoading />
      ) : petsFailed && pets.length === 0 && !sitting ? (
        <Card title="Couldn't load your pets">
          <p className="font-inter text-(--charcoal)" role="alert">Reload the page to try again.</p>
        </Card>
      ) : pets.length === 0 && !sitting ? (
        <>
        <Card title="Caring for someone else's pet?">
          <p className="font-inter text-(--charcoal)">
            Don&apos;t add their pet yourself. It shows up here when they share it with <strong>{user.email}</strong>:
          </p>
          <ul className="font-inter text-(--charcoal) list-disc pl-5 mt-2 space-y-1">
            <li><strong>Sitting for someone?</strong> Ask them for a sitter link, which opens in any browser. Or, from the PetBindr iPhone app, they can share the pet with your account (Invite a Sitter, then PetBindr app), and it shows here with today&apos;s feedings and medications.</li>
            <li><strong>Family or a partner?</strong> The owner invites you as a co-owner from the iPhone app (the pet&apos;s page, then Manage Ownership).</li>
            <li><strong>A pet being given to you?</strong> The owner hands it over from the iPhone app.</li>
          </ul>
          <p className="font-inter text-(--slate-gray) mt-2" style={{ fontSize: "15px" }}>
            {IPHONE_APP_NOT_OUT} {verified ? "Invites show up here to accept." : "Confirm your email first, so invites can reach you."}
          </p>
        </Card>
        <AddFirstPet uid={user.uid} zone={homeZone} />
        </>
      ) : (
        <>
          <Card title={`Today${counted.length ? ` · ${doneCount === counted.length ? "All done" : `${doneCount} of ${counted.length} done`}` : ""}`}>
            {away.shared ? (
              <p className="font-inter text-(--slate-gray) mb-2" style={{ fontSize: "13px" }}>
                Times are {away.shared}, where {taskPets.length > 1 ? "the pets live" : "the pet lives"}.
              </p>
            ) : Object.keys(away.perPet).length > 0 && (
              <p className="font-inter text-(--slate-gray) mb-2" style={{ fontSize: "13px" }}>
                Times are each pet&apos;s home time.
              </p>
            )}
            {failedLines.map((line) => (
              <p key={line} className="font-inter mb-2" style={{ fontSize: "14px", color: "var(--error-red)" }} role="alert">{line}</p>
            ))}
            {tasks.length === 0 ? (
              <p className="font-inter text-(--charcoal)">No feedings or doses today.</p>
            ) : (
              <ul className="divide-y divide-(--mist-gray)">
                {tasks.map((t) => (
                  <TaskRow key={t.key} task={t} showPet={taskPets.length > 1} zoneLabel={away.perPet[t.petId]} uid={user.uid} myName={myName || user.email || "Someone"}
                    ownsPet={ownIds.has(t.petId)} tracksGlucose={t.kind === "medication" && glucoseMeds.has(t.itemId)} glucoseUnit={glucoseUnit} unknown={!!readFailed[t.petId]?.includes(t.kind === "feeding" ? "meals" : "doses")}
                    overdue={!t.done && !!t.lateAt && t.lateAt.getTime() <= now.getTime()
                      && flagsOverdue(overdueSetting, t.petId, pets.find((p) => p.id === t.petId)?.ownerId === user.uid)
                      && !readFailed[t.petId]?.includes(t.kind === "feeding" ? "meals" : "doses")} />
                ))}
              </ul>
            )}
          </Card>
          {pets.length > 0 && <Card title={pets.length === 1 ? "Your pet" : "Your pets"}>
            <ul className="space-y-2">
              {pets.map((p) => (
                <li key={p.id} className="font-inter">
                  <a href={`#pet/${p.id}`} className="flex items-center justify-between gap-3 min-h-11 py-1" style={{ textDecoration: "none" }}>
                    <span>
                      <span className="font-semibold text-(--bindr-navy) underline">{p.name}</span>
                      <span className="text-(--slate-gray)"> · {[p.species, p.breed].filter((x, i, a) => x && !(i === 1 && x.trim().toLowerCase() === (a[0] || "").trim().toLowerCase())).join(" · ")}</span>
                    </span>
                    <span className="text-(--slate-gray)" aria-hidden>›</span>
                  </a>
                </li>
              ))}
            </ul>
          </Card>}
          {pets.length > 0 && <AddAnotherPet uid={user.uid} zone={homeZone} />}
          <EndedShareNotices sits={sits.filter((s) => !ownIds.has(s.petId))} uid={user.uid} now={now} />
          <MyClients clients={clients} tasks={tasks.filter(countsToward).map((t) => ({ petId: t.petId, done: !!t.done, time: t.time, title: t.title, petName: t.petName, timeZone: t.timeZone }))}
            views={views} uid={user.uid} sitterName={myName || "Your sitter"} reportItems={reportItems} />
        </>
      )}
      {ready && pets.length > 0 && <VisitReports uid={user.uid} />}

      {ready && pets.filter((p) => !p.isDeceased).length > 0 && (
        <SitterLinkMaker uid={user.uid} pets={linkPets} />
      )}

      {ready && pets.length > 0 && <Alerts uid={user.uid} email={user.email || ""} verified={verified} />}

      <AccountCard user={user} />

      <p className="font-inter text-center text-(--slate-gray)" style={{ fontSize: "14px" }}>
        Signed in as {user.email}. Tap a pet for its medications, allergies, records and more.
      </p>
      <p className="font-inter text-center" style={{ fontSize: "14px" }}>
        <a href="mailto:hello@petbindr.com?subject=PetBindr%20feedback%20(web)" className="inline-flex items-center min-h-11 text-(--bindr-navy) underline">Send feedback</a>
      </p>
    </div>
  );
}

/** "Loading your pets…", and after a while what to expect with no signal */
function SlowLoading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 8000); return () => clearTimeout(t); }, []);
  return (
    <div className="font-inter text-(--slate-gray)" role="status">
      <p>Loading your pets…</p>
      {slow && <p style={{ fontSize: "15px" }}>Still loading. If you have no signal, your pets show here when you&apos;re back online.</p>}
    </div>
  );
}

// MARK: - Add a first pet


// A new owner on the web (Android, a computer, or no app yet) adds their first
// pet: name, species, optional birthday and one feeding time (2026-11-23,
// review: the sitter page's "Make a free binder" led to an account that could
// only wait to be shared a pet). Saved the way the app saves a new pet
// (PetStore.addPet: every field Pet.swift requires, no co-owners), then the
// feeding schedule the way the feeding editor does (care.ts). Everything else
// (vets, meds, records, more meals) is on the pet's page or in the app.
// zone: the household's (users/{uid}.homeTimeZone, else .timeZone), the zone the server gives a new pet
// (homeTimeZoneOnPet); the birthday is that day there (review fl93 f). Unknown: this browser's.
function AddFirstPet({ uid, more = false, onDone, zone }: { uid: string; more?: boolean; onDone?: () => void; zone?: string }) {
  const [name, setName] = useState("");
  const [species, setSpecies] = useState<string>("Dog");
  const [birthday, setBirthday] = useState("");
  const [mealTime, setMealTime] = useState("");
  const [portion, setPortion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const maxDay = dayInput(new Date(), zone);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const petName = name.trim();
    if (!petName) { setError("Add your pet's name."); return; }
    const meal = mealTime ? timeAt(mealTime) : null;
    if (mealTime && !meal) { setError("That feeding time doesn't look right."); return; }
    // Noon on that day in the pet's zone, so the date reads the same there and in any zone nearby
    const born = birthday ? birthdayAt(birthday, zone) : null;
    if (birthday && !born) { setError("That birthday doesn't look right."); return; }
    if (born && birthday > dayInput(new Date(), zone)) { setError("The birthday can't be in the future."); return; }
    setBusy(true);
    setError(null);
    try {
      const { db } = firebase();
      const id = newId();
      await sendOrQueue(setDoc(doc(db, "pets", id), {
        id, ownerId: uid, coOwnerIds: [], name: petName.slice(0, 100), species, breed: "",
        ...(born ? { birthday: Timestamp.fromDate(born) } : {}),
        allergies: [], medications: [], foodInstructions: "", quirks: "", notes: "",
        additionalVets: [], additionalGroomers: [], isDeceased: false, licenses: [],
      }));
      if (meal) {
        const out = feedingChanges(null, {
          feedingInfo: { foodName: "", defaultPortion: portion.trim() },
          scheduleItems: [{ id: newId(), time: meal, portion: portion.trim() }],
        }, null, deleteField);
        if (out.create) await sendOrQueue(setDoc(doc(db, `pets/${id}/feedingSchedule/schedule`), out.create));
      }
      // The pet shows under "Your pet" by itself (the listener on pets); with no
      // signal it's kept on this device and the notice at the bottom says so
      setName(""); setBirthday(""); setMealTime(""); setPortion(""); setBusy(false); onDone?.();
    } catch (err) {
      const code = (err as { code?: string }).code || "";
      setError(code.includes("permission-denied") ? "Couldn't save your pet. Sign out and back in, then try again." : notSaved(err));
      setBusy(false);
    }
  }

  const input = "w-full rounded-xl px-4 py-3 text-(--charcoal)";
  const inputStyle = { border: "1px solid var(--field-border)", background: "var(--warm-cream)", fontSize: "16px" };
  const label = "block mb-1 text-(--charcoal) font-semibold";
  return (
    <Card title={more ? "Add another pet" : "Add your pet"}>
      {!more && <p className="font-inter text-(--charcoal) mb-4">
        Start a free binder: feedings, medications, vets and records in one place, ready to share with family or a sitter.
      </p>}
      <form onSubmit={save} className="space-y-4 font-inter">
        <div>
          <label className={label} htmlFor="new-pet-name" style={{ fontSize: "15px" }}>Pet&apos;s name</label>
          <input id="new-pet-name" className={input} style={inputStyle} value={name} maxLength={100} required
            onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="new-pet-species" style={{ fontSize: "15px" }}>Species</label>
            <select id="new-pet-species" className={input} style={inputStyle} value={species} onChange={(e) => setSpecies(e.target.value)}>
              {SPECIES_GROUPS.map((g) => g.label
                ? <optgroup key={g.label} label={g.label}>{g.species.map((s) => <option key={s} value={s}>{s}</option>)}</optgroup>
                : g.species.map((s) => <option key={s} value={s}>{s}</option>))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="new-pet-birthday" style={{ fontSize: "15px" }}>Birthday <span className="font-normal text-(--slate-gray)">(optional)</span></label>
            <input id="new-pet-birthday" type="date" className={input} style={inputStyle} value={birthday} max={maxDay}
              onChange={(e) => setBirthday(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="new-pet-meal" style={{ fontSize: "15px" }}>A feeding time <span className="font-normal text-(--slate-gray)">(optional)</span></label>
            <input id="new-pet-meal" type="time" className={input} style={inputStyle} value={mealTime}
              onChange={(e) => setMealTime(e.target.value)} />
          </div>
          {mealTime && (
            <div>
              <label className={label} htmlFor="new-pet-portion" style={{ fontSize: "15px" }}>Portion <span className="font-normal text-(--slate-gray)">(optional)</span></label>
              <input id="new-pet-portion" className={input} style={inputStyle} value={portion} maxLength={200} placeholder="e.g. 1 cup"
                onChange={(e) => setPortion(e.target.value)} />
            </div>
          )}
        </div>
        <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>
          You can add more meals, medications and the vet on your pet&apos;s page afterwards.
        </p>
        {error && <p style={{ color: "var(--error-red)" }} role="alert">{error}</p>}
        <button className="btn-coral w-full" type="submit" disabled={busy}>{busy ? "Saving…" : "Add Pet"}</button>
      </form>
    </Card>
  );
}

// A second (and further) pet: a button that opens the same form. The rules
// already let an owner create any number of pets.
function AddAnotherPet({ uid, zone }: { uid: string; zone?: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return <button type="button" className="btn-coral w-full" onClick={() => setOpen(true)}>Add another pet</button>;
  }
  return <AddFirstPet uid={uid} more zone={zone} onDone={() => setOpen(false)} />;
}

// MARK: - A row on Today

/** A check-off refused because someone else's came first, whose log took the reading instead */
const READING_ON_THEIRS = "petbindr/reading-on-theirs";

/** localStorage, or null where the browser blocks it */
function browserStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

function TaskRow({ task, showPet, zoneLabel, uid, myName, ownsPet, unknown, overdue, tracksGlucose = false, glucoseUnit = "mgdL" }: { task: TodayTask; showPet: boolean; zoneLabel?: string; uid: string; myName: string; ownsPet: boolean; unknown?: boolean; overdue?: boolean; tracksGlucose?: boolean; glucoseUnit?: GlucoseUnit }) {
  const { db } = firebase();
  const [busy, setBusy] = useState(false);
  // Blood glucose with the dose (list 75 #7): typed in this browser's unit, saved in mg/dL
  const [glucoseInput, setGlucoseInput] = useState("");
  const [addingReading, setAddingReading] = useState(false);
  const reading = parseGlucose(glucoseInput, glucoseUnit);
  const [choosing, setChoosing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isFeeding = task.kind === "feeding";
  const base = `pets/${task.petId}`;

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      // With no signal the check-off is kept on this device: the row says "Not sent yet"
      // (and the notice at the bottom), and the buttons come back after a moment
      await sendOrQueue(work());
      setChoosing(false);
    } catch (err) {
      const code = (err as { code?: string }).code || "";
      // "Someone else checked it off" only fits a feeding just checked off; otherwise
      // it's lost access (e.g. removed as a co-owner)
      // An Undo refused because someone else's check-off reached the server first (undo.ts)
      if (code === READING_ON_THEIRS) {
        setError(null);
        setNotice("Someone else already checked off this dose, so theirs stays. Your glucose reading was added to it.");
        setChoosing(false);
        return;
      }
      setError(code === DOSE_KEPT || code === MEAL_KEPT
        ? `Someone else already logged this ${code === MEAL_KEPT ? "meal" : "dose"} before your check-off was sent, so theirs stays.`
        : code.includes("permission-denied")
        ? (isFeeding && !task.done ? "Someone else just checked this off. It'll update in a moment." : "You can't change this anymore. The owner may have changed who can see this pet.")
        : notSaved(err));
    } finally {
      setBusy(false);
    }
  }, [isFeeding, task.done]);

  // The same documents the app writes (FeedingStore / MedicationStore)
  function checkOff(amount: FeedingAmount = "all") {
    if (!isFeeding && !confirming) { setConfirming(true); return; }
    setConfirming(false);
    run(async () => {
      // Dates become Firestore timestamps when saved
      if (isFeeding) {
        // The row's day: a tap just after midnight on last night's row logged today's meal
        const log = feedingLogDoc(task.petId, task.itemId, uid, myName, new Date(), amount, task.time, task.timeZone,
          { time: task.mealTime, portion: task.detail }, task.held);
        await setDoc(doc(db, `${base}/feedingLogs/${log.id}`), log.data);
      } else {
        // On the schedule's clock during a home-zone move (doseLogTime)
        const due = task.logTime || task.time;
        const glucose = reading.kind === "valid" ? reading.mgdL : null;
        const log = medicationLogDoc(task.petId, task.itemId, task.title, task.detail, due, uid, new Date(), doseLogId(task.itemId, due), glucose);
        const ref = doc(db, `${base}/medicationLogs/${log.id}`);
        try {
          await setDoc(ref, log.data);
        } catch (err) {
          // Someone else's check-off of this dose got there first (the same ID, so
          // this one is refused): the reading goes on their log if it has none,
          // as the app does (TodayTasks.addGlucoseToLoggedDose; the rules allow just that)
          if (glucose === null || !String((err as { code?: string }).code || "").includes("permission-denied")) throw err;
          await updateDoc(ref, { glucose }).catch(() => { throw err; });
          setGlucoseInput("");
          throw Object.assign(new Error("reading added"), { code: READING_ON_THEIRS });
        }
        setGlucoseInput("");
      }
    });
  }

  // A reading for a dose already given (any reading, by anyone who may log it, on a dose
  // from the last 4 days with none yet: firestore.rules), like the app's "Add Reading"
  function addReading() {
    if (!task.done || reading.kind !== "valid") return;
    const logId = task.done.logId;
    const glucose = reading.mgdL;
    run(async () => {
      await updateDoc(doc(db, `${base}/medicationLogs/${logId}`), { glucose });
      setGlucoseInput("");
      setAddingReading(false);
    });
  }

  function setAmount(amount: FeedingAmount) {
    if (!task.done) return checkOff(amount);
    const value = amount === "all" ? deleteField() : amount;
    // One's own meal: with the marker, so it can't change someone else's log that got there first (undo.ts)
    if (task.done.byUserId === uid) return run(() => setOwnMealAmount(db, task.petId, task.done!.logId, uid, value));
    run(() => updateDoc(doc(db, `${base}/feedingLogs/${task.done!.logId}`), { amount: value }));
  }

  // "Didn't Give It (Skipped)" / "Given After All" on a logged dose (Fresh list 15 O4,
  // the app's LoggedDoseMenu): who may is mayChangeDose, the fields doseChangeFields
  function setGiven(given: boolean) {
    if (!task.done) return;
    const logId = task.done.logId;
    run(() => updateDoc(doc(db, `${base}/medicationLogs/${logId}`), { ...doseChangeFields(given, uid, new Date()), changedAt: serverTimestamp() }));
  }

  function undo() {
    if (!task.done) return;
    const { logId, byUserId } = task.done;
    // A dose or meal this person logged: sent with the Undo marker, so it can't
    // remove someone else's log that got there first (undo.ts). Removing one
    // someone else logged (the row says who) stays a plain delete.
    if (byUserId === uid) return run(() => (isFeeding ? undoOwnMeal : undoOwnDose)(db, task.petId, logId, uid));
    run(() => deleteDoc(doc(db, `${base}/${isFeeding ? "feedingLogs" : "medicationLogs"}/${logId}`)));
  }

  const done = task.done;
  // A reading for a dose given without one: on a medication that takes readings, a
  // dose from the last 4 days (what the rules allow), not one still waiting to send
  const canAddReading = !isFeeding && tracksGlucose && !!done && !done.skipped && !done.pending && typeof done.glucose !== "number"
    && Date.now() - done.at.getTime() < 4 * 86400000 - 3600000;
  // A dose someone else logged, on a pet I only sit for: theirs to change (rules refuse it)
  const mayChange = isFeeding || mayChangeDose(done, uid, ownsPet);
  const amount = done?.amount || "all";
  const doneColor = isFeeding && amount !== "all" ? "var(--amber-text, #9C5F0E)" : "var(--success-green)";
  const doneMark = !isFeeding || amount === "all" ? "✓" : amount === "some" ? "◐" : "✕";
  const choices = (done ? (["all", "some", "none"] as const).filter((a) => a !== amount) : (["some", "none"] as const));

  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <div className="w-16 shrink-0 font-inter text-(--slate-gray)" style={{ fontSize: "14px" }}>
          {fmtTime(task.time, task.timeZone)}
          {zoneLabel && <span className="block" style={{ fontSize: "11px" }}>{zoneLabel}</span>}
          {/* The app's Today: "Overdue" under the time, by its late rule (list 75 #6) */}
          {overdue && <span className="block font-semibold" style={{ fontSize: "12px", color: "var(--amber-text, #9C5F0E)" }}>Overdue</span>}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-inter font-semibold text-(--charcoal)">
            {isFeeding ? "🍽️ " : "💊 "}{showPet ? `${task.petName} · ` : ""}{task.title}
          </p>
          {task.detail && <p className="font-inter text-(--slate-gray)" style={{ fontSize: "14px" }}>{task.detail}</p>}
          {overdue && task.lateSince && task.lateSince.getTime() !== task.time.getTime() && (
            <p className="font-inter" style={{ fontSize: "14px", color: "var(--amber-text, #9C5F0E)" }}>
              Overdue since {fmtTime(task.lateSince, task.timeZone)}
            </p>
          )}
          {!done && unknown && (
            <p className="font-inter" style={{ fontSize: "14px", color: "var(--amber-text, #9C5F0E)" }}>
              Couldn&apos;t load whether this was done. Check before doing it again.
            </p>
          )}
          {!done && task.fedBeforeMove && (
            <p className="font-inter" style={{ fontSize: "14px", color: "var(--amber-text, #9C5F0E)" }}>{task.fedBeforeMove}</p>
          )}
          {done && done.skipped && (
            <p className="font-inter" style={{ fontSize: "14px", color: "var(--slate-gray)" }}>
              Skipped by {done.by} at {fmtTime(done.at, task.timeZone)} (not given)
            </p>
          )}
          {done && !done.skipped && (
            <p className="font-inter" style={{ fontSize: "14px", color: doneColor }}>
              {doneMark} {isFeeding && amount !== "all" ? `${AMOUNT_TEXT[amount]} · ${done.by}` : `Done by ${done.by}`} at {fmtTime(done.at, task.timeZone)}
              {typeof done.glucose === "number" ? ` · Glucose ${glucoseText(done.glucose, glucoseUnit)}` : ""}
            </p>
          )}
          {done?.pending && (
            <p className="font-inter" style={{ fontSize: "14px", color: "var(--amber-text, #9C5F0E)" }} role="status">
              Not sent yet. It&rsquo;ll send when you&rsquo;re back online; keep this page open until then.
            </p>
          )}
          <div className="flex flex-wrap gap-x-4">
            {isFeeding && !choosing && !busy && (
              <button className="font-inter underline text-(--bindr-navy)" style={{ fontSize: "14px", padding: "4px 0" }} onClick={() => setChoosing(true)}>
                {done ? "Change how much" : "Ate some or didn't eat?"}
              </button>
            )}
            {!isFeeding && done && mayChange && !busy && (
              <button className="font-inter underline text-(--bindr-navy)" style={{ fontSize: "14px", padding: "4px 0" }}
                onClick={() => setGiven(!!done.skipped)}>
                {done.skipped ? "Given After All" : "Didn’t Give It (Skipped)"}
              </button>
            )}
            {done && mayChange && !busy && (
              <button className="font-inter underline text-(--slate-gray)" style={{ fontSize: "14px", padding: "4px 0" }} onClick={undo}>
                {isFeeding ? "Not done yet" : "Not Given Yet"}
              </button>
            )}
            {canAddReading && !addingReading && !busy && (
              <button className="font-inter underline text-(--bindr-navy)" style={{ fontSize: "14px", padding: "4px 0" }} onClick={() => setAddingReading(true)}>
                Add Glucose Reading
              </button>
            )}
          </div>
          {((!done && tracksGlucose) || (canAddReading && addingReading)) && (
            <div className="mt-2 font-inter" style={{ fontSize: "14px" }}>
              <label className="flex flex-wrap items-center gap-2 text-(--charcoal)">
                <span>Blood glucose{!done && <span className="text-(--slate-gray)"> (optional)</span>}</span>
                <input
                  className="rounded-lg px-2 py-1 font-inter"
                  style={{ width: 96, border: "1px solid var(--mist-gray)", fontSize: "16px" }}
                  inputMode="decimal" autoComplete="off" maxLength={12}
                  value={glucoseInput}
                  onChange={(e) => setGlucoseInput(e.target.value)}
                  aria-label={`Blood glucose in ${unitLabel(glucoseUnit)}${done ? "" : " (optional)"}`}
                  aria-invalid={reading.kind === "invalid"}
                  aria-describedby={reading.kind === "invalid" ? `glucose-${task.key}` : undefined}
                />
                <span className="text-(--slate-gray)">{unitLabel(glucoseUnit)}</span>
              </label>
              {reading.kind === "invalid" && (
                <p id={`glucose-${task.key}`} style={{ color: "var(--error-red)" }} role="alert">
                  That doesn&apos;t look like a reading. Check the number and the unit.
                </p>
              )}
              {done && (
                <div className="flex gap-4 mt-1">
                  <button className="btn-ghost" style={{ padding: "6px 14px", fontSize: "15px" }} onClick={addReading}
                    disabled={busy || reading.kind !== "valid"}>Save Reading</button>
                  <button className="font-inter underline text-(--slate-gray)" style={{ fontSize: "14px" }}
                    onClick={() => { setAddingReading(false); setGlucoseInput(""); }}>Cancel</button>
                </div>
              )}
            </div>
          )}
          {done && !mayChange && (
            <p className="font-inter text-(--slate-gray)" style={{ fontSize: "14px" }}>
              Logged by someone else. Only they or an owner can change it.
            </p>
          )}
          {error && <p className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }} role="alert">{error}</p>}
          {notice && <p className="font-inter text-(--charcoal)" style={{ fontSize: "14px" }} role="status">{notice}</p>}
        </div>
        {!done && (
          <button
            className="btn-coral shrink-0"
            style={{ padding: "10px 16px", minWidth: 92, ...(confirming ? { backgroundColor: "var(--navy-fill)" } : {}) }}
            onClick={() => checkOff()}
            // The app's Given is off while the reading can't be read (DoseDueCard)
            disabled={busy || (!isFeeding && reading.kind === "invalid")}
          >
            {busy ? "Saving…" : confirming ? "Tap to confirm" : "Done"}
          </button>
        )}
      </div>
      {isFeeding && choosing && (
        <div className="flex flex-wrap items-center gap-2 mt-2 sm:pl-[76px]">
          {choices.map((a) => (
            <button key={a} className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} onClick={() => setAmount(a)} disabled={busy}>
              {AMOUNT_TEXT[a]}
            </button>
          ))}
          <button className="font-inter underline text-(--slate-gray)" style={{ fontSize: "14px" }} onClick={() => setChoosing(false)}>Cancel</button>
        </div>
      )}
    </li>
  );
}

// MARK: - Pieces

/** In the pet's home time zone (Fresh list 16), else this browser's */
function fmtTime(d: Date, tz?: string) {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) });
}


// Missed-dose / missed-feeding alerts. The email switch is for people without
// the iPhone app (the server sends email when it can't send a notification):
// users/{uid}.alertEmails, on unless turned off here. Which alerts are the app's
// own settings (functions/src/alerts.js), so a change shows there too.
// sitterUpdateEmails (list 75 #12): a sitter's updates and visit reports by email too.
type AlertSettings = { alertEmails: boolean; missedDoseAlerts: boolean; missedFeedingAlerts: string; sitterUpdateEmails: boolean };

const FEEDING_ALERTS = [
  ["auto", "Automatic"], ["duringSits", "During sits"], ["always", "Always"], ["off", "Off"],
] as const;

function Alerts({ uid, email, verified }: { uid: string; email: string; verified: boolean }) {
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [pushSaved, setPushSaved] = useState<PushEntry[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getDoc(doc(firebase().db, "users", uid))
      .then((d) => {
        const data = d.data() || {};
        setSettings({
          alertEmails: data.alertEmails !== false,
          missedDoseAlerts: data.missedDoseAlerts !== false,
          missedFeedingAlerts: (data.missedFeedingAlerts as string) || "auto",
          sitterUpdateEmails: data.sitterUpdateEmails !== false,
        });
        setPushSaved(Array.isArray(data.webPushSubscriptions) ? data.webPushSubscriptions : []);
      })
      // Not the defaults: they'd read "Automatic" for someone who chose "Off"
      .catch(() => setLoadFailed(true));
  }, [uid]);
  if (loadFailed) {
    return (
      <Card title="Alerts">
        <p className="font-inter text-(--charcoal)">Couldn&apos;t load your alert settings. Reload the page to try again.</p>
      </Card>
    );
  }
  if (!settings) return null;
  async function save(change: Partial<AlertSettings>) {
    setSaving(true);
    setError(null);
    try {
      await sendOrQueue(setDoc(doc(firebase().db, "users", uid), change, { merge: true }));
      setSettings((s) => s && { ...s, ...change });
    } catch (e) {
      setError(notSaved(e));
    } finally {
      setSaving(false);
    }
  }
  const small = "block text-(--slate-gray)";
  const smallStyle = { fontSize: "14px" };
  return (
    <Card title="Alerts">
      <div className="space-y-4 font-inter text-(--charcoal)">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-1 shrink-0" style={{ width: 20, height: 20 }} checked={settings.missedDoseAlerts} disabled={saving}
            onChange={(e) => save({ missedDoseAlerts: e.target.checked })} />
          <span>
            Missed doses
            <span className={small} style={smallStyle}>A dose is late and no one has checked it off.</span>
          </span>
        </label>
        <div>
          <label className="block" htmlFor="missed-feeding-alerts">Missed feedings</label>
          <select id="missed-feeding-alerts" className="mt-1 min-h-11 rounded-xl px-3 py-2 text-(--charcoal)" disabled={saving}
            style={{ border: "1px solid var(--field-border)", background: "var(--warm-cream)", fontSize: "16px" }}
            value={settings.missedFeedingAlerts} onChange={(e) => save({ missedFeedingAlerts: e.target.value })}>
            {FEEDING_ALERTS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
          <span className={`${small} mt-1`} style={smallStyle}>
            A meal is an hour late and not checked off. <strong>During sits</strong>: only while a sit is on or a sitter has access with an end date.
            {" "}<strong>Automatic</strong>: that, and any day for a pet you share with a co-owner, if a meal was checked off in the last week.
          </span>
        </div>
        <p className={small} style={smallStyle}>
          Sitting someone&apos;s pet? You get both for it too, in the PetBindr iPhone app, for the care they share with you;
          with ongoing access (no end date), only if the owner turned on Send Missed Alerts. Turn one off here to stop it.
        </p>
        <label className="flex items-start gap-3 cursor-pointer pt-3" style={{ borderTop: "1px solid var(--mist-gray)" }}>
          <input type="checkbox" className="mt-1 shrink-0" style={{ width: 20, height: 20 }} checked={settings.alertEmails} disabled={saving}
            onChange={(e) => save({ alertEmails: e.target.checked })} />
          <span className="min-w-0 break-words">
            Email alerts to <strong>{email}</strong>
            <span className={small} style={smallStyle}>
              Email is only for people without the PetBindr iPhone app, which sends notifications instead.{verified ? "" : " Confirm your email first."}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 cursor-pointer pl-8">
          <input type="checkbox" className="mt-1 shrink-0" style={{ width: 20, height: 20 }} checked={settings.sitterUpdateEmails}
            disabled={saving || !settings.alertEmails}
            onChange={(e) => save({ sitterUpdateEmails: e.target.checked })} />
          <span className="min-w-0 break-words">
            Sitter updates and visit reports too
            <span className={small} style={smallStyle}>At most 3 sitter updates a day, so open PetBindr to see them all.</span>
          </span>
        </label>
        <p className="text-(--slate-gray)" style={smallStyle}>Missed doses and feedings are the same settings as in the iPhone app.</p>
        <BrowserNotifications uid={uid} saved={pushSaved} />
      </div>
      {error && <p className="font-inter mt-2" style={{ fontSize: "14px", color: "var(--error-red)" }} role="alert">{error}</p>}
    </Card>
  );
}

// Notifications in this browser (list 75 #13, webPush.ts): missed doses and feedings and
// sitter updates, when the iPhone app can't get them; email stays the fallback.
function BrowserNotifications({ uid, saved }: { uid: string; saved: PushEntry[] }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    tidyHere(uid, saved).catch(() => {}).then(() => pushStateHere(saved)).then((s) => { if (live) setState(s); }, () => { if (live) setState("unsupported"); });
    return () => { live = false; };
  }, [uid, saved]);
  if (!state || state === "unavailable") return null;
  const small = { fontSize: "14px" };
  async function change(on: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      if (on) setState(await turnOnHere(uid));
      else { await turnOffHere(uid); setState("off"); }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pt-3" style={{ borderTop: "1px solid var(--mist-gray)" }}>
      <p>Notifications in this browser</p>
      <p className="text-(--slate-gray)" style={small}>
        Missed doses and feedings, and sitter updates, as notifications here when you don&apos;t have the iPhone app. Email is only sent when a notification can&apos;t be.
      </p>
      {state === "iphone" && (
        <p className="text-(--slate-gray) mt-2" style={small}>
          On iPhone and iPad, notifications only work after you add PetBindr to your Home Screen (tap Share, then Add to Home Screen) and open it from there, on iOS 16.4 or later.
        </p>
      )}
      {state === "unsupported" && <p className="text-(--slate-gray) mt-2" style={small}>This browser can&apos;t show notifications from PetBindr.</p>}
      {state === "blocked" && (
        <p className="text-(--slate-gray) mt-2" style={small}>
          Notifications from petbindr.com are turned off in this browser&apos;s settings. Allow them there, then come back here.
        </p>
      )}
      {(state === "off" || state === "on") && (
        <button type="button" className="mt-2 rounded-xl px-4 py-2 font-inter" disabled={busy}
          style={{ border: "1px solid var(--field-border)", background: "var(--warm-cream)", fontSize: "16px" }}
          onClick={() => change(state === "off")}>
          {busy ? "One moment…" : state === "off" ? "Turn on notifications here" : "Turn off notifications here"}
        </button>
      )}
      {state === "on" && <p className="text-(--slate-gray) mt-2" style={small}>On in this browser.</p>}
      {failed && <p className="mt-2" style={{ ...small, color: "var(--error-red)" }} role="alert">That didn&apos;t work. Check your connection and try again.</p>}
    </div>
  );
}

// Someone inviting you to co-own a pet: accept or decline. Co-owners always
// join by accepting now; they used to be added without asking (2026-11-14).
// Same functions as the iPhone app (myCoOwnerInvites, respondToCoOwnerInvite).
type CoOwnerInvite = {
  inviteId: string; petId: string; petName: string; species: string | null; breed: string | null; fromName: string;
};

function CoOwnerInviteOffers({ user }: { user: User }) {
  const [invites, setInvites] = useState<CoOwnerInvite[]>([]);
  const [checkFailed, setCheckFailed] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [confirmDecline, setConfirmDecline] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await user.getIdToken(true); // the confirmed-email flag must be in the token
        const r = await httpsCallable<unknown, { invites: CoOwnerInvite[] }>(firebase().functions, "myCoOwnerInvites")();
        if (!cancelled) setInvites(r.data.invites || []);
      } catch { if (!cancelled) setCheckFailed(true); }
    })();
    return () => { cancelled = true; };
  }, [user]);

  async function respond(inviteId: string, accept: boolean) {
    setWorking(inviteId);
    setError(null);
    try {
      await httpsCallable(firebase().functions, "respondToCoOwnerInvite")({ inviteId, accept });
      // An accepted pet appears under "Your pets" by itself
      setInvites((list) => list.filter((i) => i.inviteId !== inviteId));
    } catch (e) {
      setError((e as Error).message || "Couldn't do that. Please try again.");
    } finally {
      setWorking(null);
      setConfirmDecline(null);
    }
  }

  if (invites.length === 0) return checkFailed ? <CheckFailed what="invites to co-own a pet" /> : null;
  return (
    <>
      {invites.map((i) => {
        const kind = [i.species, i.breed].filter(Boolean).join(" · ");
        return (
          <Card key={i.inviteId} title={`${i.fromName} invited you to co-own ${i.petName}`}>
            <p className="font-inter text-(--charcoal)">
              {kind ? `${kind}. ` : ""}You&apos;ll both see {i.petName}&apos;s feedings, medications, vet and records, and either of you can check things off and make changes.
            </p>
            {error && <p className="font-inter mt-2" style={{ fontSize: "15px", color: "var(--error-red)" }} role="alert">{error}</p>}
            <div className="flex flex-wrap gap-2 mt-3">
              <button className="btn-coral" style={{ padding: "10px 16px" }} disabled={!!working} onClick={() => respond(i.inviteId, true)}>
                {working === i.inviteId ? "Accepting…" : "Accept"}
              </button>
              {confirmDecline === i.inviteId ? (
                <button className="btn-ghost" style={{ padding: "10px 16px", color: "var(--error-red)" }} disabled={!!working} onClick={() => respond(i.inviteId, false)}>
                  Tap to decline
                </button>
              ) : (
                <button className="btn-ghost" style={{ padding: "10px 16px" }} disabled={!!working} onClick={() => setConfirmDecline(i.inviteId)}>
                  Decline
                </button>
              )}
            </div>
          </Card>
        );
      })}
    </>
  );
}

// Someone handing a pet over to you (adoption, end of a foster): accept it with
// every record, or decline. Same functions as the iPhone app (petTransfers).
type TransferOffer = {
  petId: string; petName: string; species: string | null; breed: string | null;
  fromName: string; note: string | null; keepAsCoOwner: boolean;
};

/** An invite or hand-over check that failed (it used to be silent, web review 6.4) */
function CheckFailed({ what }: { what: string }) {
  return (
    <p className="font-inter text-(--slate-gray)" style={{ fontSize: "14px" }} role="status">
      Couldn&apos;t check for {what}. Reload the page to check again.
    </p>
  );
}

function TransferOffers({ user }: { user: User }) {
  const [offers, setOffers] = useState<TransferOffer[]>([]);
  const [checkFailed, setCheckFailed] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [confirmDecline, setConfirmDecline] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await user.getIdToken(true); // the confirmed-email flag must be in the token
        const r = await httpsCallable<unknown, { transfers: TransferOffer[] }>(firebase().functions, "myPetTransfers")();
        if (!cancelled) setOffers(r.data.transfers || []);
      } catch { if (!cancelled) setCheckFailed(true); }
    })();
    return () => { cancelled = true; };
  }, [user]);

  async function respond(petId: string, accept: boolean) {
    setWorking(petId);
    setError(null);
    try {
      await httpsCallable(firebase().functions, "respondToPetTransfer")({ petId, accept });
      // An accepted pet appears under "Your pets" by itself
      setOffers((list) => list.filter((o) => o.petId !== petId));
    } catch (e) {
      setError((e as Error).message || "Couldn't do that. Please try again.");
    } finally {
      setWorking(null);
      setConfirmDecline(null);
    }
  }

  if (offers.length === 0) return checkFailed ? <CheckFailed what="pets handed over to you" /> : null;
  return (
    <>
      {offers.map((o) => {
        const kind = [o.species, o.breed].filter(Boolean).join(" · ");
        return (
          <Card key={o.petId} title={`${o.fromName} is giving you ${o.petName}`}>
            <p className="font-inter text-(--charcoal)">
              {kind ? `${kind}, with` : "With"} all their records: vaccines, vet visits, medications, feeding and the vet&apos;s details.
            </p>
            {o.note && <p className="font-inter italic mt-2 text-(--charcoal)">“{o.note}”</p>}
            {o.keepAsCoOwner && (
              <p className="font-inter mt-2" style={{ fontSize: "15px", color: "var(--slate-gray)" }}>
                {o.fromName} will stay on as a co-owner. If you&apos;d rather not share, ask them or email hello@petbindr.com.
              </p>
            )}
            {error && <p className="font-inter mt-2" style={{ fontSize: "15px", color: "var(--error-red)" }} role="alert">{error}</p>}
            <div className="flex flex-wrap gap-2 mt-3">
              <button className="btn-coral" style={{ padding: "10px 16px" }} disabled={!!working} onClick={() => respond(o.petId, true)}>
                {working === o.petId ? "Accepting…" : `Accept ${o.petName}`}
              </button>
              {confirmDecline === o.petId ? (
                <button className="btn-ghost" style={{ padding: "10px 16px", color: "var(--error-red)" }} disabled={!!working} onClick={() => respond(o.petId, false)}>
                  Tap to decline
                </button>
              ) : (
                <button className="btn-ghost" style={{ padding: "10px 16px" }} disabled={!!working} onClick={() => setConfirmDecline(o.petId)}>
                  Decline
                </button>
              )}
            </div>
          </Card>
        );
      })}
    </>
  );
}

/** Why a share disappeared, shown once (list 92 b): kept on screen while this page is open, then marked seen */
function EndedShareNotices({ sits, uid, now }: { sits: Sit[]; uid: string; now: Date }) {
  const key = `endedShareNoticesSeen.${uid}`;
  const [shown, setShown] = useState<{ id: string; text: string }[]>([]);
  const store = browserStorage();
  useEffect(() => {
    let seen: string[] = [];
    try { seen = JSON.parse(store?.getItem(key) || "[]"); } catch { /* none */ }
    const fresh = endedNotices(sits, now, new Set(seen));
    if (fresh.length === 0) return;
    setShown((cur) => [...cur, ...fresh.filter((f) => !cur.some((c) => c.id === f.id))]);
    try { store?.setItem(key, JSON.stringify([...seen, ...fresh.map((f) => f.id)].slice(-200))); } catch { /* blocked storage: shown again next time */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sits.map((s) => `${s.shareId}:${s.status}`).join(",")]);
  if (shown.length === 0) return null;
  return (
    <div className="font-inter text-(--slate-gray)" style={{ fontSize: "15px" }} role="status">
      {shown.map((n) => <p key={n.id}>{n.text}</p>)}
    </div>
  );
}
