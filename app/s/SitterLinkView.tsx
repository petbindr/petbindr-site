"use client";

import Image from "next/image";
import { ageLine } from "../app/species";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { lateRecheckDelay, loadQueue, pausingRefresh, shouldAutoRefresh } from "./loadQueue";
import { glucoseUnitFor, glucoseText, parseGlucose, unitLabel, type GlucoseUnit } from "./glucose";
import { telHref, canDial } from "../app/sitter";
import { Disclaimer, ExpertLinks, KitChecklist, SubHeading } from "../app/EmergencyParts";
import { POISON_LINES, POISON_LINE_DETAIL, expertLinksForAll } from "../app/emergency";
import { keepForOffline } from "../app/offlineFiles";
import { cardVets, emergencyCopyOf, saveCopy, dropCopy, readCopy, sweepCopies, type CopyVet, type CopyContact, type EmergencyCopy } from "./emergencyCopy";
import { CALL_TIMEOUT_MS, callFunctionAt, isLimitedError, isPassingError } from "./callFunction";
import { doseCard, earlyDose } from "./doseCard";
import { isAllDay } from "../app/today";
import {
  addPending, clearOutcomeNotes, flushNotes, flushPending, outcomeKey, pendingKey, queuedCheckOffs, readOutcome, readPending,
  newTapId, recordOutcome, settleRow, storageKey, undoPending, withFlushLock, withSent, type LocksLike, type Outcome, type PendingCheckOff,
} from "./pendingCheckOffs";

// Cloud Functions base (override for local testing against the emulator)
const FUNCTIONS_URL =
  process.env.NEXT_PUBLIC_PETBINDR_FUNCTIONS_URL || "https://us-central1-petbindr-2d4bd.cloudfunctions.net";
const REFRESH_MS = 5 * 60 * 1000;

// Feedings also say how much was eaten ("some" / "none"; null = all of it)
// and whether this link made the check-off, so it can change the amount
type Amount = "some" | "none" | null;
// skipped: the owner marked this dose "Not given" (nothing to give)
// undoUntil: this link's own check-off, which it can undo until then (5 minutes)
// glucose: the blood glucose reading saved with a dose, in mg/dL
// logId: a meal's own check-off, which its Undo names (review fl35 #4)
type Done = { by: string; at: string; amount?: Amount; canChange?: boolean; skipped?: boolean; undoUntil?: string; glucose?: number; logId?: string } | null;
// Medications also carry how to give it and the owner's photo, for the "Give it now" panel
type TodayItem = {
  kind: "feeding" | "medication"; id: string; title: string; detail: string | null; due: string; done: Done;
  /** Checked off before the meal was moved to another time today (review fl34 #1) */
  fedBeforeMove?: string | null;
  howTo?: string | null; photo?: string | null;
  // Someone takes blood glucose readings with this medication (insulin): offer one with the check-off
  tracksGlucose?: boolean;
  // A dose: when it is late if not given (null: not late that day) and the time "Overdue since"
  // names, by the app's late rule on the server (doseCard.ts; Fresh list 67 #4)
  lateAt?: string | null;
  lateSince?: string;
};
type SitReminder = { id: string; title: string; category: string; notes: string | null; due: string; time: string; done: boolean };
type Vet = { role: string; name: string; vetName: string | null; phone: string | null; address: string | null };
type Pet = {
  id: string;
  name: string;
  // The pet's home zone its times are shown in (older servers: missing)
  timeZone?: string;
  species: string | null;
  breed: string | null;
  birthday: string | null;
  photo: string | null;
  feeding: {
    foodName: string | null; defaultPortion: string | null; specialBowl: string | null; feedingLocation: string | null;
    specialInstructions: string | null; instructions: string | null;
    times: { id: string; time: string; meal: string; portion: string | null; notes: string | null; days?: string | null }[];
  } | null;
  medications: { id: string; name: string; dosage: string | null; frequency: string | null; notes: string | null; times: string[] }[] | null;
  allergies: { name: string; severity: string | null; symptoms: string | null; notes: string | null }[] | null;
  quirks: string | null;
  notes: string | null;
  routines: Record<string, string | null> | null;
  vets: Vet[] | null;
  // The Emergency card's notes (2026-12-13): on sitter links whatever their
  // switches, never on helper links. Older servers: missing.
  emergencyNotes?: string | null;
  microchip?: { number: string; provider: string | null; registryPhone: string | null } | null;
  today: TodayItem[];
  // The owners' reminders due during the sit (vet visit, flea meds), to know
  // about, not to check off here (Fresh list 16 R2). Older servers: missing.
  reminders?: SitReminder[];
  // Medication photos, once per medication (not copied onto every dose)
  medicationPhotos?: Record<string, string>;
  // In how many ms (from when the server answered) a dose stamp it skipped as ahead of its
  // clock starts to count: the page loads again then (review fl67 i-3). Missing: none.
  lateRecheckInMs?: number;
};
type LinkData =
  | {
      state: "active"; sitterName: string; ownerName: string; ownerPhone: string | null; timeZone: string;
      glucoseUnit?: GlucoseUnit | null; // the owner's unit, from their app (older links: null)
      helper?: boolean; // a household helper's chores page ("Emma feeds the hamster"): feedings only, no end date
      notes?: string | null; // "What's different this time", from the owner's trip setup
      // The week before the sit: a read-only look at the routine (no check-offs or updates yet)
      startsAt?: string | null;
      endDate: string | null; now: string; pets: Pet[];
      emergencyContacts: { name: string; relationship: string | null; phone: string }[] | null;
      // The owner turned on home access for this link (Fresh list 22). The codes
      // aren't here: getSitterLinkHomeAccess sends them on a tap, and logs it.
      homeAccess?: boolean;
    }
  | {
      state: "notFound" | "turnedOff" | "expired" | "notStarted"; ownerName: string | null; sitterName: string | null;
      startDate: string | null; timeZone?: string | null;
      // Why it was turned off, when it wasn't simply the sender's choice
      reason?: "noLongerOwner" | null;
    };

function callFunction<T>(name: string, data: Record<string, unknown>, timeoutMs?: number): Promise<T> {
  return callFunctionAt<T>(FUNCTIONS_URL, name, data, timeoutMs);
}

/** This browser's storage for queued check-offs, or null where it's blocked */
function linkStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

/** A queued check-off, sent the way TodayRow sends one, with how long ago it
 *  was tapped: the server saves it at that time (Fresh list 17 L1) */
async function sendCheckOff(link: string, p: PendingCheckOff) {
  const base = { link, petId: p.petId, kind: p.kind, itemId: p.itemId, due: p.due, tappedAgoMs: Math.max(0, Date.now() - p.at),
    ...(p.zone ? { zone: p.zone } : {}), ...(p.tapId ? { tapId: p.tapId } : {}) };
  // Undo on a queued row: undone on the server only if it got there
  if (p.undo) return callFunction<{ undone: boolean }>("sitterLinkCheckOff", { ...base, undo: true, ifSaved: true });
  const result = await callFunction<{ done: Done; already?: boolean; mine?: boolean }>("sitterLinkCheckOff", {
    ...base, ...(p.amount ? { amount: p.amount } : {}), ...(typeof p.glucose === "number" ? { glucose: p.glucose } : {}),
  });
  // An earlier send of this row got there, and the sitter changed how much was
  // eaten since: change it now
  if (p.kind === "feeding" && result.already && result.mine && (p.amount || "all") !== (result.done?.amount || "all")) {
    return callFunction<{ done: Done; already?: boolean; mine?: boolean }>("sitterLinkCheckOff", {
      ...base, amount: p.amount || "all", change: true,
    });
  }
  return result;
}

const firstName = (name: string | null | undefined) => (name || "").trim().split(/\s+/)[0] || "the owner";

function fmtTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
function fmtDay(iso: string, timeZone?: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
}
/** "The sit starts …", and when the early look opens if that's still ahead (in
 * a rare case, such as the pet changing owners, the page stays closed after it) */
function notStartedText(startDate: string | null, timeZone?: string) {
  if (!startDate) return "It starts soon. Check back then.";
  const lookFrom = Date.parse(startDate) - 7 * 86400000;
  const starts = `The sit starts ${fmtDay(startDate, timeZone)}.`;
  return lookFrom > Date.now()
    ? `${starts} You can see the routine here from ${fmtDay(new Date(lookFrom).toISOString(), timeZone)}.`
    : `${starts} Check back then.`;
}
function ageText(birthday: string | null, timeZone?: string) {
  if (!birthday) return null;
  const b = new Date(birthday);
  if (Number.isNaN(b.getTime())) return null;
  return ageLine(b, new Date(), timeZone); // by calendar date on the pet's home calendar, as the app (list 92 f, fl92 a-7)
}

/** A pet with feeding shared but nothing filled in shouldn't show an empty heading */
function hasFeedingInfo(f: NonNullable<Pet["feeding"]>) {
  return Boolean(f.foodName || f.defaultPortion || f.specialBowl || f.feedingLocation ||
    f.specialInstructions || f.instructions || f.times.length);
}

const ROUTINE_LABELS: Record<string, string> = {
  morningRoutine: "Morning", eveningRoutine: "Evening", dailyHabits: "Daily habits",
  stressIndicators: "Signs of stress", calmingTechniques: "What calms them", socialBehavior: "With people and other pets",
};

export default function SitterLinkView() {
  const [token, setToken] = useState<string | null>(null);
  const [data, setData] = useState<LinkData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // ...because this link was opened too often: the message says until when
  const [limited, setLimited] = useState(false);
  const [lastLoaded, setLastLoaded] = useState<number | null>(null);
  const havePhotos = useRef(false);
  // Check-offs made with no signal, waiting to be sent (pendingCheckOffs.ts)
  const [pending, setPending] = useState<PendingCheckOff[]>([]);
  // What happened to check-offs sent late (couldn't be saved, someone else's first)
  const [queueNote, setQueueNote] = useState<string[]>([]);
  // Sent after the link ended (shown on the ended page)
  const [savedLate, setSavedLate] = useState<PendingCheckOff[]>([]);
  const flushing = useRef(false);
  const showOutcome = useCallback((o: Outcome) => {
    setSavedLate(o.saved);
    setQueueNote(o.notes.map((n) => n.text));
  }, []);
  const flushRef = useRef<(link: string) => void>(() => {});
  const ownerRef = useRef<string | null>(null);
  // The last good load, and the 5-minute refresh that goes by it
  const loadedAt = useRef<number | null>(null);
  const refresher = useRef<ReturnType<typeof pausingRefresh> | null>(null);

  // One load at a time (loadQueue). Photos come once; refreshes keep them (they
  // were re-sent every 5 minutes). One queue per link (the hash is read once).
  const queues = useRef(new Map<string, (refresh?: boolean) => Promise<void>>());
  const load = useCallback((link: string, refresh = false) => {
    let queue = queues.current.get(link);
    if (!queue) {
      queue = loadQueue(async (isOpen) => {
        try {
          const fresh = await callFunction<LinkData>("getSitterLink", { link, v: 2, photos: !havePhotos.current, refresh: !isOpen },
            // The first load carries the pets' photos: give it longer on a slow phone
            havePhotos.current ? CALL_TIMEOUT_MS : 45_000);
          setData((prev) => {
            if (fresh.state !== "active" || !havePhotos.current || !prev || prev.state !== "active") return fresh;
            const before = new Map(prev.pets.map((p) => [p.id, p]));
            return { ...fresh, pets: fresh.pets.map((p) => ({
              ...p, photo: before.get(p.id)?.photo ?? null, medicationPhotos: before.get(p.id)?.medicationPhotos,
            })) };
          });
          if (fresh.state === "active") havePhotos.current = true;
          // The Emergency card's copy for no signal (emergencyCopy.ts); a link that no longer works keeps none
          if (fresh.state === "active") saveCopy(linkStorage(), link, emergencyCopyOf(fresh, Date.now()));
          else dropCopy(linkStorage(), link);
          ownerRef.current = fresh.ownerName;
          setLoadError(null);
          loadedAt.current = Date.now();
          setLastLoaded(loadedAt.current);
          // Back in reach: send what waited (it reloads again if anything went)
          flushRef.current(link);
        } catch (e) {
          setLoadError((e as Error).message);
          setLimited(isLimitedError(e));
          // The server is in reach and still takes check-offs: send what waited, or it
          // would wait until the page loads again, tomorrow (Fresh list 73 #3)
          if (isLimitedError(e)) flushRef.current(link);
        }
      });
      queues.current.set(link, queue);
    }
    return queue(refresh);
  }, []);

  const flush = useCallback(async (link: string) => {
    if (flushing.current || readPending(linkStorage(), link).length === 0) return;
    flushing.current = true;
    try {
      // One tab at a time (review 2026-12-02 #6); another tab's sends reach
      // this one as storage events
      const locks = typeof navigator !== "undefined" ? (navigator as { locks?: LocksLike }).locks : undefined;
      await withFlushLock(locks, linkStorage(), link, async () => {
        const result = await flushPending(linkStorage(), link, (p) => sendCheckOff(link, p), isPassingError);
        setPending(result.left);
        if (result.shows.size) setData((prev) => prev?.state === "active" ? { ...prev, pets: withSent(prev.pets, result.shows) } : prev);
        const notes = flushNotes(result, firstName(ownerRef.current));
        // An Undo sent now takes back one saved in an earlier send (review
        // 2026-12-02 #15). Kept in storage so every tab of the link shows it
        // (review 2026-12-03 #7)
        if (notes.length || result.saved.length || result.undone.length) {
          showOutcome(recordOutcome(linkStorage(), link, { saved: result.saved, unsaved: result.undone.map(pendingKey), notes }));
        }
        if (result.sent || result.refused.length) load(link, true);
      });
    } finally {
      flushing.current = false;
    }
  }, [load, showOutcome]);
  useEffect(() => { flushRef.current = (link) => { void flush(link); }; }, [flush]);

  useEffect(() => {
    // Every link's saved Emergency card past its time goes, not only this link's (review fl76 iii-3)
    sweepCopies(linkStorage(), Date.now());
    // Just the link's own 43 characters: a "." or ")" picked up when copying broke it
    const raw = window.location.hash.replace(/^#/, "");
    const link = raw.match(/^[A-Za-z0-9_-]{43}/)?.[0] ?? raw;
    setToken(link);
    setPending(readPending(linkStorage(), link));
    if (link) showOutcome(readOutcome(linkStorage(), link));
    if (!link) {
      setData({ state: "notFound", ownerName: null, sitterName: null, startDate: null });
      return;
    }
    load(link);
    // This page opens with no signal next time (/s-sw.js; list 76 #8)
    void keepForOffline("/s-sw.js", "/s");
    // Another tab of this link queued or sent one
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey(link)) setPending(readPending(linkStorage(), link));
      if (e.key === outcomeKey(link)) showOutcome(readOutcome(linkStorage(), link));
    };
    window.addEventListener("storage", onStorage);
    // The phone is back online: send any check-offs made without a signal
    const onOnline = () => load(link, true);
    window.addEventListener("online", onOnline);
    // Every 5 minutes, not while the page is hidden (a tab left open in the background
    // reloaded all day); coming back after 5 minutes or more shows what's been done since (an open)
    const auto = pausingRefresh(REFRESH_MS, {
      lastLoaded: () => loadedAt.current,
      open: () => void load(link),
      refresh: () => void load(link, true),
    });
    refresher.current = auto;
    const onVisibility = () => shouldAutoRefresh(document.visibilityState) ? auto.visible() : auto.hidden();
    document.addEventListener("visibilitychange", onVisibility);
    if (shouldAutoRefresh(document.visibilityState)) auto.start();
    return () => {
      auto.stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", onOnline);
    };
  }, [load, showOutcome]);

  // A dose stamp the server skipped as ahead of its clock (a fast phone's) counts from then, and may
  // change when a dose reads Overdue: load again at that moment, not at the next 5-minute refresh
  // (review fl67 i-3). Hidden, noted: coming back loads at once.
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (data || loadError) { setSlowLoad(false); return; }
    const t = setTimeout(() => setSlowLoad(true), SLOW_LOAD_MS);
    return () => clearTimeout(t);
  }, [data, loadError]);

  useEffect(() => {
    if (!token || !data || data.state !== "active") return;
    const wait = lateRecheckDelay(data.pets);
    if (wait === null) return;
    const t = setTimeout(() => {
      if (shouldAutoRefresh(document.visibilityState)) void load(token, true);
      else refresher.current?.missed();
    }, wait);
    return () => clearTimeout(t);
  }, [data, token, load]);

  if (!data) {
    // No signal (or no answer): the Emergency card from the last load, if this browser kept one.
    // Also while a weak signal keeps the first load waiting past a few seconds (it can take 45 s;
    // review fl76 iii-5): the page replaces it once it loads.
    const copy = (loadError || slowLoad) && token ? readCopy(linkStorage(), token, Date.now()) : null;
    if (copy) return <SavedEmergency copy={copy} error={loadError} onRetry={() => token && load(token)} />;
    return loadError ? (
      <Message heading="Couldn't load this page" text={loadError}>
        <button className="btn-coral" onClick={() => token && load(token)}>Try Again</button>
      </Message>
    ) : (
      <p className="font-inter text-(--slate-gray) text-center py-20">Loading pet care info…</p>
    );
  }

  if (data.state !== "active") {
    const owner = firstName(data.ownerName);
    const texts = {
      notFound: ["This link isn't working", "It may be incomplete. Try opening it again from the original message, or ask the person who sent it for a new one."],
      turnedOff: ["This link was turned off", `${owner} turned off this link. If you still need the info, ask ${owner} for a new one.`],
      expired: ["This link has ended", `The sit is over, so this link no longer works. Thanks for taking care of things! Ask ${owner} if you need it again.`],
      notStarted: ["This link isn't active yet", notStartedText(data.startDate, data.timeZone || undefined)],
    } as const;
    // Whoever sent it is no longer one of the pet's owners (removed as a
    // co-owner, or the pet was handed over): they didn't turn it off and can't
    // send a new one, so don't say so (2026-11-18)
    const [heading, text] = data.state === "turnedOff" && data.reason === "noLongerOwner"
      ? ["This link no longer works", `${data.ownerName ? owner : "The person who sent it"} is no longer one of the pet's owners, so the link they sent stopped working. If you're still caring for the pet, ask its owner for a new link.`]
      : texts[data.state];
    // The sit is over: the moment to offer them a binder of their own (STRATEGY E4)
    const waiting = queuedCheckOffs(pending);
    return (
      <Message heading={heading} text={text}>
        {(queueNote.length > 0 || savedLate.length > 0 || waiting.length > 0) && (
          // Check-offs made without a signal before the link ended (Fresh list 17
          // L1, decision 4): which were saved, which couldn't be, which still wait
          <div className="rounded-2xl bg-white p-5 space-y-2 shadow-xs text-left font-inter" role="status" style={{ fontSize: "0.875rem" }}>
            {savedLate.length > 0 && (
              <p style={{ color: "var(--success-green)" }}>
                ✓ Saved for {owner}: {savedLate.map((p) => p.label || (p.kind === "medication" ? "a dose" : "a meal")).join(", ")}.
              </p>
            )}
            {queueNote.map((line, i) => (
              <p key={i} style={{ color: "var(--tone-warn-text, #7A4A00)" }}>{line}</p>
            ))}
            {waiting.length > 0 && (
              <p style={{ color: "var(--amber-text, #9C5F0E)" }}>
                Not sent yet: {waiting.map((p) => p.label || (p.kind === "medication" ? "a dose" : "a meal")).join(", ")}.
                {" "}They&rsquo;ll send when you&rsquo;re back online (with this page open) for up to 3 days. If you can&rsquo;t get a signal, tell {owner}.
              </p>
            )}
          </div>
        )}
        {data.state === "expired" && (
          <div className="rounded-2xl bg-white p-5 space-y-2 shadow-xs text-center">
            <p className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "1.25rem" }}>
              Have a pet of your own?
            </p>
            <p className="font-inter text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>
              Keep their feeding, meds and vet info in one place, and hand it off to a sitter the same way.
            </p>
            <a href={NEW_OWNER_LINK("ended-page")} onClick={() => track("sitter_page_cta", { placement: "ended-page" })} className="btn-coral inline-block" style={{ padding: "12px 20px", textDecoration: "none" }}>
              Make a free binder for your pet
            </a>
          </div>
        )}
      </Message>
    );
  }

  return (
    <>
      {loadError && (
        // A refresh failed: what's shown may be out of date (it used to say nothing)
        <p className="font-inter text-center rounded-xl p-2 mb-3" role="status"
          style={{ fontSize: "0.875rem", background: "var(--tone-warn-bg, #FFF4E5)", color: "var(--tone-warn-text, #7A4A00)" }}>
          Couldn&rsquo;t refresh{lastLoaded ? `, showing what was here at ${new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(lastLoaded)}` : ""}.{" "}
          {limited && <>{loadError} You can still check things off here.{" "}</>}
          <button className="underline" onClick={() => token && load(token, true)}>Try again</button>
        </p>
      )}
      {queueNote.length > 0 && (
        <div className="font-inter text-center rounded-xl p-2 mb-3" role="alert"
          style={{ fontSize: "0.875rem", background: "var(--tone-warn-bg, #FFF4E5)", color: "var(--tone-warn-text, #7A4A00)" }}>
          {queueNote.map((line, i) => <p key={i}>{line}</p>)}
          <button className="underline" onClick={() => token ? showOutcome(clearOutcomeNotes(linkStorage(), token)) : setQueueNote([])}>OK</button>
        </div>
      )}
      <ActiveLink data={data} token={token!} onChanged={() => token && load(token, true)} onOutcome={showOutcome}
        pending={pending} onQueued={(list, sendNow) => { setPending(list); if (sendNow && token) void flush(token); }} />
    </>
  );
}

function ActiveLink({ data, token, onChanged, onOutcome, pending, onQueued }: {
  data: Extract<LinkData, { state: "active" }>; token: string; onChanged: () => void; onOutcome: (o: Outcome) => void;
  pending: PendingCheckOff[]; onQueued: (list: PendingCheckOff[], sendNow?: boolean) => void;
}) {
  const owner = firstName(data.ownerName);
  const tz = data.timeZone;
  const glucoseUnit = glucoseUnitFor(data.glucoseUnit, typeof navigator === "undefined" ? undefined : navigator.language);
  const petNames = data.pets.map((p) => p.name);
  const namesText = petNames.length <= 2 ? petNames.join(" and ") : `${petNames.slice(0, -1).join(", ")}, and ${petNames.at(-1)}`;

  // Vets across pets, without repeats: emergency vets first, then the regular
  // vet (often the first call during the day; it was left out, review item 19)
  // (emergencyCopy.ts cardVets: the order the saved copy keeps too)
  const emergencyVets = cardVets(data.pets);
  const contacts = data.emergencyContacts || [];
  const startsAt = data.startsAt || null;

  return (
    <div className="space-y-6">
      <header className="text-center space-y-3">
        <a href="https://www.petbindr.com/?utm_source=sitterlink&utm_medium=sitter-page-logo" className="inline-block" aria-label="PetBindr">
          {/* Resized by Next (about 5 KB; the file itself is 1658 wide, 77 KB). The
              offline worker keeps these too (swSource.ts kindOf) */}
          <Image src="/logo.png" alt="PetBindr" width={120} height={39} loading="eager" style={{ height: "auto", width: 120 }} />
        </a>
        <div className="flex justify-center -space-x-3">
          {data.pets.map((p) => (
            <PetPhoto key={p.id} pet={p} size={72} />
          ))}
        </div>
        <h1 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "clamp(1.625rem, 6vw, 2.125rem)" }}>
          {data.helper ? (data.sitterName?.trim() ? `Hi ${data.sitterName.trim()}!` : "Hi!") : <>Caring for {namesText}</>}
        </h1>
        {data.helper ? (
          // (Not before the start: there are no chores to tap yet, 2026-11-18 review)
          !startsAt && (
            <p className="font-inter text-(--charcoal)" style={{ fontSize: "1rem" }}>
              Here are today&apos;s chores for {namesText}. Tap each one when it&apos;s done, so {owner} knows.
            </p>
          )
        ) : (
          <p className="font-inter text-(--charcoal)" style={{ fontSize: "1rem" }}>
            {data.sitterName?.trim() ? `Hi ${data.sitterName.trim()}! ` : "Hi! "}{owner} shared everything you need here
            {data.endDate ? <>, through <strong>{fmtDay(data.endDate, tz)}</strong></> : null}.
          </p>
        )}
        {data.ownerPhone && canDial(data.ownerPhone) && (
          <a href={telHref(data.ownerPhone)} className="btn-coral" style={{ textDecoration: "none" }}>
            Call {owner}
          </a>
        )}
      </header>

      {startsAt && (
        <Card title={`Starts ${fmtDay(startsAt, tz)}`} tone="note">
          <p className="font-inter text-(--charcoal)" style={{ fontSize: "1rem" }}>
            {data.helper
              ? <>Here&rsquo;s an early look at the chores for {namesText}. You can tap them off from {fmtDay(startsAt, tz)}.</>
              : <>Here&rsquo;s an early look at the routine so you can get ready. Checking off meals and doses, and
                sending {owner} updates, start {fmtDay(startsAt, tz)}.</>}
          </p>
        </Card>
      )}

      {data.notes && (
        <Card title="This time" tone="note">
          <p className="font-inter text-(--charcoal) whitespace-pre-line" style={{ fontSize: "1rem" }}>
            {data.notes}
          </p>
          <p className="font-inter text-(--slate-gray) mt-2" style={{ fontSize: "0.875rem" }}>
            From {owner}
          </p>
        </Card>
      )}

      {data.pets.some((p) => p.today.length > 0) && (
        <Card title={data.helper ? `Today's chores, ${fmtDay(data.now, tz)}` : `Today, ${fmtDay(data.now, tz)}`}>
          <div className="space-y-5">
            {data.pets.filter((p) => p.today.length > 0).map((pet) => (
              <div key={pet.id}>
                {data.pets.length > 1 && <p className="font-inter font-semibold text-(--bindr-navy) mb-2">{pet.name}</p>}
                {/* v3 divide-y put the line on top of each row after the first; v4 puts it under each row but the last, which the overdue card's own border then hides. Kept the v3 way. */}
                <ul className="[&>li+li]:border-t [&>li+li]:border-(--mist-gray)">
                  {pet.today.map((item) => (
                    <TodayRow key={`${item.kind}-${item.id}-${item.due}`} item={item} pet={pet} tz={tz} token={token} onChanged={onChanged}
                      glucoseUnit={glucoseUnit} pending={pending} onQueued={onQueued} onOutcome={onOutcome} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      {!data.helper && data.pets.some((p) => (p.reminders || []).length > 0) && (
        // Named for the pet, not the link's maker: a co-owner's link shows
        // reminders the other owner added too (hand-check 18)
        <Card title={data.pets.length > 1 ? "Reminders" : `${data.pets[0].name}'s reminders`}>
          <p className="font-inter text-(--slate-gray) mb-3" style={{ fontSize: "0.875rem" }}>
            Due while you&apos;re looking after {data.pets.length > 1 ? "them" : data.pets[0].name}, just so you know. {data.pets.length > 1 ? "Their" : `${data.pets[0].name}'s`} family checks these off.
          </p>
          <div className="space-y-4">
            {data.pets.filter((p) => (p.reminders || []).length > 0).map((pet) => (
              <div key={pet.id}>
                {data.pets.length > 1 && <p className="font-inter font-semibold text-(--bindr-navy) mb-2">{pet.name}</p>}
                <ul className="space-y-2">
                  {(pet.reminders || []).map((r) => (
                    <li key={r.id} className="font-inter text-(--charcoal)">
                      <p>
                        <span className="font-semibold">{r.title}</span>
                        {r.done && <span className="text-(--slate-gray)"> · Done</span>}
                      </p>
                      <p className="text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>
                        {/* Set at midnight: a date with no time, "All day" like the app (Fresh list 78 #9).
                            In the pet's own zone, the one the server wrote r.time in (fl78 review #1) */}
                        {fmtDay(r.due, pet.timeZone || tz)}{isAllDay(new Date(r.due), pet.timeZone || tz) ? " · All day" : `, ${r.time}`}{r.category && r.category !== "Custom" ? ` · ${r.category}` : ""}
                      </p>
                      {r.notes && <p className="whitespace-pre-line" style={{ fontSize: "0.875rem" }}>{r.notes}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Not on helper links: they're often for kids, and the privacy policy says
          they collect only check-offs (2026-11-18 review, item 18) */}
      {!startsAt && !data.helper && <SendUpdateCard data={data} token={token} owner={owner} />}

      {data.homeAccess === true && !startsAt && !data.helper && <HomeAccessCard token={token} owner={owner} endDate={data.endDate} />}

      {/* The Emergency card (2026-12-13, as the app's): call buttons, the poison
          lines and the owner's emergency notes; the experts' pages and the kit
          list are in "First aid" further down. No first aid advice of our own. */}
      <EmergencyCallCard vets={emergencyVets} contacts={contacts} pets={data.pets} />

      {data.helper && !startsAt && !data.pets.some((p) => p.today.length > 0) && (
        <Card title={`Today's chores, ${fmtDay(data.now, tz)}`}>
          <p className="font-inter text-(--charcoal)">Nothing to do today.</p>
        </Card>
      )}

      {data.pets.map((pet) => (
        <PetCard key={pet.id} pet={pet} tz={tz} />
      ))}

      <Card title="First aid">
        <div className="space-y-5">
          <ExpertLinks links={expertLinksForAll(data.pets.map((p) => p.species))} />
          <KitChecklist species={data.pets.map((p) => p.species)} />
        </div>
      </Card>

      <footer className="text-center space-y-3 pt-2 pb-6">
        <p className="font-inter text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>
          Shared with PetBindr. Only {owner} can change what you see here.
        </p>
        {/* Every page a sitter sees is a way in (2026-11-20). It opens /app on
            Create Account for a new owner, who can add their own pet there
            (2026-11-23: it opened on Sign In, and a new account could only wait
            to be shared a pet). Tagged so sign-ups from sitter pages count. */}
        <div className="rounded-2xl bg-white p-5 space-y-2 shadow-xs">
          <p className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "1.25rem" }}>
            Have a pet of your own?
          </p>
          <p className="font-inter text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>
            Keep their feeding, meds and vet info in one place, and hand it off the way {owner} just did.
          </p>
          <a href={NEW_OWNER_LINK("sitter-page")} onClick={() => track("sitter_page_cta", { placement: "sitter-page" })} className="btn-coral inline-block" style={{ padding: "12px 20px", textDecoration: "none" }}>
            Make a free binder for your pet
          </a>
        </div>
      </footer>
    </div>
  );
}

// ---------- Send an update (note + photos) ----------

const MAX_UPDATE_PHOTOS = 4;
const MAX_NOTE = 1000;

/** A photo from the phone, shrunk to a JPEG data URL (at most 1600px on its long side) */
async function shrinkPhoto(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("That photo couldn't be opened. Try a different one.");
  }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("That photo couldn't be opened. Try a different one.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let url = canvas.toDataURL("image/jpeg", 0.8);
  if (url.length > 2_800_000) url = canvas.toDataURL("image/jpeg", 0.6);
  return url;
}

function SendUpdateCard({ data, token, owner }: { data: Extract<LinkData, { state: "active" }>; token: string; owner: string }) {
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [petIds, setPetIds] = useState<string[]>(() => data.pets.map((p) => p.id));
  const [busy, setBusy] = useState<"photos" | "sending" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function addPhotos(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setSent(false);
    const room = MAX_UPDATE_PHOTOS - photos.length;
    if (files.length > room) setError(`You can send up to ${MAX_UPDATE_PHOTOS} photos at a time.`);
    setBusy("photos");
    try {
      const added: string[] = [];
      for (const file of Array.from(files).slice(0, Math.max(0, room))) added.push(await shrinkPhoto(file));
      setPhotos((p) => [...p, ...added].slice(0, MAX_UPDATE_PHOTOS));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function send() {
    setError(null);
    setBusy("sending");
    try {
      await callFunction("sitterLinkSendUpdate", { link: token, note, photos, petIds });
      setNote("");
      setPhotos([]);
      setSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const togglePet = (id: string) =>
    setPetIds((ids) => (ids.includes(id) ? (ids.length > 1 ? ids.filter((x) => x !== id) : ids) : [...ids, id]));
  const canSend = (note.trim().length > 0 || photos.length > 0) && petIds.length > 0 && !busy;

  return (
    <Card title={`Send ${owner} an update`}>
      <div className="space-y-3">
        <p className="font-inter text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>
          A note and photos go straight to {owner} in PetBindr, with what you&rsquo;ve checked off today.
        </p>
        {data.pets.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Which pets is this about?">
            {data.pets.map((p) => {
              const on = petIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePet(p.id)}
                  aria-pressed={on}
                  className="font-inter rounded-full"
                  style={{
                    fontSize: "0.9375rem", padding: "6px 14px", minHeight: 36,
                    border: `1.5px solid ${on ? "var(--bindr-navy)" : "var(--mist-gray)"}`,
                    background: on ? "var(--navy-fill)" : "var(--input-bg, white)", color: on ? "#fff" : "var(--charcoal)",
                  }}
                >
                  {on ? "✓ " : ""}{p.name}
                </button>
              );
            })}
          </div>
        )}
        <label className="block">
          <span className="sr-only">Your note</span>
          <textarea
            className="email-input w-full"
            style={{ minHeight: 96, resize: "vertical", fontSize: "1rem" }}
            maxLength={MAX_NOTE}
            placeholder={data.helper ? "How did it go?" : `How are things going? e.g. "Long walk, ate everything, napping now."`}
            value={note}
            onChange={(e) => { setNote(e.target.value); setSent(false); }}
          />
        </label>
        {photos.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {photos.map((src, i) => (
              <div key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={`Photo ${i + 1}`} className="rounded-xl object-cover" style={{ width: 84, height: 84 }} />
                <button
                  type="button"
                  onClick={() => setPhotos((p) => p.filter((_, j) => j !== i))}
                  className="absolute -top-2 -right-2 rounded-full bg-white font-inter"
                  style={{ width: 28, height: 28, border: "1.5px solid var(--mist-gray)", fontSize: "0.875rem" }}
                  aria-label={`Remove photo ${i + 1}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => addPhotos(e.target.files)}
          />
          {photos.length < MAX_UPDATE_PHOTOS && (
            <button type="button" className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => fileInput.current?.click()} disabled={!!busy}>
              {busy === "photos" ? "Adding…" : photos.length ? "Add another photo" : "Add photos"}
            </button>
          )}
          <button type="button" className="btn-coral" style={{ padding: "10px 18px" }} onClick={send} disabled={!canSend}>
            {busy === "sending" ? "Sending…" : "Send update"}
          </button>
        </div>
        {sent && (
          <p className="font-inter" style={{ fontSize: "0.9375rem", color: "var(--success-green)" }} role="status">
            ✓ Sent. {owner} will see it in PetBindr.
          </p>
        )}
        {error && <p className="font-inter" style={{ fontSize: "0.875rem", color: "var(--error-red)" }} role="alert">{error}</p>}
      </div>
    </Card>
  );
}

const AMOUNT_TEXT: Record<"all" | "some" | "none", string> = { all: "Ate it all", some: "Ate some", none: "Didn't eat" };

function TodayRow({ item, pet, tz, token, onChanged, glucoseUnit, pending, onQueued, onOutcome }: {
  item: TodayItem; pet: Pet; tz: string; token: string; onChanged: () => void; glucoseUnit: GlucoseUnit; onOutcome: (o: Outcome) => void;
  pending: PendingCheckOff[]; onQueued: (list: PendingCheckOff[], sendNow?: boolean) => void;
}) {
  const [savedDone, setDone] = useState<Done>(item.done);
  // Tapped with no signal and not sent yet: shown as done, saying so
  const rowKey = pendingKey({ petId: pet.id, kind: item.kind, itemId: item.id, due: Date.parse(item.due) });
  const queuedEntry = savedDone ? undefined : queuedCheckOffs(pending).find((p) => pendingKey(p) === rowKey);
  const queued = Boolean(queuedEntry);
  const done: Done = savedDone ?? (queuedEntry ? {
    by: "you", at: new Date(queuedEntry.at).toISOString(),
    amount: queuedEntry.amount === "some" || queuedEntry.amount === "none" ? queuedEntry.amount : null,
    canChange: true, ...(typeof queuedEntry.glucose === "number" ? { glucose: queuedEntry.glucose } : {}),
  } : null);
  // Optional reading typed with the dose (only for a medication with readings)
  const [glucoseInput, setGlucoseInput] = useState("");
  const reading = item.tracksGlucose ? parseGlucose(glucoseInput, glucoseUnit) : ({ kind: "empty" } as const);
  const [confirming, setConfirming] = useState(false);
  // The dose being confirmed is more than EARLY_DOSE_MS away, with no card (doseCard.ts earlyDose; 2026-11-17, review:
  // any of today's doses could be marked given in the morning, and the evening
  // sitter then saw "Done" and skipped tonight's)
  const [early, setEarly] = useState(false);
  // Feeding: showing the Ate some / Didn't eat choices (before or after checking off)
  const [choosing, setChoosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isFeeding = item.kind === "feeding";
  // "Give it now": a dose from 30 minutes before it's due until it's given
  const [now, setNow] = useState(() => Date.now());
  const isDone = Boolean(done);
  useEffect(() => {
    if (isFeeding || isDone) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [isFeeding, isDone]);
  const card = isFeeding ? null : doseCard(item, Boolean(done), now);
  const giveNow = Boolean(card?.giveNow);
  const overdue = Boolean(card?.overdue);

  useEffect(() => setDone(item.done), [item.done]);
  // Undo for this link's own check-off, for 5 minutes (a tap on the wrong pet or meal)
  const undoUntil = done?.undoUntil ? Date.parse(done.undoUntil) : 0;
  const [canUndo, setCanUndo] = useState(false);
  useEffect(() => {
    const left = undoUntil - Date.now();
    setCanUndo(left > 0);
    if (left <= 0) return;
    const t = setTimeout(() => setCanUndo(false), left);
    return () => clearTimeout(t);
  }, [undoUntil]);

  async function undo() {
    if (queuedEntry) {
      // It may have reached the server (an answer that never came back): an
      // Undo is queued in its place, which undoes it there if it's there
      onQueued(undoPending(linkStorage(), token, queuedEntry), true);
      setChoosing(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await callFunction("sitterLinkCheckOff", {
        link: token, petId: pet.id, kind: item.kind, itemId: item.id, due: Date.parse(item.due), undo: true, zone,
        // Exactly the check-off this row shows, not an older one from before a move
        ...(done?.logId ? { logId: done.logId } : {}),
      });
      // Nothing queued for this row is sent after it (review 2026-12-02 #6)
      onQueued(settleRow(linkStorage(), token, { petId: pet.id, kind: item.kind, itemId: item.id, due: Date.parse(item.due) }));
      // ...and it's no longer "Saved for" the owner on the ended page (review 2026-12-03 #7)
      onOutcome(recordOutcome(linkStorage(), token, { unsaved: [rowKey] }));
      setDone(null);
      setChoosing(false);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
      onChanged();
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (!confirming) return;
    // Longer to read the early-dose warning
    const t = setTimeout(() => setConfirming(false), early ? 15000 : 4000);
    return () => clearTimeout(t);
  }, [confirming, early]);

  const label = `${pet.name}: ${item.title} (${fmtTime(item.due, tz)})`;
  // The zone this row's time is shown in, sent with the tap (review 2026-12-03 #6)
  const zone = pet.timeZone || tz;
  async function save(amount?: "all" | "some" | "none", change = false) {
    setConfirming(false);
    if (queuedEntry) {
      // Still queued: change the queued one (same tap time), sent with the queue
      // (a tap made while the queue sends is kept, not deleted with the first)
      const { amount: _old, ...rest } = queuedEntry;
      onQueued(addPending(linkStorage(), token, { ...rest, ...(amount && amount !== "all" ? { amount } : {}) }), true);
      setChoosing(false);
      return;
    }
    setSaving(true);
    setError(null);
    // This tap's ID, kept if it is queued (review 2026-12-01-fl19 #2)
    const tapId = change ? undefined : newTapId();
    try {
      const glucose = !isFeeding && reading.kind === "valid" ? reading.mgdL : null;
      const result = await callFunction<{ done: Done; already?: boolean }>("sitterLinkCheckOff", {
        link: token, petId: pet.id, kind: item.kind, itemId: item.id, due: Date.parse(item.due), zone,
        ...(tapId ? { tapId } : {}),
        ...(amount ? { amount } : {}), ...(change ? { change: true } : {}),
        ...(glucose !== null ? { glucose } : {}),
      });
      setDone(result.done);
      // A queued Undo (or another tab's queued check-off) for this row isn't
      // sent after it: it deleted this check-off (review 2026-12-02 #6)
      onQueued(settleRow(linkStorage(), token, { petId: pet.id, kind: item.kind, itemId: item.id, due: Date.parse(item.due) }));
      // Someone else gave it first: their check-off stands, and the reading wasn't saved
      if (result.already && glucose !== null) {
        setError(`${result.done?.by || "Someone"} already gave this dose, so the reading wasn't saved. Send it to the owner in an update instead.`);
      } else {
        setGlucoseInput("");
      }
      setChoosing(false);
      onChanged();
    } catch (e) {
      if (isPassingError(e) && !savedDone && !change) {
        // No signal, or a passing server error: keep it on this phone and send
        // it when back online (review #12; 2026-12-01 #6)
        const glucose = !isFeeding && reading.kind === "valid" ? reading.mgdL : null;
        onQueued(addPending(linkStorage(), token, {
          petId: pet.id, kind: item.kind, itemId: item.id, due: Date.parse(item.due), at: Date.now(), label, zone,
          ...(tapId ? { tapId } : {}),
          ...(amount ? { amount } : {}), ...(glucose !== null ? { glucose } : {}),
        }));
        setGlucoseInput("");
        setChoosing(false);
        return;
      }
      setError((e as Error).message);
      // Link ended, or the page is out of date (e.g. after midnight): reload it
      onChanged();
    } finally {
      setSaving(false);
    }
  }

  function markDone() {
    // A medication is easy to tap by accident and matters more: ask once more
    if (item.kind === "medication" && !confirming) {
      setEarly(earlyDose(item, card, Date.now()));
      setConfirming(true);
      return;
    }
    save();
  }

  const skipped = !isFeeding && done?.skipped === true;
  const photo = item.photo ?? pet.medicationPhotos?.[item.id] ?? null;
  const doneAmount: "all" | "some" | "none" = done?.amount || "all";
  // ✓ ate it all (and every medication), ◐ ate some, ✕ didn't eat
  // Darker than --alert-amber so the text is readable on white
  const doneColor = isFeeding && doneAmount !== "all" ? "var(--amber-text, #9C5F0E)" : "var(--success-green)";
  const doneMark = !isFeeding || doneAmount === "all" ? "✓" : doneAmount === "some" ? "◐" : "✕";
  // Before checking off: the two that aren't plain Done. After: the other two.
  const choices = (done ? (["all", "some", "none"] as const).filter((a) => a !== doneAmount) : (["some", "none"] as const));

  return (
    <li
      className={giveNow ? "my-2 rounded-2xl p-3" : "py-3"}
      style={giveNow ? { border: `2px solid ${overdue ? "var(--error-red)" : "var(--bindr-teal)"}`, background: "var(--pure-white)" } : undefined}
    >
      {giveNow && (
        <p className="font-inter font-semibold mb-1" style={{ fontSize: "0.875rem", color: overdue ? "var(--error-red)" : "var(--bindr-navy)" }}>
          {overdue ? `Overdue since ${fmtTime(new Date(card!.since).toISOString(), tz)}: give it now` : `Time to give ${pet.name} this`}
        </p>
      )}
      {/* Wraps when the phone's text is big: time, then what, then Done, one per line */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-16 shrink-0 font-inter text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>
          {fmtTime(item.due, tz)}
        </div>
        <div className="flex-1 min-w-32">
          <p className="font-inter font-semibold text-(--charcoal)">
            {item.kind === "medication" ? "💊 " : "🍽️ "}
            {item.title}
          </p>
          {item.detail && (
            <p className="font-inter" style={giveNow ? { fontSize: "1.125rem", fontWeight: 600, color: "var(--charcoal)" } : { fontSize: "0.875rem", color: "var(--slate-gray)" }}>
              {item.detail}
            </p>
          )}
          {!done && item.fedBeforeMove && (
            <p className="font-inter" style={{ fontSize: "0.875rem", color: "var(--amber-text, #9C5F0E)" }}>{item.fedBeforeMove}</p>
          )}
          {skipped && done && (
            <p className="font-inter" style={{ fontSize: "0.875rem", color: "var(--slate-gray)" }}>
              Skipped: {done.by} marked this dose as not given. Don&rsquo;t give it.
            </p>
          )}
          {queued && done && (
            <p className="font-inter" style={{ fontSize: "0.875rem", color: "var(--amber-text, #9C5F0E)" }} role="status">
              {doneMark} {isFeeding && doneAmount !== "all" ? `${AMOUNT_TEXT[doneAmount]} · ` : ""}Not sent yet.
              It&rsquo;ll send when you&rsquo;re back online.
            </p>
          )}
          {done && !skipped && !queued && (
            <p className="font-inter" style={{ fontSize: "0.875rem", color: doneColor }}>
              {doneMark} {isFeeding && doneAmount !== "all" ? `${AMOUNT_TEXT[doneAmount]} · ` : "Done "}
              {isFeeding && doneAmount !== "all" ? "" : "by "}
              {done.by} at {fmtTime(done.at, tz)}
              {typeof done.glucose === "number" ? ` · Glucose ${glucoseText(done.glucose, glucoseUnit)}` : ""}
            </p>
          )}
          {done && !skipped && (canUndo || queued) && !saving && (
            <button
              className="block text-left font-inter underline text-(--bindr-navy)"
              style={{ fontSize: "0.875rem", padding: "4px 0" }}
              onClick={undo}
            >
              Undo
            </button>
          )}
          {isFeeding && !choosing && !saving && (!done || done.canChange) && (
            <button
              className="block text-left font-inter underline text-(--bindr-navy)"
              style={{ fontSize: "0.875rem", padding: "4px 0" }}
              onClick={() => setChoosing(true)}
            >
              {done ? "Change how much" : "Ate some or didn't eat?"}
            </button>
          )}
          {confirming && early && !done && (
            <p className="font-inter font-semibold" style={{ fontSize: "0.875rem", color: "var(--error-red)" }} role="alert">
              This dose is for {fmtTime(item.due, tz)}, not now. Only tap Give it now if you&rsquo;re giving it early on purpose.
            </p>
          )}
          {error && <p className="font-inter" style={{ fontSize: "0.875rem", color: "var(--error-red)" }} role="alert">{error}</p>}
        </div>
        {!done && (
          <button
            className="btn-coral shrink-0"
            style={{ padding: "10px 16px", minWidth: "5.75rem", ...(confirming ? { backgroundColor: "var(--navy-fill)" } : {}) }}
            onClick={markDone}
            disabled={saving || reading.kind === "invalid"}
            aria-label={isFeeding ? `${item.title}: done, ate it all` : undefined}
          >
            {saving ? "Saving…" : confirming ? (early ? "Give it now" : "Tap to confirm") : "Done"}
          </button>
        )}
      </div>
      {item.tracksGlucose && !done && (giveNow || confirming || glucoseInput !== "") && (
        <div className="mt-2">
          <label className="flex items-center gap-2 font-inter text-(--charcoal)" style={{ fontSize: "0.9375rem" }}>
            <span>Blood glucose <span className="text-(--slate-gray)">(optional)</span></span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={glucoseInput}
              onChange={(e) => setGlucoseInput(e.target.value)}
              disabled={saving}
              className="rounded-lg border border-(--field-border) bg-(--pure-white) px-2 py-1 text-(--charcoal)"
              style={{ width: "5.5rem", fontSize: "1rem" }}
              aria-label={`Blood glucose in ${unitLabel(glucoseUnit)} (optional)`}
              aria-invalid={reading.kind === "invalid"}
              aria-describedby={reading.kind === "invalid" ? `glucose-${item.id}-${item.due}` : undefined}
            />
            <span className="text-(--slate-gray)">{unitLabel(glucoseUnit)}</span>
          </label>
          {reading.kind === "invalid" && (
            <p id={`glucose-${item.id}-${item.due}`} className="font-inter" style={{ fontSize: "0.875rem", color: "var(--error-red)" }} role="alert">
              That doesn&rsquo;t look like a reading. Check the number and the unit.
            </p>
          )}
        </div>
      )}
      {giveNow && (item.howTo || photo) && (
        <div className="mt-2 space-y-2">
          {item.howTo && (
            <p className="font-inter text-(--charcoal) whitespace-pre-line" style={{ fontSize: "1rem" }}>{item.howTo}</p>
          )}
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt={`How to give ${item.title}`} className="rounded-xl w-full" style={{ maxHeight: 260, objectFit: "contain" }} />
          )}
        </div>
      )}
      {isFeeding && choosing && (
        <div className="flex flex-wrap items-center gap-2 mt-2 sm:pl-[76px]">
          {choices.map((a) => (
            <button
              key={a}
              className="btn-ghost"
              style={{ padding: "8px 14px", fontSize: "0.9375rem" }}
              onClick={() => save(a, !!savedDone)}
              disabled={saving}
            >
              {AMOUNT_TEXT[a]}
            </button>
          ))}
          <button
            className="font-inter text-(--slate-gray)"
            style={{ fontSize: "0.875rem", padding: "8px 6px" }}
            onClick={() => setChoosing(false)}
            disabled={saving}
          >
            Cancel
          </button>
        </div>
      )}
    </li>
  );
}

/** "Every Other Day" -> "Every other day" */
function frequencyText(frequency: string | null): string | null {
  if (!frequency) return null;
  return frequency.charAt(0).toUpperCase() + frequency.slice(1).toLowerCase();
}

function PetCard({ pet, tz }: { pet: Pet; tz?: string }) {
  // the link's zone when an older server sent no pet zone, as the reminder rows (review fl93 b)
  const about = [pet.breed || pet.species, ageText(pet.birthday, pet.timeZone || tz)].filter(Boolean).join(" · ");
  const routineEntries = Object.entries(pet.routines || {}).filter(([, v]) => v);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4 mb-5">
        <PetPhoto pet={pet} size={64} />
        <div className="min-w-0">
          <h2 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "1.5rem" }}>{pet.name}</h2>
          {about && <p className="font-inter text-(--slate-gray)">{about}</p>}
        </div>
      </div>

      <div className="space-y-5">
        {pet.allergies && pet.allergies.length > 0 && (
          <Section title="⚠️ Allergies" alert>
            <ul className="space-y-1">
              {pet.allergies.map((a, i) => (
                <li key={`${i}-${a.name}`}>
                  <strong>{a.name}</strong>
                  {a.severity ? ` (${a.severity})` : ""}
                  {a.symptoms ? `: ${a.symptoms}` : ""}
                  {a.notes && <p style={{ fontSize: "0.875rem" }}>{a.notes}</p>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {pet.feeding && hasFeedingInfo(pet.feeding) && (
          <Section title="Feeding">
            {pet.feeding.foodName && <p><strong>{pet.feeding.foodName}</strong>{pet.feeding.defaultPortion ? `, ${pet.feeding.defaultPortion}` : ""}</p>}
            {pet.feeding.times.length > 0 && (
              <ul className="mt-1">
                {pet.feeding.times.map((t) => (
                  <li key={t.id}>{t.time}{t.days ? ` (${t.days})` : ""}: {t.portion || pet.feeding?.defaultPortion || t.meal}{t.notes ? ` (${t.notes})` : ""}</li>
                ))}
              </ul>
            )}
            <Detail label="Bowl" value={pet.feeding.specialBowl} />
            <Detail label="Where" value={pet.feeding.feedingLocation} />
            <Detail label="Special instructions" value={pet.feeding.specialInstructions} />
            <Detail label="Notes" value={pet.feeding.instructions} />
          </Section>
        )}

        {pet.medications && pet.medications.length > 0 && (
          <Section title="Medications">
            <ul className="space-y-2">
              {pet.medications.map((m) => (
                <li key={m.id}>
                  <strong>{m.name}</strong>{m.dosage ? `, ${m.dosage}` : ""}
                  {/* How often: an every-other-day med read as daily (review item 19) */}
                  {(m.frequency || m.times.length > 0) && (
                    <span className="text-(--slate-gray)"> · {[frequencyText(m.frequency), m.times.join(", ")].filter(Boolean).join(", ")}</span>
                  )}
                  {m.notes && <p className="text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>{m.notes}</p>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {pet.quirks && <Section title="Good to know"><p className="whitespace-pre-line">{pet.quirks}</p></Section>}

        {routineEntries.length > 0 && (
          <Section title="Routines">
            {routineEntries.map(([key, value]) => <Detail key={key} label={ROUTINE_LABELS[key] || key} value={value} />)}
          </Section>
        )}

        {pet.notes && <Section title="Notes"><p className="whitespace-pre-line">{pet.notes}</p></Section>}

        {pet.microchip && (
          <Section title="Microchip">
            <p><strong>{pet.microchip.number}</strong>{pet.microchip.provider ? ` (${pet.microchip.provider})` : ""}</p>
            {pet.microchip.registryPhone && (
              <p>Registry: {canDial(pet.microchip.registryPhone) ? <a href={telHref(pet.microchip.registryPhone)} className="text-(--bindr-navy) underline">{pet.microchip.registryPhone}</a> : pet.microchip.registryPhone}</p>
            )}
          </Section>
        )}

        {pet.vets && pet.vets.length > 0 && (
          <Section title="Vets">
            <ul className="space-y-3">
              {pet.vets.map((v) => (
                <ContactRow key={`${v.role}-${v.name}`} title={v.name} subtitle={[v.role, v.vetName, v.address].filter(Boolean).join(" · ")} phone={v.phone} />
              ))}
            </ul>
          </Section>
        )}
      </div>
    </Card>
  );
}

// The owner's home codes, only on a tap (each tap is a logged view, so the
// owner's "Recently Viewed" means someone looked, not that the page loaded).
// Not kept anywhere in the browser; hidden again with Hide.
const HOME_ACCESS_LABELS: [string, string][] = [
  ["keyLocation", "Key"], ["lockboxCode", "Lockbox code"], ["alarmCode", "Alarm code"],
  ["alarmInstructions", "Alarm instructions"], ["gateCode", "Gate code"], ["wifiSSID", "Wi-Fi network"],
  ["wifiPassword", "Wi-Fi password"], ["parkingInstructions", "Parking"], ["lightingAutomation", "Lights"],
  ["additionalNotes", "Notes"],
];

function HomeAccessCard({ token, owner, endDate }: { token: string; owner: string; endDate: string | null }) {
  const [info, setInfo] = useState<Record<string, string> | null>(null);
  // Hide the codes the moment the link's end passes, so a page left open doesn't keep showing them
  useEffect(() => {
    if (info === null || !endDate) return;
    const end = new Date(endDate).getTime();
    if (Number.isNaN(end)) return;
    const wait = end - Date.now();
    if (wait <= 0) { setInfo(null); return; }
    const t = setTimeout(() => setInfo(null), Math.min(wait, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [info, endDate]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Show and Hide swap places: keep keyboard and screen reader focus on the card's button
  const card = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const hidden = info === null;
  useEffect(() => {
    if (!moved.current) return;
    // Only a Show or Hide press moves focus: reset, so the end-of-link auto-hide doesn't
    // pull focus away from wherever the sitter is typing
    moved.current = false;
    card.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [hidden]);
  const show = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await callFunction<{ homeAccess: Record<string, string> }>("getSitterLinkHomeAccess", { link: token });
      moved.current = true;
      setInfo(result.homeAccess || {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load home access. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const rows = info ? HOME_ACCESS_LABELS.filter(([k]) => info[k]) : [];
  return (
    <Card title="Home access">
      <div ref={card}>
      {info === null ? (
        <>
          <p className="font-inter text-(--charcoal) mb-3" style={{ fontSize: "1rem" }}>
            {owner} shared how to get in (codes, key, Wi-Fi). {owner} can see each time it&rsquo;s viewed.
          </p>
          <button type="button" className="btn-coral" style={{ padding: "10px 18px" }} onClick={show} disabled={busy} aria-busy={busy}>
            {busy ? "Loading…" : "Show home access"}
          </button>
        </>
      ) : (
        <>
          {rows.length === 0 ? (
            <p className="font-inter text-(--charcoal)">{owner} hasn&rsquo;t added home access details yet.</p>
          ) : (
            <dl className="font-inter space-y-2">
              {rows.map(([k, label]) => (
                <div key={k}>
                  <dt className="text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>{label}</dt>
                  <dd className="text-(--charcoal) whitespace-pre-line" style={{ fontSize: "1rem" }}>{info[k]}</dd>
                </div>
              ))}
            </dl>
          )}
          <button type="button" className="btn-ghost mt-3" style={{ padding: "10px 16px" }} onClick={() => { moved.current = true; setInfo(null); }} aria-label="Hide home access">
            Hide
          </button>
        </>
      )}
      {error && <p className="font-inter mt-2" role="alert" style={{ color: "var(--error-red)", fontSize: "0.875rem" }}>{error}</p>}
      </div>
    </Card>
  );
}

/** The "In an emergency" card: from the link's answer, or from the copy saved on this phone */
function EmergencyCallCard({ vets, contacts, pets }: {
  vets: CopyVet[]; contacts: CopyContact[]; pets: { id: string; name: string; emergencyNotes?: string | null }[];
}) {
  return (
    <Card title="In an emergency" tone="alert">
      <div className="space-y-4" data-testid="link-emergency-card">
        <Disclaimer />
        <ul className="space-y-3">
          {vets.map((v) => (
            <ContactRow key={`${v.name}-${v.phone}`} title={v.name} subtitle={[v.role, v.address].filter(Boolean).join(" · ")} phone={v.phone} />
          ))}
          {contacts.map((c) => (
            <ContactRow key={`${c.name}-${c.phone}`} title={c.name} subtitle={c.relationship} phone={c.phone} />
          ))}
          {POISON_LINES.map((l) => (
            <ContactRow key={l.number} title={l.name} subtitle={`${l.number} · ${POISON_LINE_DETAIL}`} phone={l.number} />
          ))}
        </ul>
        {pets.filter((p) => (p.emergencyNotes || "").trim()).map((p) => (
          <div key={p.id} className="font-inter">
            <SubHeading>{pets.length > 1 ? `${p.name}'s emergency notes` : "Emergency notes"}</SubHeading>
            <p className="text-(--charcoal) whitespace-pre-line">{p.emergencyNotes!.trim()}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** No signal: the Emergency card as last loaded on this phone, said so, with the first aid kit list */
/** How long the first load may take before the saved Emergency card shows while it goes on (review fl76 iii-5) */
const SLOW_LOAD_MS = 4000;

/** `error` null: the page is still loading (a weak signal), and replaces this once it does */
function SavedEmergency({ copy, error, onRetry }: { copy: EmergencyCopy; error: string | null; onRetry: () => void }) {
  const saved = new Date(copy.savedAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="space-y-6">
      <div role="status" className="rounded-2xl p-4 font-inter space-y-2" style={{ background: "var(--tone-note-bg, #E8F4F3)", border: "1px solid var(--mist-gray)" }}>
        <p className="font-semibold text-(--charcoal)">{error === null ? "Still loading this page" : "Couldn\u2019t load this page"}</p>
        <p className="text-(--charcoal)" style={{ fontSize: "0.9375rem" }}>
          {error === null ? "The signal is slow." : error} Below is the emergency info saved on this phone ({saved}). Calls work without the internet; the rest of the page needs a connection.
        </p>
        {error !== null && <button className="btn-coral" onClick={onRetry}>Try Again</button>}
      </div>
      <EmergencyCallCard vets={copy.vets} contacts={copy.contacts} pets={copy.pets} />
      <Card title="First aid">
        <div className="space-y-5">
          <ExpertLinks links={expertLinksForAll(copy.pets.map((p) => p.species))} />
          <KitChecklist species={copy.pets.map((p) => p.species)} />
        </div>
      </Card>
    </div>
  );
}

function Card({ title, tone, children }: { title?: string; tone?: "alert" | "note"; children: React.ReactNode }) {
  return (
    <section
      className="rounded-2xl p-5 md:p-6"
      style={{
        background: tone === "alert" ? "var(--tone-alert-bg, #FEF1EE)" : tone === "note" ? "var(--tone-note-bg, #E8F4F3)" : "var(--pure-white)",
        border: "1px solid var(--mist-gray)",
      }}
    >
      {title && (
        <h2
          className="font-fraunces font-semibold mb-3"
          style={{ fontSize: "1.25rem", color: tone === "alert" ? "var(--error-red)" : "var(--bindr-navy)" }}
        >
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

function Section({ title, alert, children }: { title: string; alert?: boolean; children: React.ReactNode }) {
  return (
    <div className="font-inter text-(--charcoal) leading-relaxed" style={{ fontSize: "1rem" }}>
      <h3 className="font-semibold mb-1" style={{ color: alert ? "var(--error-red)" : "var(--bindr-navy)" }}>{title}</h3>
      {children}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <p className="mt-1">
      <span className="text-(--slate-gray)">{label}: </span>
      <span className="whitespace-pre-line">{value}</span>
    </p>
  );
}

function ContactRow({ title, subtitle, phone }: { title: string; subtitle?: string | null; phone: string | null }) {
  return (
    <li className="flex flex-wrap items-center gap-3 font-inter">
      <div className="flex-1 min-w-32">
        <p className="font-semibold text-(--charcoal)">{title}</p>
        {subtitle && <p className="text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>{subtitle}</p>}
      </div>
      {/* Nothing to dial ("ask the front desk", "x89"): the words, not a blank (review fl59 #4) */}
      {phone && !canDial(phone) && (
        <span className="shrink-0 text-(--slate-gray)" style={{ fontSize: "0.875rem" }}>{phone}</span>
      )}
      {phone && canDial(phone) && (
        <a
          href={telHref(phone)}
          aria-label={`Call ${title}, ${phone}`}
          className="shrink-0 rounded-full px-4 py-2 font-semibold"
          style={{ background: "var(--navy-fill)", color: "#fff", fontSize: "0.875rem", textDecoration: "none" }}
        >
          Call
        </a>
      )}
    </li>
  );
}

function PetPhoto({ pet, size }: { pet: Pet; size: number }) {
  const style = { width: size, height: size, border: "3px solid var(--pure-white)" } as const;
  if (pet.photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={pet.photo} alt={pet.name} className="rounded-full object-cover shadow-xs" style={style} />;
  }
  return (
    <div
      className="rounded-full flex items-center justify-center font-fraunces font-semibold shadow-xs"
      style={{ ...style, background: "var(--soft-teal)", color: "var(--bindr-navy)", fontSize: size * 0.4 }}
      role="img" aria-label={pet.name}
    >
      {pet.name.slice(0, 1)}
    </div>
  );
}

// /app opened on Create Account, with wording for someone starting their own
// binder (HomeApp reads utm_source=sitterlink); utm_* survive the analytics cleanup
const NEW_OWNER_LINK = (medium: string) => `/app?utm_source=sitterlink&utm_medium=${medium}`;

function Message({ heading, text, children }: { heading: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="text-center py-16 space-y-4">
      <h1 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "clamp(1.5rem, 6vw, 2rem)" }}>
        {heading}
      </h1>
      <p className="font-inter text-(--charcoal) leading-relaxed" style={{ fontSize: "1rem" }}>{text}</p>
      {children}
      <p className="pt-6">
        <a href="https://www.petbindr.com/?utm_source=sitterlink&utm_medium=sitter-page-footer" className="font-inter text-(--slate-gray) underline" style={{ fontSize: "0.875rem" }}>
          What is PetBindr?
        </a>
      </p>
    </div>
  );
}
