"use client";

// Sitter mode on petbindr.com/app (2026-11-20): sit invites to accept, the
// clients you're sitting for (dates, "this time" notes, call the owner, home
// and emergency info, each pet's page), and Send Visit Report with photos.
// Today's check-offs for these pets are on HomeApp's Today list. Same
// documents and rules as the iPhone app's My Clients (SitterClients.swift):
// nothing here can show or do more than the share allows.

import { useEffect, useRef, useState } from "react";
import { useFocusOnOpen } from "./focusOnOpen";
import { collection, doc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { ref, uploadBytes, deleteObject } from "firebase/storage";
import { firebase } from "./firebase";
import { NOT_SENT_YET, sendOrQueue } from "./saving";
import { awayLabels, petClockTimes, validZone } from "./today";
import {
  datesText, telHref, canDial, may, isPending, reportDoc, reportPhotoPath, fitInside, MAX_REPORT_PHOTOS, homeInfoAsks, askOneView, mergeContactGroups,
  type Client, type Sit, type ReportItem,
} from "./sitter";

/** The parts of the server's copy of a shared pet (sitterPetViews) used here */
export type PetView = { name: string; ownerId: string; coOwnerIds: string[]; species?: string; breed?: string; isDeceased?: boolean; homeTimeZone?: string };

// MARK: - Sit invites

export function SitInvites({ sits, now }: { sits: Sit[]; now: Date }) {
  const pending = sits.filter((s) => isPending(s, now));
  const [working, setWorking] = useState<string | null>(null);
  const [confirmDecline, setConfirmDecline] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function respond(sit: Sit, accept: boolean) {
    setWorking(sit.shareId);
    setError(null);
    try {
      // Only these three fields: the rules let the sitter accept or decline, nothing else
      await sendOrQueue(updateDoc(doc(firebase().db, "petShares", sit.shareId), {
        status: accept ? "active" : "declined", respondedAt: serverTimestamp(), updatedAt: serverTimestamp(),
      }));
    } catch {
      setError("Couldn't do that. Check your connection and try again.");
    } finally {
      setWorking(null);
      setConfirmDecline(null);
    }
  }

  if (pending.length === 0) return null;
  return (
    <>
      {pending.map((s) => {
        const from = s.ownerName || "Someone";
        // No copy of the pet before accepting: the share's own record of its zone
        const when = datesText(s.start, s.end, validZone(s.petTimeZone));
        return (
          <Card key={s.shareId} title={`${from} wants you to look after ${s.petName}`}>
            <p className="font-inter text-(--charcoal)">
              {when ? `${when}. ` : ""}You&apos;ll see what {from} chose to share, and you can check off {s.petName}&apos;s feedings and medications during the sit.
            </p>
            {s.ownerNotes && <p className="font-inter italic mt-2 text-(--charcoal)">“{s.ownerNotes}”</p>}
            {error && working === null && <p className="font-inter mt-2" style={{ fontSize: "15px", color: "var(--error-red)" }} role="alert">{error}</p>}
            <div className="flex flex-wrap gap-2 mt-3">
              <button className="btn-coral" style={{ padding: "10px 16px" }} disabled={!!working} onClick={() => respond(s, true)}>
                {working === s.shareId ? "One moment…" : "Accept"}
              </button>
              {confirmDecline === s.shareId ? (
                <button className="btn-ghost" style={{ padding: "10px 16px", color: "var(--error-red)" }} disabled={!!working} onClick={() => respond(s, false)}>
                  Tap to decline
                </button>
              ) : (
                <button className="btn-ghost" style={{ padding: "10px 16px" }} disabled={!!working} onClick={() => setConfirmDecline(s.shareId)}>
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

// MARK: - My clients

export function MyClients({ clients, tasks, views, uid, sitterName, reportItems }: {
  clients: Client[];
  tasks: { petId: string; done: boolean; time: Date; title: string; petName: string; timeZone?: string }[];
  views: Record<string, PetView>;
  uid: string;
  sitterName: string;
  reportItems: (petIds: string[]) => ReportItem[];
}) {
  if (clients.length === 0) return null;
  return (
    <section className="space-y-4" aria-label="My clients">
      <h2 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "24px" }}>
        {clients.length === 1 ? "Your sit" : "Your clients"}
      </h2>
      {clients.map((c) => (
        <ClientCard key={c.ownerId} client={c} tasks={tasks} views={views} uid={uid} sitterName={sitterName} reportItems={reportItems} />
      ))}
    </section>
  );
}

function ClientCard({ client: c, tasks, views, uid, sitterName, reportItems }: {
  client: Client;
  tasks: { petId: string; done: boolean; time: Date; title: string; petName: string; timeZone?: string }[];
  views: Record<string, PetView>;
  uid: string;
  sitterName: string;
  reportItems: (petIds: string[]) => ReportItem[];
}) {
  const [reporting, setReporting] = useState(false);
  const livePetIds = c.live.map((s) => s.petId);
  const next = tasks.filter((t) => livePetIds.includes(t.petId) && !t.done).slice(0, 3);
  const allSits = [...c.live, ...c.upcoming];
  // Next up's zones are Today's (each pet copy's home zone, else this browser's),
  // not the share's (review fl85 c-2)
  const nextAway = awayLabels(next.map((t) => ({ id: t.petId, tz: t.timeZone })), new Date());
  // Not a memorial pet's share: it gives no home codes or contacts (D16, list 83)
  const homeSits = allSits.filter((s) => !views[s.petId]?.isDeceased);
  const homeShared = homeSits.some((s) => may(s, "canViewHouseholdAccess"));
  const contactsShared = homeSits.some((s) => may(s, "canViewEmergencyContacts"));
  const first = c.name.split(" ")[0];
  // The pets' home zone (one household): the dates are days there
  // (the shares' petTimeZone while a pet's copy hasn't arrived)
  const clientTz = allSits.map((s) => validZone(views[s.petId]?.homeTimeZone)).find(Boolean) ||
    allSits.map((s) => validZone(s.petTimeZone)).find(Boolean);

  return (
    <Card title={c.name}>
      <p className="font-inter text-(--slate-gray)" style={{ fontSize: "15px" }}>
        {c.live.length === 0 && c.start ? `Starts ${datesText(c.start, null, clientTz).replace(/^From /, "")}` : datesText(c.start, c.end, clientTz)}
      </p>
      {c.notes.map((n) => (
        <p key={n} className="font-inter mt-2 text-(--charcoal)"><span className="font-semibold">This time: </span>{n}</p>
      ))}

      <ul className="mt-3 space-y-1">
        {allSits.map((s) => {
          const v = views[s.petId];
          const kind = [v?.species, v?.breed].filter(Boolean).join(" · ");
          return (
            <li key={s.shareId} className="font-inter">
              <a href={`#pet/${s.petId}`} className="flex items-center justify-between gap-3 py-2" style={{ textDecoration: "none", minHeight: 44 }}>
                <span>
                  <span className="font-semibold text-(--bindr-navy) underline">{v?.name || s.petName}</span>
                  {kind && <span className="text-(--slate-gray)"> · {kind}</span>}
                </span>
                <span className="text-(--slate-gray)" aria-hidden>›</span>
              </a>
            </li>
          );
        })}
      </ul>

      {next.length > 0 && (
        <div className="mt-2">
          <p className="font-inter font-semibold text-(--charcoal)" style={{ fontSize: "15px" }}>Next up{nextAway.shared ? ` (${nextAway.shared})` : ""}</p>
          <ul className="font-inter text-(--charcoal)" style={{ fontSize: "15px" }}>
            {next.map((t, i) => (
              <li key={i}>{fmtTime(t.time, t.timeZone)}{nextAway.perPet[t.petId] ? ` (${nextAway.perPet[t.petId]})` : ""} · {t.petName} · {t.title}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mt-4">
        {c.phone && canDial(c.phone) && <a className="btn-ghost" style={{ padding: "10px 16px" }} href={telHref(c.phone)}>Call {first}</a>}
        {c.live.length > 0 && !reporting && (
          <button className="btn-coral" style={{ padding: "10px 16px" }} onClick={() => setReporting(true)}>Send Visit Report</button>
        )}
      </div>

      {/* Keyed by the pets it asks about: one going into memorial (or a share ending)
          starts it again, closed, so an open panel can't keep that pet's codes (list 85 O4) */}
      {(homeShared || contactsShared) && <HomeInfo key={homeSits.map((s) => s.petId).sort().join(",")} ownerId={c.ownerId} ownerFirst={first} homeShared={homeShared} sits={homeSits} views={views} />}

      {reporting && (
        <VisitReportForm client={c} views={views} uid={uid} sitterName={sitterName} reportItems={reportItems} onClose={() => setReporting(false)} />
      )}
    </Card>
  );
}

// MARK: - Home and emergency info

type Contact = { id?: string; name?: string; relationship?: string; phoneNumber?: string; notes?: string };
type Household = {
  alarmCode?: string; alarmInstructions?: string; gateCode?: string; keyLocation?: string; wifiSSID?: string; wifiPassword?: string;
  lockboxCode?: string; parkingInstructions?: string; lightingAutomation?: string; additionalNotes?: string; emergencyContacts?: Contact[];
};

const HOME_ROWS: [keyof Household, string][] = [
  ["keyLocation", "Key"], ["lockboxCode", "Lockbox"], ["gateCode", "Gate"], ["alarmCode", "Alarm code"],
  ["alarmInstructions", "Alarm"], ["wifiSSID", "Wi-Fi"], ["wifiPassword", "Wi-Fi password"],
  ["parkingInstructions", "Parking"], ["lightingAutomation", "Lights"], ["additionalNotes", "Notes"],
];

/**
 * Through getSharedHousehold, like the app: the server checks this sitter's
 * share of each pet asked about (D15, list 83), gives contacts only unless home
 * access is on, and writes a home-info view to the owner's access log. Loaded
 * only when tapped, so the owner's log shows real looks. Pets of two owners
 * (a co-owner shared both): each owner's contacts under their pets' names.
 */
function HomeInfo({ ownerId, ownerFirst, homeShared, sits, views }: {
  ownerId: string; ownerFirst: string; homeShared: boolean; sits: Sit[]; views: Record<string, PetView>;
}) {
  const [state, setState] = useState<"closed" | "loading" | "open" | "error">("closed");
  const [house, setHouse] = useState<Household | null>(null);
  const [contactsOnly, setContactsOnly] = useState(true);
  const [contactGroups, setContactGroups] = useState<{ names: string[]; contacts: NonNullable<Household["emergencyContacts"]> }[]>([]);
  const [error, setError] = useState("");
  const [partial, setPartial] = useState("");
  // Only the newest load's answer counts, not one that Hide or a later Show left behind
  const latest = useRef(0);

  async function load() {
    const run = ++latest.current;
    setState("loading");
    try {
      const call = httpsCallable<unknown, { household: Household | null; contactsOnly?: boolean }>(firebase().functions, "getSharedHousehold");
      const asks = homeInfoAsks(sits, views, new Date());
      const answers = await askOneView(asks, (a, contactsOnly) =>
        call({ ownerId, petId: a.petId, source: "petbindr.com", ...(contactsOnly ? { contactsOnly: true } : {}) }).then((r) => r.data));
      if (run !== latest.current) return;
      const got = answers.filter((x): x is { ask: typeof asks[number]; data: { household: Household | null; contactsOnly?: boolean } } => "data" in x);
      if (got.length === 0) throw (answers[0] && "error" in answers[0] ? answers[0].error : new Error("none"));
      const withHome = got.find((x) => x.data.household && !x.data.contactsOnly);
      setHouse(withHome ? withHome.data.household : got[0].data.household);
      setContactsOnly(!withHome);
      setContactGroups(got.filter((x) => !x.ask.homeOnly).map((x) => ({ names: x.ask.names, contacts: x.data.household?.emergencyContacts || [] })));
      // A refusal (say, a pet gone into memorial) won't change on a retry: don't advise one (fl84 O6 c-1)
      const failed = answers.filter((x): x is { ask: typeof asks[number]; error: { code?: string } } => "error" in x);
      setPartial(failed.length === 0 ? "" : failed.every((x) => (x.error.code || "").includes("permission-denied"))
        ? "Some of it isn't shared with you right now." : "Some home info couldn't load. Tap Hide, then show it again.");
      setState("open");
    } catch (e) {
      if (run !== latest.current) return;
      const code = (e as { code?: string }).code || "";
      setError(code.includes("permission-denied") ? `${ownerFirst} isn't sharing home info with you right now.` : "Couldn't load it. Check your connection and try again.");
      setState("error");
    }
  }

  if (state === "closed" || state === "loading" || state === "error") {
    return (
      <div className="mt-3">
        <button className="font-inter underline text-(--bindr-navy)" style={{ padding: "8px 0", minHeight: 44 }} onClick={load} disabled={state === "loading"}>
          {state === "loading" ? "Loading…" : homeShared ? "Show home info and emergency contacts" : "Show emergency contacts"}
        </button>
        {homeShared && state === "closed" && (
          <p className="font-inter text-(--slate-gray)" style={{ fontSize: "13px" }}>{ownerFirst} can see when home info was looked at.</p>
        )}
        {state === "error" && <p className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }} role="alert">{error}</p>}
      </div>
    );
  }

  const groups = mergeContactGroups(contactGroups.map((g) => ({ ...g, contacts: g.contacts.filter((x) => (x.name || "").trim() || (x.phoneNumber || "").trim()) })));
  const contacts = groups.flatMap((g) => g.contacts);
  const rows = contactsOnly || !house ? [] : HOME_ROWS.filter(([k]) => typeof house[k] === "string" && (house[k] as string).trim());
  return (
    <div className="mt-4 rounded-xl p-4 space-y-3" style={{ background: "var(--warm-cream)" }}>
      {rows.length > 0 && (
        <div className="space-y-1 font-inter">
          <p className="font-semibold text-(--charcoal)">Home</p>
          {rows.map(([k, label]) => (
            <p key={k} className="text-(--charcoal)" style={{ fontSize: "15px" }}>
              <span className="text-(--slate-gray)">{label}: </span><span className="whitespace-pre-line">{house![k] as string}</span>
            </p>
          ))}
        </div>
      )}
      {partial && (
        <p className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }} role="status">{partial}</p>
      )}
      <div className="font-inter">
        <p className="font-semibold text-(--charcoal)">In an emergency</p>
        {contacts.length === 0 ? (
          <p className="text-(--slate-gray)" style={{ fontSize: "15px" }}>No emergency contacts saved.</p>
        ) : groups.filter((g) => g.contacts.length > 0).map((g) => (
          <div key={g.names.join("|")}>
            {/* Pets of two owners: each list under its pets' names (D15, list 83) */}
            {groups.filter((x) => x.contacts.length > 0).length > 1 && <p className="text-(--slate-gray) mt-2" style={{ fontSize: "14px" }}>For {g.names.join(", ")}</p>}
            <ul className="space-y-2 mt-1">
              {g.contacts.map((x, i) => (
                <li key={x.id || i}>
                  <p className="text-(--charcoal)">{x.name}{x.relationship ? ` · ${x.relationship}` : ""}</p>
                  {x.phoneNumber && (canDial(x.phoneNumber) ? <a className="underline text-(--bindr-navy)" href={telHref(x.phoneNumber)}>Call {x.phoneNumber}</a> : <span>{x.phoneNumber}</span>)}
                  {x.notes && <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{x.notes}</p>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <button className="font-inter underline text-(--slate-gray)" style={{ fontSize: "14px" }} onClick={() => { latest.current++; setState("closed"); setHouse(null); }}>Hide</button>
    </div>
  );
}

// MARK: - Send Visit Report

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const size = fitInside(bitmap.width, bitmap.height, 1600);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("photo"))), "image/jpeg", 0.8));
}

function VisitReportForm({ client: c, views, uid, sitterName, reportItems, onClose }: {
  client: Client; views: Record<string, PetView>; uid: string; sitterName: string;
  reportItems: (petIds: string[]) => ReportItem[]; onClose: () => void;
}) {
  const pets = c.live.map((s) => ({ id: s.petId, name: views[s.petId]?.name || s.petName }));
  const [chosen, setChosen] = useState<string[]>(pets.map((p) => p.id));
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const [notSent, setNotSent] = useState(false);

  useEffect(() => {
    const urls = photos.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [photos]);

  const picked = pets.filter((p) => chosen.includes(p.id));
  const items = reportItems(picked.map((p) => p.id));
  // Each on its own pet's home clock, as Next up (D48 b, list 89 O1)
  const clock = petClockTimes(items, new Date());

  async function send() {
    const firstView = picked[0] && views[picked[0].id];
    if (!firstView) { setError("Choose at least one pet."); return; }
    setBusy(true);
    setError(null);
    const { db, storage } = firebase();
    const reportRef = doc(collection(db, "visitReports"));
    const uploaded: string[] = [];
    try {
      for (const [i, file] of photos.slice(0, MAX_REPORT_PHOTOS).entries()) {
        const blob = await shrink(file);
        const fileRef = ref(storage, reportPhotoPath(picked[0].id, reportRef.id, i));
        await uploadBytes(fileRef, blob, { contentType: "image/jpeg", customMetadata: { uploadedBy: uid } });
        uploaded.push(`gs://${fileRef.bucket}/${fileRef.fullPath}`);
      }
      // The owners named on the first pet (the rules check them against the pet)
      const how = await sendOrQueue(setDoc(reportRef, reportDoc({
        uid, sitterName, ownerId: firstView.ownerId, coOwnerIds: firstView.coOwnerIds,
        pets: picked, note, items, photoPaths: uploaded,
      }, serverTimestamp())));
      setNotSent(how === "queued");
      setSentAt(new Date());
    } catch {
      // Don't leave the photos behind (storage.rules let the uploader remove them)
      for (const p of uploaded) { try { await deleteObject(ref(storage, p)); } catch { /* best effort */ } }
      setError("Couldn't send the report. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  // Before the early return: a hook after it ran one fewer time once the report was sent, and React threw (review fl81 c-1)
  const focusRef = useFocusOnOpen<HTMLDivElement>(!sentAt);
  if (sentAt) {
    return (
      <div className="mt-4 rounded-xl p-4 font-inter" style={{ background: "var(--warm-cream)" }} role="status">
        {notSent ? <>
          <p className="font-semibold text-(--charcoal)">Report for {c.name} saved on this device at {fmtTime(sentAt)}</p>
          <p style={{ fontSize: "14px", color: "var(--amber-text, #9C5F0E)" }}>{NOT_SENT_YET}</p>
        </> : <p className="font-semibold" style={{ color: "var(--success-green)" }}>✓ Report sent to {c.name} at {fmtTime(sentAt)}</p>}
        <button className="underline text-(--slate-gray) mt-1" style={{ fontSize: "14px" }} onClick={onClose}>Close</button>
      </div>
    );
  }

  return (
    <div ref={focusRef} className="mt-4 rounded-xl p-4 space-y-4 font-inter" style={{ background: "var(--warm-cream)" }}>
      <p className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "18px" }}>Visit report for {c.name}</p>
      {pets.length > 1 && (
        <fieldset>
          <legend className="font-semibold text-(--charcoal)" style={{ fontSize: "15px" }}>Pets</legend>
          {pets.map((p) => (
            <label key={p.id} className="flex items-center gap-3" style={{ minHeight: 44 }}>
              <input type="checkbox" style={{ width: 20, height: 20 }} checked={chosen.includes(p.id)}
                onChange={(e) => setChosen((list) => e.target.checked ? [...list, p.id] : list.filter((x) => x !== p.id))} />
              <span>{p.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div>
        <p className="font-semibold text-(--charcoal)" style={{ fontSize: "15px" }}>What you did today{clock.shared ? ` (${clock.shared})` : ""}</p>
        {items.length === 0 ? (
          <p className="text-(--slate-gray)" style={{ fontSize: "15px" }}>Nothing checked off by you yet today. Check things off on Today and they&apos;re added here.</p>
        ) : (
          <ul style={{ fontSize: "15px" }} className="text-(--charcoal)">
            {items.map((it, i) => (
              <li key={i}>{it.kind === "feeding" ? "🍽️" : "💊"} {clock.times[i]} · {it.pet} · {it.title}{it.detail ? ` · ${it.detail}` : ""}</li>
            ))}
          </ul>
        )}
      </div>
      <label className="block">
        <span className="block font-semibold text-(--charcoal) mb-1" style={{ fontSize: "15px" }}>Note</span>
        <textarea className="w-full rounded-xl px-4 py-3 text-(--charcoal)" rows={4} maxLength={2000}
          style={{ border: "1px solid var(--field-border)", background: "var(--pure-white)", fontSize: "16px" }}
          placeholder="How did it go? Walks, mood, anything the owner should know."
          value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div>
        <span className="block font-semibold text-(--charcoal) mb-1" style={{ fontSize: "15px" }}>Photos (up to {MAX_REPORT_PHOTOS})</span>
        {previews.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {previews.map((u, i) => (
              <div key={u} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt={`Photo ${i + 1}`} width={72} height={72} className="rounded-lg" style={{ objectFit: "cover", width: 72, height: 72 }} />
                <button aria-label={`Remove photo ${i + 1}`} className="absolute -top-2 -right-2 rounded-full bg-white"
                  style={{ width: 28, height: 28, border: "1px solid var(--mist-gray)" }}
                  onClick={() => setPhotos((list) => list.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
        )}
        {photos.length < MAX_REPORT_PHOTOS && (
          <label className="btn-ghost inline-block cursor-pointer" style={{ padding: "10px 16px" }}>
            Add Photos
            <input type="file" accept="image/*" multiple className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
                setPhotos((list) => [...list, ...files].slice(0, MAX_REPORT_PHOTOS));
                e.target.value = "";
              }} />
          </label>
        )}
      </div>
      {error && <p style={{ fontSize: "15px", color: "var(--error-red)" }} role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-coral" style={{ padding: "10px 16px" }} disabled={busy || picked.length === 0} onClick={send}>
          {busy ? "Sending…" : "Send Report"}
        </button>
        <button className="btn-ghost" style={{ padding: "10px 16px" }} disabled={busy} onClick={onClose}>Cancel</button>
      </div>
      <p className="text-(--slate-gray)" style={{ fontSize: "13px" }}>{c.name} and anyone who co-owns {picked.length === 1 ? "this pet" : "these pets"} get it in PetBindr.</p>
    </div>
  );
}

// MARK: - Pieces

/** In the pets' home time zone when given (as Today: a 7:00 AM Los Angeles breakfast read 10:00 AM
 *  in a New York browser, fl84 O6 c-2), else this browser's */
function fmtTime(d: Date, tz?: string) {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) });
}

function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-5 md:p-6" style={{ background: "var(--pure-white)", border: "1px solid var(--mist-gray)" }}>
      {title && <h2 className="font-fraunces font-semibold mb-2" style={{ fontSize: "20px", color: "var(--bindr-navy)" }}>{title}</h2>}
      {children}
    </section>
  );
}
