"use client";

// Adding to a pet's record from petbindr.com/app (owners and co-owners, e.g.
// on Android): log a weight, add a vet visit, or change the pet's notes. The
// records are written exactly like the iPhone app's (HealthRecord in
// Models/HealthRecord.swift: same fields, "Weight" title, a visit titled by
// its reason, source "owner"), so they show up in the app, the Full Record and
// the Health Summary. The Firestore rules let owners and co-owners write
// pets/{petId}/healthRecords and change the pet's notes.
// Sitters with an account whose share has "Can Add Health Records" (canEdit, with
// Health Records on) and whose sit is on add a weight, a vet visit or a vaccine
// here (list 75 #11), as the app's Add Health Record lets them: new records in
// their own name, never changing or deleting one, nor the pet's notes (the rules
// let them create only, createdBy themselves; files only new ones).
import { useState } from "react";
import { useFocusOnOpen } from "./focusOnOpen";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import { firebase } from "./firebase";
import { notSaved, savedText, sendOrQueue } from "./saving";
import { healthRecordDoc, dayFromInput, notesChangedSinceOpened, parseWeight, vaccineDoc } from "./records";
import { WEIGHT_UNITS, type WeightUnit } from "./health";
import { deleteObject, ref } from "firebase/storage";
import { PickFiles } from "./RecordFiles";
import { newId, uploadRecordFiles, UploadRefused, type PendingFile } from "./uploads";

type Mode = null | "weight" | "visit" | "vaccine" | "notes";

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function AddToRecord({ petId, petName, uid, regularVet, lastUnit, notes, sitter }: {
  petId: string; petName: string; uid: string; regularVet: string; lastUnit: WeightUnit; notes: string;
  /** A sitter adding (list 75 #11): the owner's name. Adds only; no notes. */
  sitter?: { ownerName: string };
}) {
  const [mode, setMode] = useState<Mode>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Weight
  const [weight, setWeight] = useState("");
  const [unit, setUnit] = useState<WeightUnit>(lastUnit);
  // Visit
  const [clinic, setClinic] = useState(regularVet);
  const [reason, setReason] = useState("");
  const [vet, setVet] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [treatment, setTreatment] = useState("");
  const [files, setFiles] = useState<PendingFile[]>([]);
  // The new record's ID, made when the form opens and kept for every Save until one succeeds, so a
  // retry reuses the same file paths and trial slots (review fl22 #4)
  const [newRecordId, setNewRecordId] = useState(newId);
  // Vaccine (sitters; owners have the Vaccines card)
  const [vaccine, setVaccine] = useState("");
  const [nextDue, setNextDue] = useState("");
  const [givenBy, setGivenBy] = useState("");
  // Shared
  const [day, setDay] = useState(todayInput());
  const [note, setNote] = useState("");
  const [petNotes, setPetNotes] = useState(notes);
  // The notes as they were when the editor opened (`notes` stays live)
  const [openedNotes, setOpenedNotes] = useState(notes);

  function open(next: Mode) {
    setMode(next);
    setError(null);
    setDone(null);
    setDay(todayInput());
    setNote("");
    setFiles([]);
    setNewRecordId(newId());
    if (next === "notes") { setPetNotes(notes); setOpenedNotes(notes); }
    // The unit of the latest weigh-in, now that records have loaded (it was fixed at
    // "lbs" when this mounted, so 5.2 meant as kg was saved as 5.2 lbs)
    if (next === "weight") setUnit(lastUnit);
  }

  // Above 0, under 5,000 lbs or kg (5,000,000 g), to 0.1 (records.ts parseWeight; editing uses it too)
  const weightValue = parseWeight(weight, unit);
  const weightOk = weightValue !== null;
  const dayValue = dayFromInput(day);
  const dueValue = nextDue ? dayFromInput(nextDue) : null;
  const canSave = mode === "weight" ? weightOk && !!dayValue
    : mode === "visit" ? !!dayValue && clinic.trim() !== "" && reason.trim() !== ""
    : mode === "vaccine" ? !!dayValue && vaccine.trim() !== "" && (!nextDue || !!dueValue)
    : mode === "notes" ? petNotes !== notes : false;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const { db } = firebase();
      if (mode === "notes") {
        // Changed in the app or by someone else while this was open: saving
        // would erase theirs (it used to; last save won). Say so once; a second
        // Save replaces them on purpose.
        if (notesChangedSinceOpened(openedNotes, notes, petNotes)) {
          setOpenedNotes(notes);
          setError(notes.trim()
            ? `Someone else changed these notes since you opened them. Theirs now say: "${notes.trim().slice(0, 300)}${notes.trim().length > 300 ? "…" : ""}". Copy what you need into yours, then Save again to replace them, or Cancel to keep theirs.`
            : "Someone else cleared these notes since you opened them. Save again to put yours back, or Cancel to leave them empty.");
          return;
        }
        setDone(savedText("Notes saved.", await sendOrQueue(updateDoc(doc(db, "pets", petId), { notes: petNotes.trim().slice(0, 5000) }))));
      } else if (mode === "weight") {
        const rec = healthRecordDoc(petId, uid, "Weight", dayValue!, {
          title: "Weight", notes: note, weightData: { weight: weightValue!, unit },
        });
        setDone(savedText("Weight saved.", await sendOrQueue(setDoc(doc(db, `pets/${petId}/healthRecords/${rec.id}`), rec.data))));
        setWeight("");
      } else if (mode === "vaccine") {
        const rec = vaccineDoc(petId, uid, { vaccineName: vaccine, given: dayValue!, nextDue: dueValue, administeredBy: givenBy, notes: note }, new Date(), newRecordId);
        const { storage, auth } = firebase();
        const attached = files.length && auth.currentUser ? await uploadRecordFiles(storage, db, auth.currentUser, petId, rec.id, files) : [];
        let how: "sent" | "queued";
        try {
          how = await sendOrQueue(setDoc(doc(db, `pets/${petId}/healthRecords/${rec.id}`), { ...rec.data, attachments: attached }));
        } catch (e) {
          for (const a of attached) await deleteObject(ref(storage, a.storagePath)).catch(() => {});
          throw e;
        }
        setDone(savedText(`${vaccine.trim()} saved.`, how));
        setVaccine(""); setNextDue(""); setGivenBy(""); setFiles([]);
      } else if (mode === "visit") {
        const rec = healthRecordDoc(petId, uid, "Vet Visit", dayValue!, {
          title: reason.trim(), notes: note,
          vetVisitData: { clinicName: clinic.trim(), reason: reason.trim(), veterinarianName: vet.trim(), diagnosis: diagnosis.trim(), treatment: treatment.trim() },
        }, new Date(), newRecordId);
        // Files first, as the app does (Fresh list 22 #9); if the record then
        // can't be saved, nothing points to them, so they're removed again
        const { storage, auth } = firebase();
        const attached = files.length && auth.currentUser ? await uploadRecordFiles(storage, db, auth.currentUser, petId, rec.id, files) : [];
        let how: "sent" | "queued";
        try {
          how = await sendOrQueue(setDoc(doc(db, `pets/${petId}/healthRecords/${rec.id}`), { ...rec.data, attachments: attached }));
        } catch (e) {
          for (const a of attached) await deleteObject(ref(storage, a.storagePath)).catch(() => {});
          throw e;
        }
        setDone(savedText("Vet visit saved.", how));
        setReason(""); setVet(""); setDiagnosis(""); setTreatment(""); setFiles([]);
      }
      setMode(null);
    } catch (e) {
      setError(e instanceof UploadRefused ? e.message : notSaved(e));
    } finally {
      setSaving(false);
    }
  }

  const input = "w-full min-h-11 rounded-lg px-3 py-2 font-inter text-(--charcoal)";
  const inputStyle = { border: "1px solid var(--field-border)", background: "var(--input-bg, white)", fontSize: "16px" };
  const label = "block font-inter text-(--slate-gray) mb-1";

  const focusRef = useFocusOnOpen<HTMLFormElement>(mode !== null);
  return (
    <section className="rounded-2xl p-5 md:p-6" style={{ background: "var(--pure-white)", border: "1px solid var(--mist-gray)" }}>
      <h2 className="font-fraunces font-semibold mb-3" style={{ fontSize: "20px", color: "var(--bindr-navy)" }}>Add to {petName}&apos;s Record</h2>
      {mode === null && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => open("weight")}>Log a Weight</button>
          <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => open("visit")}>Add a Vet Visit</button>
          {sitter
            ? <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => open("vaccine")}>Add a Vaccine</button>
            : <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => open("notes")} data-focus-key="notes">{notes ? "Edit Notes" : "Add Notes"}</button>}
        </div>
      )}
      {sitter && mode === null && (
        <p className="font-inter text-(--slate-gray) mt-2" style={{ fontSize: "14px" }}>
          {sitter.ownerName || "The owner"} lets you add to {petName}&apos;s health record, for example after a vet visit. Only {petName}&apos;s family can change or delete records.
        </p>
      )}
      {done && mode === null && <p className="font-inter mt-3" style={{ fontSize: "15px", color: "var(--success-green)" }} role="status">✓ {done}</p>}

      {mode !== null && (
        <form ref={focusRef} className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          {mode !== "notes" && (
            <div>
              <label className={label} htmlFor="rec-day" style={{ fontSize: "14px" }}>{mode === "weight" ? "Date" : mode === "vaccine" ? "Date given" : "Visit date"}</label>
              <input id="rec-day" type="date" className={input} style={inputStyle} value={day} max={todayInput()} onChange={(e) => setDay(e.target.value)} />
            </div>
          )}

          {mode === "weight" && (
            <div>
              <label className={label} htmlFor="rec-weight" style={{ fontSize: "14px" }}>Weight</label>
              <div className="flex gap-2">
                <input id="rec-weight" inputMode="decimal" className={input} style={inputStyle} value={weight} placeholder="e.g. 12.4"
                  onChange={(e) => setWeight(e.target.value)} autoFocus />
                <select className="rounded-lg px-3 font-inter" style={inputStyle} value={unit} onChange={(e) => setUnit(e.target.value as WeightUnit)} aria-label="Unit">
                  {WEIGHT_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
            </div>
          )}

          {mode === "vaccine" && (
            <>
              <div>
                <label className={label} htmlFor="rec-vx" style={{ fontSize: "14px" }}>Vaccine</label>
                <input id="rec-vx" maxLength={200} className={input} style={inputStyle} value={vaccine} placeholder="e.g. Rabies, DHPP, Bordetella"
                  onChange={(e) => setVaccine(e.target.value)} autoFocus />
              </div>
              <div>
                <label className={label} htmlFor="rec-vxdue" style={{ fontSize: "14px" }}>Next due (optional)</label>
                <input id="rec-vxdue" type="date" className={input} style={inputStyle} value={nextDue} onChange={(e) => setNextDue(e.target.value)} />
              </div>
              <div>
                <label className={label} htmlFor="rec-vxby" style={{ fontSize: "14px" }}>Given by (optional)</label>
                <input id="rec-vxby" maxLength={200} className={input} style={inputStyle} value={givenBy} placeholder="Vet or clinic" onChange={(e) => setGivenBy(e.target.value)} />
              </div>
              <div>
                <p className={label} style={{ fontSize: "14px" }}>Files (optional: the vaccine certificate)</p>
                <PickFiles files={files} onChange={setFiles} disabled={saving} />
              </div>
            </>
          )}

          {mode === "visit" && (
            <>
              <div>
                <label className={label} htmlFor="rec-clinic" style={{ fontSize: "14px" }}>Clinic</label>
                <input id="rec-clinic" maxLength={200} className={input} style={inputStyle} value={clinic} onChange={(e) => setClinic(e.target.value)} />
              </div>
              <div>
                <label className={label} htmlFor="rec-reason" style={{ fontSize: "14px" }}>Reason for the visit</label>
                <input id="rec-reason" maxLength={5000} className={input} style={inputStyle} value={reason} placeholder="e.g. Annual checkup, ear infection"
                  onChange={(e) => setReason(e.target.value)} autoFocus />
              </div>
              <div>
                <label className={label} htmlFor="rec-vet" style={{ fontSize: "14px" }}>Veterinarian (optional)</label>
                <input id="rec-vet" maxLength={200} className={input} style={inputStyle} value={vet} onChange={(e) => setVet(e.target.value)} />
              </div>
              <div>
                <label className={label} htmlFor="rec-diag" style={{ fontSize: "14px" }}>Diagnosis (optional)</label>
                <input id="rec-diag" maxLength={5000} className={input} style={inputStyle} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
              </div>
              <div>
                <label className={label} htmlFor="rec-treat" style={{ fontSize: "14px" }}>Treatment (optional)</label>
                <input id="rec-treat" maxLength={5000} className={input} style={inputStyle} value={treatment} onChange={(e) => setTreatment(e.target.value)} />
              </div>
              <div>
                <p className={label} style={{ fontSize: "14px" }}>Files (optional: an invoice, lab results)</p>
                <PickFiles files={files} onChange={setFiles} disabled={saving} />
              </div>
            </>
          )}

          {mode !== "notes" ? (
            <div>
              <label className={label} htmlFor="rec-note" style={{ fontSize: "14px" }}>Note (optional)</label>
              <textarea id="rec-note" className={input} style={inputStyle} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          ) : (
            <div>
              <label className={label} htmlFor="rec-petnotes" style={{ fontSize: "14px" }}>Notes about {petName} (everyone with access sees these)</label>
              <textarea id="rec-petnotes" className={input} style={inputStyle} rows={5} value={petNotes} onChange={(e) => setPetNotes(e.target.value)} autoFocus />
            </div>
          )}

          {error && <p className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }} role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-coral" style={{ padding: "10px 18px" }} disabled={!canSave || saving}>{saving ? "Saving…" : "Save"}</button>
            <button type="button" className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => setMode(null)} disabled={saving}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
