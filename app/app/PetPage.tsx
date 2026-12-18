"use client";

// A pet's page on petbindr.com/app (co-owners): what someone looking after
// the pet needs, read live from the same data as the app. Owners and co-owners
// edit most of it here (the editors below), including the pet's photo and
// health-record files (uploads.ts); sitters only read. Leaves out what a co-owner can't read
// in the app either: the owner's household (home codes, Wi-Fi, emergency
// contacts) stays theirs.

import { NeedsConnection, notKept } from "./needsConnection";
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { getBlob, ref } from "firebase/storage";
import { asImage } from "./attachments";
import { telHref, canDial } from "./sitter";
import { Files } from "./RecordFiles";
import { petPhotoJpeg, setPetPhoto, requireOnline, uploadErrorMessage } from "./uploads";
import { firebase } from "./firebase";
import { toDate, repeatSummary, fmtDueDay, validZone, withShareZone, mealClockTime, type MedicationSchedule, type MealRepeat, type FeedingSchedule } from "./today";
import { storagePath } from "./storagePath";
import { IPHONE_APP_NOT_OUT } from "./iphoneApp";
import type { AllergyDoc } from "./HealthEditors";
import dynamic from "next/dynamic";
import { useClickHold } from "./focusOnOpen";
// While an editor's code loads, the tap that opened it stays open for it (review fl88 A-2)
const LoadingText = () => { useClickHold(); return <p className="font-inter text-(--slate-gray)">Loading…</p>; };
const LoadingQuiet = () => { useClickHold(); return null; };
// Loaded on demand (list 76 #10): opened by a tap (the Emergency card, a
// record's editor) or a card further down the page (the editors), so the page itself
// draws first. All of them are kept for offline once the service worker is in control.
const EmergencyCard = dynamic(() => import("./EmergencyCard").catch(notKept), { loading: LoadingText });
const EditRecord = dynamic(() => import("./EditRecord").catch(notKept), { loading: LoadingText });
const CareEditor = dynamic(() => import("./CareEditor").catch(notKept), { loading: LoadingQuiet });
const AddToRecord = dynamic(() => import("./AddToRecord").catch(notKept), { loading: LoadingQuiet });
const VaccinesEditor = dynamic(() => import("./HealthEditors").then((m) => m.VaccinesEditor, () => NeedsConnection), { loading: LoadingQuiet });
const AllergiesEditor = dynamic(() => import("./HealthEditors").then((m) => m.AllergiesEditor, () => NeedsConnection), { loading: LoadingQuiet });
const RemindersEditor = dynamic(() => import("./HealthEditors").then((m) => m.RemindersEditor, () => NeedsConnection), { loading: LoadingQuiet });
// Loading these from here (not from a list elsewhere) gets the same files the page asks for:
// webpack can split a screen differently for another importer (seen with HealthSummary).
// SignedIn.tsx calls this for the offline copy; scripts/app-screens-test.mts checks that
// every dynamic import in this file is in it.
export const petPageParts = (): Promise<unknown>[] => [
  import("./EmergencyCard"), import("./EditRecord"), import("./CareEditor"), import("./AddToRecord"),
  import("./HealthEditors"), import("./History"), import("./HealthSummary"),
];
// Loaded when "Health Summary (print)" is tapped (list 75 #5)
const HealthSummary = dynamic(() => import("./HealthSummary").catch(notKept), { loading: LoadingText });
// Loaded when "Dose and Feeding History" is tapped (list 75 #8)
const History = dynamic(() => import("./History").catch(notKept), { loading: LoadingText });
import { frequencyLabel, wallIn, type Medication, type Schedule } from "./care";
import { latestVaccines, weightSummary, weighings, vaccineStatus, licenseLine, newest, fmtDay, fmtWeight, isWeightUnit, type HealthRecord, type License } from "./health";
import { supportsFixedStatus, fixedWord, ageCountedTo, ageLine } from "./species";

type Stamp = Parameters<typeof toDate>[0];
type Vet = { name?: string; veterinarianName?: string; phoneNumber?: string; address?: string; city?: string; state?: string; zipCode?: string };
type PetData = {
  name?: string; species?: string; breed?: string; gender?: string; isFixed?: boolean; birthday?: Stamp; isDeceased?: boolean; deceasedDate?: Stamp;
  photoURL?: string; allergies?: string[]; foodInstructions?: string; quirks?: string; notes?: string;
  // The Emergency card's notes (2026-12-13; on every sitter's copy too)
  emergencyNotes?: string;
  primaryVetClinic?: Vet | null; emergencyVetClinic?: Vet | null; secondaryEmergencyVetClinic?: Vet | null;
  microchipInfo?: { chipNumber?: string; provider?: string; registryPhone?: string } | null;
  insuranceInfo?: { provider?: string; policyNumber?: string; phone?: string } | null;
  primaryGroomer?: Groomer | null; additionalGroomers?: Groomer[] | null;
  licenses?: License[] | null;
  routinesAndBehaviors?: Record<string, string> | null;
  ownerId?: string;
  // The pet's home time zone (Fresh list 16; on the sitter's copy too)
  homeTimeZone?: string;
  // Sitter's copy only: the owners' reminders due during the sit (Fresh list 16 R2)
  sitReminders?: { id: string; title?: string; date?: Stamp; category?: string; notes?: string; isCompleted?: boolean }[];
};
type Groomer = { id?: string; businessName?: string; groomerName?: string; isMobileGroomer?: boolean; phoneNumber?: string; address?: string; city?: string; state?: string; zipCode?: string; notes?: string };
type Allergy = { id: string; allergenName?: string; severity?: string; symptoms?: string; isActive?: boolean };
type Feeding = {
  feedingInfo?: { foodName?: string; defaultPortion?: string; specialBowl?: string; feedingLocation?: string; specialInstructions?: string };
  scheduleItems?: { id: string; time?: Stamp; portion?: string; notes?: string; timesZoneRead?: string }[];
  mealDays?: Record<string, MealRepeat>;
  timesZone?: string; timesZoneRead?: string;
} | null;

/** Sitter mode: a pet someone shared with me. Read from the server's copy with
 *  only what my share allows (sitterPetViews); the rules decide the rest. */
export type SitterView = {
  uid: string; live: boolean; ownerName: string;
  /** "Can Add Health Records" on (with Health Records) and the sit is on (list 75 #11) */
  canAddRecords?: boolean;
  /** Who shared it, and whether the share has Emergency Contacts on (the Emergency card) */
  ownerId?: string; contacts?: boolean;
  /** The share's petTimeZone (raw): the pet's days while its copy has no homeTimeZone */
  petTimeZone?: string;
};

export default function PetPage({ petId, onBack, sitter }: { petId: string; onBack: () => void; sitter?: SitterView }) {
  const { db, storage } = firebase();
  const [petDoc, setPet] = useState<PetData | null | undefined>(undefined);
  // A sitter's copy with no zone reads on the share's, applied here and not in the listener, which
  // subscribes once per pet: a share zone that arrives later is used at once (review fl94 b-1)
  const shareZone = sitter?.petTimeZone;
  const pet = useMemo(() => (petDoc ? withShareZone(petDoc, shareZone) : petDoc), [petDoc, shareZone]);
  const [allergies, setAllergies] = useState<Allergy[]>([]);
  const [meds, setMeds] = useState<MedicationSchedule[]>([]);
  const [feeding, setFeeding] = useState<Feeding>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  // Lists whose read failed (owners and co-owners): said on the page, not shown as empty
  // (list 75 #4). A sitter's share can hide lists on purpose, so not for sitters.
  const [failed, setFailed] = useState<string[]>([]);
  const [summary, setSummary] = useState(false);
  const [history, setHistory] = useState(false);
  const [emergency, setEmergency] = useState(false);
  // The pet's photo from the website (Fresh list 22 #9). It's always
  // profile.jpg, so photoURL doesn't change: `photoVersion` loads it again.
  const [photoVersion, setPhotoVersion] = useState(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoPicker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const base = `pets/${petId}`;
    // Start empty, and empty again when a read is refused: going from one pet to
    // another kept the first pet's lists where the second's were refused (a
    // sitter whose share hides medications saw the previous pet's medications)
    setPet(undefined); setAllergies([]); setMeds([]); setFeeding(null); setRecords([]); setFailed([]);
    const fail = (what: string) => { if (!sitter) setFailed((f) => f.includes(what) ? f : [...f, what]); };
    const stops = [
      onSnapshot(sitter ? doc(db, "sitterPetViews", sitter.uid, "sharedPets", petId) : doc(db, base), (s) => setPet(s.exists() ? (s.data() as PetData) : null), () => setPet(null)),
      onSnapshot(collection(db, `${base}/allergies`), (s) => setAllergies(s.docs.map((d) => ({ ...(d.data() as Allergy), id: d.id }))), () => { setAllergies([]); fail("allergies"); }),
      onSnapshot(collection(db, `${base}/medicationSchedules`), (s) => setMeds(s.docs.map((d) => ({ ...(d.data() as MedicationSchedule), id: d.id }))), () => { setMeds([]); fail("medications"); }),
      onSnapshot(doc(db, `${base}/feedingSchedule/schedule`), (s) => setFeeding(s.exists() ? (s.data() as Feeding) : null), () => { setFeeding(null); fail("feeding times"); }),
      onSnapshot(collection(db, `${base}/healthRecords`), (s) => setRecords(s.docs.map((d) => ({ ...(d.data() as HealthRecord), id: d.id }))), () => { setRecords([]); fail("health records"); }),
    ];
    return () => stops.forEach((s) => s());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, petId, sitter?.uid]);

  // Photos load through Storage, so storage.rules decide (the files have no
  // public link: the access keys were removed on purpose).
  useEffect(() => {
    const path = storagePath(pet?.photoURL);
    setPhoto(null);
    if (!path) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    getBlob(ref(storage, path))
      .then((b) => { if (cancelled) return; objectUrl = URL.createObjectURL(asImage(b)); setPhoto(objectUrl); })
      .catch(() => {});
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [storage, pet?.photoURL, photoVersion]);

  async function changePhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true); setPhotoError(null);
    try {
      requireOnline();
      if (!file.type.startsWith("image/") || file.type === "image/svg+xml") throw new UploadRefusedPhoto();
      await setPetPhoto(storage, db, petId, await petPhotoJpeg(file));
      setPhotoVersion((v) => v + 1);
    } catch (e) {
      setPhotoError(e instanceof UploadRefusedPhoto ? "That isn't a photo. Pick a JPEG or PNG." : uploadErrorMessage(e));
    } finally {
      setPhotoBusy(false);
      if (photoPicker.current) photoPicker.current.value = "";
    }
  }

  useEffect(() => { window.scrollTo(0, 0); setSummary(false); setHistory(false); setEmergency(false); }, [petId]);

  if (pet === undefined) return <p className="font-inter text-(--slate-gray)">Loading…</p>;
  if (pet === null) {
    return (
      <div className="space-y-4">
        <BackButton onBack={onBack} />
        <Card title="Not available">
          <p className="font-inter">
            {sitter
              ? "This pet's details aren't ready yet. Go back and open it again in a minute."
              : "This pet isn't shared with you anymore."}
          </p>
        </Card>
      </div>
    );
  }

  const name = pet.name || "Pet";
  const activeAllergies = [
    ...allergies.filter((a) => a.isActive !== false),
    // Allergies from first-pet setup, stored on the pet before the allergy list existed
    ...(pet.allergies || []).filter((n) => n.trim() && !allergies.some((a) => (a.allergenName || "").toLowerCase() === n.trim().toLowerCase()))
      .map((n, i) => ({ id: `legacy-${i}`, allergenName: n.trim() } as Allergy)),
  ].sort((a, b) => Number(b.severity === "Life-Threatening") - Number(a.severity === "Life-Threatening"));
  const activeMeds = meds.filter((m) => m.isActive !== false).sort((a, b) => (a.medicationName || "").localeCompare(b.medicationName || ""));
  const vets: [string, Vet | null | undefined][] = [
    ["Regular vet", pet.primaryVetClinic], ["Emergency vet", pet.emergencyVetClinic], ["Backup emergency vet", pet.secondaryEmergencyVetClinic],
  ];
  const shownVets = vets.filter(([, v]) => v && (v.name || "").trim());
  const routines = routineRows(pet.routinesAndBehaviors);
  const info = feeding?.feedingInfo;
  // Meal and dose times on the pet's home clock, not the browser's (hand-check 19 finding 3)
  const tz = validZone(pet.homeTimeZone);
  // On the schedule's clock while a home-zone move is still reaching it (mealClockTime)
  const mealAt = (it: { time?: Stamp; timesZoneRead?: string }) => { const d = toDate(it.time); return d ? mealClockTime(d, feeding, tz, it) : d; };
  const items = [...(feeding?.scheduleItems || [])].sort((a, b) => minutes(mealAt(a), tz) - minutes(mealAt(b), tz));
  const user = firebase().auth.currentUser;
  const owner = !sitter && !!user;
  // Owners and co-owners change vaccines, allergies, weights and visits here (not for a pet that died)
  const editsHealth = owner && !pet.isDeceased;
  const groomers = [pet.primaryGroomer, ...(pet.additionalGroomers || [])].filter((g): g is Groomer => !!g && !!(g.businessName || "").trim());
  const licenseNow = new Date();
  const licenses = (pet.licenses || []).filter((l) => (l.licenseNumber || "").trim() || toDate(l.expirationDate));

  if (summary && owner) {
    return (
      <HealthSummary name={name}
        identity={summaryIdentity(pet)}
        chip={(pet.microchipInfo?.chipNumber || "").trim() || undefined} photo={photo}
        allergies={activeAllergies} meds={activeMeds} records={records} deceased={!!pet.isDeceased}
        vet={pet.primaryVetClinic} onClose={() => setSummary(false)} />
    );
  }

  if (emergency && !pet.isDeceased && (sitter || user)) {
    return (
      <EmergencyCard petId={petId} pet={pet} uid={sitter ? sitter.uid : user!.uid}
        sitter={sitter ? { ownerId: sitter.ownerId || "", contacts: !!sitter.contacts } : undefined}
        onClose={() => { setEmergency(false); window.scrollTo(0, 0); }} />
    );
  }

  return (
    <div className="space-y-5">
      <BackButton onBack={onBack} />

      <header className="flex items-center gap-4">
        <div className="shrink-0 rounded-full overflow-hidden flex items-center justify-center"
          style={{ width: 88, height: 88, background: "var(--mist-fill)" }}>
          {photo
            // eslint-disable-next-line @next/next/no-img-element -- signed photo URL expires; next/image would proxy and cache it
            ? <img src={photo} alt={name} width={88} height={88} style={{ objectFit: "cover", width: 88, height: 88 }} />
            : <span className="font-fraunces text-(--bindr-navy)" style={{ fontSize: 34 }}>{name.slice(0, 1)}</span>}
        </div>
        <div className="min-w-0">
          <h1 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "clamp(26px, 6vw, 34px)" }}>{name}</h1>
          <p className="font-inter text-(--charcoal)">{[pet.species, pet.breed].filter(Boolean).join(" · ")}</p>
          {details(pet) && <p className="font-inter text-(--slate-gray)" style={{ fontSize: "15px" }}>{details(pet)}</p>}
        </div>
      </header>

      {owner && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" style={{ padding: "8px 14px" }} onClick={() => setSummary(true)}>Health Summary (print)</button>
          {!pet.isDeceased && (
            <>
              <input ref={photoPicker} type="file" accept="image/*" hidden onChange={(e) => changePhoto(e.target.files?.[0])}
                aria-label={`Choose a photo of ${name}`} />
              <button className="btn-ghost" style={{ padding: "8px 14px" }} disabled={photoBusy} onClick={() => photoPicker.current?.click()}>
                {photoBusy ? "Uploading…" : pet.photoURL ? "Change Photo" : "Add a Photo"}
              </button>
            </>
          )}
        </div>
      )}
      {failed.length > 0 && (
        <p className="font-inter" role="alert" style={{ fontSize: "15px", color: "var(--error-red)" }}>
          Couldn&apos;t load {name}&apos;s {failed.join(", ")}, so {failed.length === 1 ? "it isn't" : "they aren't"} shown below. Reload the page to try again.
        </p>
      )}
      {owner && photoError && <p className="font-inter" role="alert" style={{ fontSize: "14px", color: "var(--error-red)" }}>{photoError}</p>}

      {sitter && (
        <p className="font-inter rounded-xl px-4 py-3 text-(--charcoal)" style={{ background: "var(--pure-white)", border: "1px solid var(--mist-gray)", fontSize: "15px" }}>
          {sitter.live
            ? `Shared with you by ${sitter.ownerName || "the owner"}. Check things off on Today.`
            : `Your sit hasn't started yet. You can read ${name}'s routine now; check-offs open when it starts.`}
        </p>
      )}

      {/* The Emergency card (2026-12-13), near the top as in the app: everyone with the pet */}
      {!pet.isDeceased && (sitter || user) && <EmergencyEntry onOpen={() => setEmergency(true)} />}

      {/* Owners and co-owners: one list to read and change (list 75 #10) */}
      {editsHealth && (
        <AllergiesEditor petId={petId} allergies={allergies as AllergyDoc[]}
          legacy={activeAllergies.filter((a) => a.id.startsWith("legacy-")).map((a) => a.allergenName || "")} />
      )}
      {!editsHealth && activeAllergies.length > 0 && (
        <Card title="Allergies" tone={activeAllergies.some((a) => a.severity === "Life-Threatening") ? "alert" : undefined}>
          <ul className="space-y-2">
            {activeAllergies.map((a) => (
              <li key={a.id} className="font-inter">
                <span className="font-semibold" style={{ color: a.severity === "Life-Threatening" ? "var(--error-red)" : "var(--charcoal)" }}>
                  {a.allergenName}{a.severity && a.severity !== "Unspecified" ? ` (${a.severity.toLowerCase()})` : ""}
                </span>
                {a.symptoms && <span className="text-(--slate-gray)"> · Signs: {a.symptoms}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {activeMeds.length > 0 && (
        <Card title="Medications">
          <ul className="space-y-3">
            {activeMeds.map((m) => (
              <li key={m.id} className="font-inter">
                <p className="font-semibold text-(--charcoal)">{m.medicationName}</p>
                <p className="text-(--charcoal)" style={{ fontSize: "15px" }}>{medLine(m, tz)}</p>
                {(m as { notes?: string }).notes && <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{(m as { notes?: string }).notes}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {owner && (meds.length > 0 || items.length > 0) && (
        <Card title="Dose and Feeding History">
          {history ? (
            <History petId={petId} petName={name} timeZone={tz} medications={meds} feeding={feeding as FeedingSchedule} canEdit={owner} />
          ) : (
            <div className="font-inter space-y-2">
              <p className="text-(--slate-gray)" style={{ fontSize: "15px" }}>
                Who gave each dose and meal, and when, for the last 90 days: late, skipped and missed ones too. Handy for vet visits.
              </p>
              <button className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} onClick={() => setHistory(true)}>Show History</button>
            </div>
          )}
        </Card>
      )}

      {editsHealth && <VaccinesEditor petId={petId} uid={user!.uid} records={records} />}

      <HealthCard records={records} deceased={!!pet.isDeceased} editPetId={editsHealth ? petId : undefined} vaccinesElsewhere={editsHealth} />

      {(items.length > 0 || info?.foodName || pet.foodInstructions) && (
        <Card title="Feeding">
          <div className="space-y-3 font-inter">
            {info?.foodName && <p className="font-semibold text-(--charcoal)">Food: {info.foodName}</p>}
            {items.length > 0 && (
              <ul className="space-y-2">
                {items.map((it) => (
                  <li key={it.id} className="flex gap-3">
                    <span className="w-20 shrink-0 text-(--slate-gray)" style={{ fontSize: "15px" }}>{fmtTime(mealAt(it), tz)}</span>
                    <span className="text-(--charcoal)">
                      {it.portion || info?.defaultPortion || "—"}
                      {repeatSummary(feeding?.mealDays?.[it.id]) && <span className="block text-(--slate-gray)" style={{ fontSize: "14px" }}>{repeatSummary(feeding?.mealDays?.[it.id])}</span>}
                      {it.notes && <span className="block text-(--slate-gray)" style={{ fontSize: "14px" }}>{it.notes}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {info?.specialBowl && <Labeled label="Bowl" value={info.specialBowl} />}
            {info?.feedingLocation && <Labeled label="Where" value={info.feedingLocation} />}
            {info?.specialInstructions && <Labeled label="Special instructions" value={info.specialInstructions} />}
            {/* older summary of the same schedule: only when there is no schedule */}
            {pet.foodInstructions && items.length === 0 && !info?.foodName && <Labeled label="Instructions" value={pet.foodInstructions} />}
          </div>
        </Card>
      )}

      {(shownVets.length > 0 || groomers.length > 0) && (
        <Card title={groomers.length === 0 ? "Vets" : shownVets.length === 0 ? (groomers.length === 1 ? "Groomer" : "Groomers") : "Vets & Grooming"}>
          <ul className="space-y-4">
            {shownVets.map(([label, v]) => {
              const address = fullAddress(v!);
              return (
                <li key={label} className="font-inter">
                  <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{label}</p>
                  <p className="font-semibold text-(--charcoal)">{v!.name}{v!.veterinarianName ? `, ${v!.veterinarianName}` : ""}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                    {v!.phoneNumber && (canDial(v!.phoneNumber) ? <a className="inline-flex items-center min-h-11 underline text-(--bindr-navy)" href={telHref(v!.phoneNumber)}>Call {v!.phoneNumber}</a> : <span>{v!.phoneNumber}</span>)}
                    {address && <a className="inline-flex items-center min-h-11 underline text-(--bindr-navy)" target="_blank" rel="noreferrer"
                      href={`https://maps.google.com/?q=${encodeURIComponent(`${v!.name} ${address}`)}`}>Directions</a>}
                  </div>
                  {address && <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{address}</p>}
                </li>
              );
            })}
            {/* The groomer (list 75 #10; on a sitter's copy when they may see vets, as in the app) */}
            {groomers.map((g, i) => {
              const address = fullAddress(g);
              return (
                <li key={`groomer-${g.id || i}`} className="font-inter">
                  <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{g.isMobileGroomer ? "Mobile groomer" : "Groomer"}</p>
                  <p className="font-semibold text-(--charcoal)">{g.businessName}{g.groomerName ? `, ${g.groomerName}` : ""}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                    {g.phoneNumber && (canDial(g.phoneNumber) ? <a className="inline-flex items-center min-h-11 underline text-(--bindr-navy)" href={telHref(g.phoneNumber)}>Call {g.phoneNumber}</a> : <span>{g.phoneNumber}</span>)}
                    {address && !g.isMobileGroomer && <a className="inline-flex items-center min-h-11 underline text-(--bindr-navy)" target="_blank" rel="noreferrer"
                      href={`https://maps.google.com/?q=${encodeURIComponent(`${g.businessName} ${address}`)}`}>Directions</a>}
                  </div>
                  {address && <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{address}</p>}
                  {(g.notes || "").trim() && <p className="text-(--slate-gray) whitespace-pre-line" style={{ fontSize: "14px" }}>{g.notes}</p>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {(routines.length > 0 || pet.quirks) && (
        <Card title="Routines & Behavior">
          <div className="space-y-2">
            {routines.map(([label, value]) => <Labeled key={label} label={label} value={value} />)}
            {pet.quirks && <Labeled label="Quirks" value={pet.quirks} />}
          </div>
        </Card>
      )}

      {(pet.microchipInfo?.chipNumber || pet.insuranceInfo?.provider || licenses.length > 0) && (
        <Card title={licenses.length ? (pet.microchipInfo?.chipNumber || pet.insuranceInfo?.provider ? "ID, Licenses & Insurance" : "Licenses") : "ID & Insurance"}>
          <div className="space-y-2">
            {pet.microchipInfo?.chipNumber && (
              <Labeled label="Microchip" value={[pet.microchipInfo.chipNumber, pet.microchipInfo.provider].filter(Boolean).join(" · ")} />
            )}
            {pet.microchipInfo?.registryPhone && <Labeled label="Chip registry" value={pet.microchipInfo.registryPhone} />}
            {pet.insuranceInfo?.provider && (
              <Labeled label="Insurance" value={[pet.insuranceInfo.provider, pet.insuranceInfo.policyNumber && `policy ${pet.insuranceInfo.policyNumber}`, pet.insuranceInfo.phone].filter(Boolean).join(" · ")} />
            )}
            {/* Licenses (list 75 #10): on a sitter's copy only with license info allowed, as in the app */}
            {licenses.map((l, i) => {
              const line = licenseLine(l, licenseNow);
              return (
                <p key={l.id || i} className="font-inter text-(--charcoal)">
                  <span className="text-(--slate-gray)">{line.title}</span>
                  {line.detail && <span style={line.state ? { color: line.state === "expired" ? "var(--error-red)" : "var(--amber-text, #9C5F0E)", fontWeight: 600 } : undefined}> · {line.detail}</span>}
                  {line.state === "soon" && <span className="text-(--slate-gray)"> (renew soon)</span>}
                </p>
              );
            })}
          </div>
        </Card>
      )}

      {sitter && (pet.sitReminders || []).length > 0 && (
        <Card title={`${name}'s reminders`}>
          <p className="font-inter text-(--slate-gray) mb-2" style={{ fontSize: "14px" }}>
            Due during your sit, just so you know. {name}&apos;s family checks these off.
          </p>
          <ul className="space-y-2">
            {(pet.sitReminders || []).map((r) => {
              const d = toDate(r.date);
              return (
                <li key={r.id} className="font-inter text-(--charcoal)">
                  <p><span className="font-semibold">{r.title || "Reminder"}</span>{r.isCompleted ? <span className="text-(--slate-gray)"> · Done</span> : null}</p>
                  <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>
                    {/* On the pet's home clock, like the app (review 2026-12-01 #15) */}
                    {d ? fmtDueDay(d, validZone(pet.homeTimeZone)) : ""}
                    {r.category && r.category !== "Custom" ? ` · ${r.category}` : ""}
                  </p>
                  {r.notes && <p className="whitespace-pre-line" style={{ fontSize: "14px" }}>{r.notes}</p>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {pet.notes && <Card title="Notes"><p className="font-inter text-(--charcoal) whitespace-pre-line">{pet.notes}</p></Card>}

      {/* A sitter the owner lets add health records, while the sit is on (list 75 #11) */}
      {sitter?.canAddRecords && sitter.live && !pet.isDeceased && (
        <AddToRecord petId={petId} petName={name} uid={sitter.uid} sitter={{ ownerName: sitter.ownerName }}
          regularVet={pet.primaryVetClinic?.name || ""} notes=""
          lastUnit={((u) => isWeightUnit(u) ? u : "lbs")(weightSummary(records, new Date())?.latest.unit)} />
      )}

      {!sitter && !pet.isDeceased && firebase().auth.currentUser && (
        <AddToRecord petId={petId} petName={name} uid={firebase().auth.currentUser!.uid}
          regularVet={pet.primaryVetClinic?.name || ""} notes={pet.notes || ""}
          lastUnit={((u) => isWeightUnit(u) ? u : "lbs")(weightSummary(records, new Date())?.latest.unit)} />
      )}

      {!sitter && !pet.isDeceased && firebase().auth.currentUser && (
        <CareEditor petId={petId} petName={name} schedule={feeding as Schedule} meds={meds as unknown as Medication[]} timeZone={tz} />
      )}

      {editsHealth && (
        <>
          <RemindersEditor petId={petId} uid={user!.uid} petName={name} petOwnerId={String(pet.ownerId || "")} timeZone={validZone(pet.homeTimeZone)} />
        </>
      )}

      <p className="font-inter text-center text-(--slate-gray)" style={{ fontSize: "14px" }}>
        {sitter
          ? `You see what ${sitter.ownerName || "the owner"} chose to share. Something missing? Ask them to change what you can see.`
          : pet.isDeceased
            ? `Vet details and other kinds of health records (lab results, dental, documents) are added in the PetBindr iPhone app. ${IPHONE_APP_NOT_OUT}`
            : `Vets and emergency contacts are edited on the Emergency card. Additional vets and other kinds of health records (lab results, dental, documents) are added in the PetBindr iPhone app. ${IPHONE_APP_NOT_OUT}`}
      </p>
    </div>
  );
}

class UploadRefusedPhoto extends Error {}

// MARK: - Wording

/** What the age counts to: the date of death for a memorial pet (as the app's Pet.ageCountedTo) */
function ageEnd(pet: Pick<PetData, "isDeceased" | "deceasedDate">): Date {
  return ageCountedTo(pet.isDeceased, toDate(pet.deceasedDate));
}

function details(pet: Pick<PetData, "gender" | "isFixed" | "species" | "birthday" | "isDeceased" | "deceasedDate" | "homeTimeZone">): string {
  const tz = validZone(pet.homeTimeZone); // ages count on the pet's home calendar (review fl92 a-7)
  const parts: string[] = [];
  if (pet.gender && pet.gender !== "Unknown") parts.push(pet.gender);
  if (typeof pet.isFixed === "boolean") {
    const word = fixedWord(pet.species, pet.gender, pet.isFixed, toDate(pet.birthday), ageEnd(pet), tz);
    parts.push(word[0].toUpperCase() + word.slice(1));
  }
  const born = toDate(pet.birthday);
  if (born) {
    parts.push(ageLine(born, ageEnd(pet), tz)); // as the app's age line: "3 years old", "8 months old"
  }
  return parts.join(" · ");
}

/** As the app's Health Summary: "Dog, Beagle • Male, neutered • 7 years old" */
function summaryIdentity(pet: PetData): string {
  const parts = [[pet.species, pet.breed].filter((x, i, a) => x && x.trim() && !(i === 1 && x.trim().toLowerCase() === (a[0] || "").trim().toLowerCase())).join(", ")];
  if (pet.gender && pet.gender !== "Unknown") {
    let g = pet.gender;
    const fixable = supportsFixedStatus(pet.species);
    if (typeof pet.isFixed === "boolean" && fixable) {
      g += `, ${fixedWord(pet.species, pet.gender, pet.isFixed, toDate(pet.birthday), ageEnd(pet), validZone(pet.homeTimeZone))}`;
    }
    parts.push(g);
  }
  const age = details({ birthday: pet.birthday, isDeceased: pet.isDeceased, deceasedDate: pet.deceasedDate, homeTimeZone: pet.homeTimeZone });
  if (age) parts.push(age.toLowerCase().replace(/^under 1/, "under 1"));
  return parts.filter(Boolean).join(" • ");
}

function medLine(m: MedicationSchedule, tz?: string): string {
  // On the schedule's clock (a home-zone move the server hasn't applied yet)
  const times = (m.scheduledTimes || []).map(toDate).filter((d): d is Date => !!d).map((d) => mealClockTime(d, m, tz))
    .sort((a, b) => minutes(a, tz) - minutes(b, tz)).map((d) => fmtTime(d, tz));
  return [m.dosage, frequencyLabel(m.frequency), times.length ? `at ${times.join(", ")}` : ""].filter(Boolean).join(" · ");
}

function routineRows(r: Record<string, string> | null | undefined): [string, string][] {
  if (!r) return [];
  const rows: [string, string][] = [
    ["Morning", r.morningRoutine], ["Evening", r.eveningRoutine], ["Daily habits", r.dailyHabits],
    ["Stress signs", r.stressIndicators], ["Calming tips", r.calmingTechniques], ["With others", r.socialBehavior],
  ];
  return rows.filter(([, v]) => (v || "").trim()) as [string, string][];
}

function fullAddress(v: Vet): string {
  const stateZip = [v.state, v.zipCode].map((s) => (s || "").trim()).filter(Boolean).join(" ");
  return [v.address, v.city, stateZip].map((s) => (s || "").trim()).filter(Boolean).join(", ");
}

function minutes(d: Date | null, tz?: string): number { if (!d) return 0; const w = wallIn(d, tz); return w.h * 60 + w.mi; }
function fmtTime(d: Date | null, tz?: string): string { return d ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) }) : ""; }

// MARK: - Health

/** `vaccinesElsewhere`: the vaccines editor lists them (owners), so not here too (list 75 #10) */
function HealthCard({ records, deceased, editPetId, vaccinesElsewhere }: { records: HealthRecord[]; deceased: boolean; editPetId?: string; vaccinesElsewhere?: boolean }) {
  // Owners and co-owners add and remove files here (Fresh list 22 #9)
  const edit = (id: string, label: string) => (editPetId ? { petId: editPetId, recordId: id, label } : undefined);
  const [now] = useState(() => new Date());
  const [all, setAll] = useState(false);
  // The weight or visit being changed (list 75 #10), and what the last change did
  const [editing, setEditing] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (records.length === 0) return null;
  const vaccines = vaccinesElsewhere ? [] : latestVaccines(records, now, deceased);
  const weight = weightSummary(records, now);
  const limit = all ? 50 : 3;
  const weights = weighings(records);
  const visits = newest(records, "Vet Visit", limit);
  const editing_ = editing ? records.find((r) => r.id === editing) : undefined;
  const editLink = (r: HealthRecord, what: string) => editPetId && (
    <button className="underline text-(--bindr-navy) shrink-0" style={{ fontSize: "15px" }} onClick={() => { setEditing(r.id); setDone(null); }}
      aria-label={`Edit ${what}`}>Edit</button>
  );
  const editor = (r: HealthRecord) => editPetId && editing_ && editing_.id === r.id
    ? <li key={r.id}><EditRecord petId={editPetId} record={editing_} onClose={(d) => { setEditing(null); if (d) setDone(d); }} /></li> : null;
  const prescriptions = newest(records, "Medication", limit);
  const labs = newest(records, "Lab Result", limit);
  const dental = newest(records, "Dental", limit);
  const documents = newest(records, "Document", limit);
  const more = weights.length > 4 || ["Vet Visit", "Medication", "Lab Result", "Dental", "Document"].some((t) => records.filter((r) => r.type === t).length > 3);
  if (!vaccines.length && !weights.length && records.every((r) => ["Vaccination", "Weight"].includes(r.type || "")) && !done) return null;
  return (
    <Card title="Health">
      <div className="space-y-5 font-inter">
        {done && <p style={{ fontSize: "15px", color: "var(--success-green)" }} role="status">✓ {done}</p>}
        {vaccines.length > 0 && (
          <Sub title="Vaccines">
            <ul className="space-y-2">
              {vaccines.map((v) => (
                <li key={v.id}>
                  <p className="font-semibold text-(--charcoal)">{v.name}</p>
                  <p style={{ fontSize: "15px" }}>
                    <span className="text-(--slate-gray)">Given {fmtDay(v.given)} · </span>
                    <span style={{ color: vaccineStatus(v.status, v.nextDue).color, fontWeight: 600 }}>{vaccineStatus(v.status, v.nextDue).text}</span>
                  </p>
                  <Files files={v.attachments} edit={edit(v.id, `the ${v.name} record`)} />
                </li>
              ))}
            </ul>
          </Sub>
        )}

        {weight && (
          <Sub title="Weight">
            <p className="text-(--charcoal)">
              <span className="font-semibold" style={{ fontSize: "18px" }}>{fmtWeight(weight.latest.value, weight.latest.unit)}</span>
              <span className="text-(--slate-gray)"> on {fmtDay(weight.latest.date)}</span>
            </p>
            {weight.change && (
              <p style={{ fontSize: "15px", color: Math.abs(weight.change.percent) >= 10 ? "var(--amber-text, #9C5F0E)" : "var(--charcoal)" }}>
                {weight.change.amount === 0 ? "No change" : `${weight.change.amount > 0 ? "+" : "−"}${fmtWeight(Math.abs(weight.change.amount), weight.latest.unit)} (${Math.abs(weight.change.percent).toFixed(0)}%)`} since {fmtDay(weight.change.since)}
              </p>
            )}
            {/* Every weighing, newest first, in the latest one's unit, as the app's Weight screen (list 75 #10) */}
            {(weights.length > 1 || editPetId) && (
              <ul className="mt-2 space-y-1">
                {weights.slice(0, all ? 200 : 4).map((w) => {
                  const r = records.find((x) => x.id === w.id)!;
                  return editor(r) || (
                    <li key={w.id} className="flex items-baseline gap-3" style={{ fontSize: "15px" }}>
                      <span className="text-(--slate-gray) shrink-0" style={{ width: "7.5em" }}>{fmtDay(w.date)}</span>
                      <span className="flex-1 min-w-0">
                        <span className="text-(--charcoal)">{fmtWeight(w.value, w.unit)}</span>
                        {w.delta && <span className="text-(--slate-gray)"> ({w.delta})</span>}
                        {w.notes && <span className="block break-words text-(--slate-gray)" style={{ fontSize: "14px" }}>{w.notes}</span>}
                      </span>
                      {editLink(r, `the weight of ${fmtDay(w.date)}`)}
                    </li>
                  );
                })}
              </ul>
            )}
          </Sub>
        )}

        {visits.length > 0 && (
          <Sub title="Vet Visits">
            <ul className="space-y-3">
              {visits.map((r) => {
                const v = r.vetVisitData || {};
                return editor(r) || (
                  <li key={r.id}>
                    <div className="flex items-start gap-3">
                      <p className="text-(--charcoal) flex-1 min-w-0"><span className="text-(--slate-gray)">{fmtDay(toDate(r.date))} · </span><span className="font-semibold">{v.reason || r.title}</span></p>
                      {editLink(r, `the ${v.reason || r.title || "vet visit"} visit of ${fmtDay(toDate(r.date))}`)}
                    </div>
                    {[v.clinicName, v.veterinarianName].filter(Boolean).length > 0 && <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{[v.clinicName, v.veterinarianName].filter(Boolean).join(", ")}</p>}
                    {v.diagnosis && <Labeled label="Diagnosis" value={v.diagnosis} />}
                    {v.treatment && <Labeled label="Treatment" value={v.treatment} />}
                    {toDate(v.followUpDate) && <Labeled label="Follow-up" value={fmtDay(toDate(v.followUpDate))} />}
                    {r.notes && <p className="text-(--slate-gray) whitespace-pre-line" style={{ fontSize: "14px" }}>{r.notes}</p>}
                    <Files files={r.attachments} edit={edit(r.id, `the ${v.reason || r.title || "vet visit"} record`)} />
                  </li>
                );
              })}
            </ul>
          </Sub>
        )}

        {prescriptions.length > 0 && (
          <Sub title="Past medication">
            <ul className="space-y-2">
              {prescriptions.map((r) => {
                const m = r.medicationData || {};
                const end = toDate(m.endDate);
                return (
                  <li key={r.id}>
                    <p className="font-semibold text-(--charcoal)">{m.medicationName || r.title}</p>
                    <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>
                      {[m.dosage, frequencyLabel(m.frequency), `${fmtDay(toDate(m.startDate) || toDate(r.date))}${end ? ` – ${fmtDay(end)}` : ""}`, m.prescribedBy && `by ${m.prescribedBy}`, m.reason].filter(Boolean).join(" · ")}
                    </p>
                    <Files files={r.attachments} edit={edit(r.id, `the ${m.medicationName || r.title || "medication"} record`)} />
                  </li>
                );
              })}
            </ul>
          </Sub>
        )}

        {labs.length > 0 && (
          <Sub title="Lab Results">
            <ul className="space-y-2">
              {labs.map((r) => {
                const l = r.labResultData || {};
                return (
                  <li key={r.id}>
                    <p className="text-(--charcoal)"><span className="text-(--slate-gray)">{fmtDay(toDate(r.date))} · </span><span className="font-semibold">{l.testName || r.title}</span>
                      {l.isAbnormal && <span style={{ color: "var(--error-red)", fontWeight: 600 }}> · Abnormal</span>}</p>
                    {l.resultSummary && <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{l.resultSummary}</p>}
                    <Files files={r.attachments} edit={edit(r.id, `the ${l.testName || r.title || "lab result"} record`)} />
                  </li>
                );
              })}
            </ul>
          </Sub>
        )}

        {dental.length > 0 && (
          <Sub title="Dental">
            <ul className="space-y-2">
              {dental.map((r) => {
                const d = r.dentalData || {};
                return (
                  <li key={r.id}>
                    <p className="text-(--charcoal)"><span className="text-(--slate-gray)">{fmtDay(toDate(r.date))} · </span><span className="font-semibold">{d.procedureType || r.title}</span></p>
                    {toDate(d.nextRecommendedDate) && <Labeled label="Next" value={fmtDay(toDate(d.nextRecommendedDate))} />}
                    <Files files={r.attachments} edit={edit(r.id, `the ${d.procedureType || r.title || "dental"} record`)} />
                  </li>
                );
              })}
            </ul>
          </Sub>
        )}

        {documents.length > 0 && (
          <Sub title="Documents">
            <ul className="space-y-2">
              {documents.map((r) => (
                <li key={r.id}>
                  <p className="text-(--charcoal)"><span className="text-(--slate-gray)">{fmtDay(toDate(r.date))} · </span><span className="font-semibold">{r.title}</span></p>
                  <Files files={r.attachments} edit={edit(r.id, `the ${r.title || "document"} record`)} />
                </li>
              ))}
            </ul>
          </Sub>
        )}

        {more && (
          <button className="underline text-(--bindr-navy)" onClick={() => setAll(!all)}>
            {all ? "Show less" : "Show the full history"}
          </button>
        )}
      </div>
    </Card>
  );
}

function Sub({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="font-semibold uppercase tracking-wide text-(--slate-gray) mb-2" style={{ fontSize: "13px" }}>{title}</h3>
      {children}
    </div>
  );
}

// MARK: - Pieces

/** "Emergency" near the top of the pet page, one tap to the card (the app's EmergencyEntryButton) */
function EmergencyEntry({ onOpen }: { onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="w-full flex items-center gap-3 rounded-2xl px-4 py-3 text-left"
      style={{ background: "var(--pure-white)", border: "1px solid var(--mist-gray)", minHeight: 56 }}>
      {/* Named by its words, as shown (no aria-label, which didn't match them: axe label-content-name-mismatch) */}
      <span aria-hidden="true" className="shrink-0 rounded-full flex items-center justify-center font-bold"
        style={{ width: 34, height: 34, background: "var(--error-red)", color: "#fff", fontSize: 20, lineHeight: 1 }}>+</span>
      <span className="min-w-0 flex-1 font-inter">
        <span className="block font-semibold text-(--charcoal)">Emergency</span>{" "}
        <span className="block text-(--slate-gray)" style={{ fontSize: "13px" }}>Call buttons, notes, first aid kit</span>
      </span>
      <span aria-hidden="true" className="text-(--slate-gray)">›</span>
    </button>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return <button className="font-inter underline text-(--bindr-navy)" onClick={onBack}>‹ Back to Today</button>;
}

function Labeled({ label, value }: { label: string; value: string }) {
  return (
    <p className="font-inter text-(--charcoal)">
      <span className="text-(--slate-gray)">{label}: </span>
      <span className="whitespace-pre-line">{value}</span>
    </p>
  );
}

function Card({ title, tone, children }: { title: string; tone?: "alert"; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-5 md:p-6"
      style={{ background: tone === "alert" ? "var(--tone-alert-bg, #FEF1EE)" : "var(--pure-white)", border: "1px solid var(--mist-gray)" }}>
      <h2 className="font-fraunces font-semibold mb-3" style={{ fontSize: "20px", color: tone === "alert" ? "var(--error-red)" : "var(--bindr-navy)" }}>{title}</h2>
      {children}
    </section>
  );
}
