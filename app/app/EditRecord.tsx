"use client";

// Change or delete a weight or a vet visit on petbindr.com/app (list 75 #10),
// owners and co-owners, as the app's EditHealthRecordView and its swipe to
// delete: the same fields and limits (records.ts weightChanges, visitChanges),
// only what changed is sent, files added or removed, and a delete takes the
// record's own files with it (HealthStore.deleteRecord: the record, then each
// file). The rules let owners and co-owners update and delete health records.
import { useState } from "react";
import { useFocusOnOpen } from "./focusOnOpen";
import { deleteDoc, doc, updateDoc } from "firebase/firestore";
import { firebase } from "./firebase";
import { notDeleted, notSaved, savedText, sendOrQueue } from "./saving";
import { visitChanges, visitChangesOn, weightChanges, parseWeight, dayFromInput, type VisitEdit, type WeightEdit } from "./records";
import { WEIGHT_UNITS, fmtDay, fmtWeight, toDate, type HealthRecord } from "./health";
import { Files, PickFiles } from "./RecordFiles";
import { attachToRecord, deleteRecordWithFiles, ownedRecordPaths, uploadErrorMessage, UploadRefused, type PendingFile } from "./uploads";

const input = "w-full min-h-11 rounded-lg px-3 py-2 font-inter text-(--charcoal)";
const inputStyle = { border: "1px solid var(--field-border)", background: "var(--input-bg, white)", fontSize: "16px" };
const labelCls = "block font-inter text-(--slate-gray) mb-1";

function dayInput(d: Date | null): string {
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return <div><label className={labelCls} htmlFor={id} style={{ fontSize: "14px" }}>{label}</label>{children}</div>;
}

export function weightForm(r: HealthRecord): WeightEdit {
  const w = r.weightData;
  return { weight: typeof w?.weight === "number" ? String(w.weight) : "", unit: w?.unit || "lbs", day: dayInput(toDate(r.date)), notes: r.notes || "" };
}

export function visitForm(r: HealthRecord): VisitEdit {
  const v = r.vetVisitData || {};
  return {
    day: dayInput(toDate(r.date)), clinic: v.clinicName || "", reason: v.reason || r.title || "", vet: v.veterinarianName || "",
    diagnosis: v.diagnosis || "", treatment: v.treatment || "", followUp: dayInput(toDate(v.followUpDate)), notes: r.notes || "",
  };
}

/** `record`: the record as saved now (files added or removed meanwhile show) */
export default function EditRecord({ petId, record, onClose }: { petId: string; record: HealthRecord; onClose: (done?: string) => void }) {
  const isWeight = record.type === "Weight";
  const [openedW] = useState(() => weightForm(record));
  const [openedV] = useState(() => visitForm(record));
  const [w, setW] = useState(openedW);
  const [v, setV] = useState(openedV);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedTitle] = useState(record.title || "");

  const changes = isWeight ? weightChanges(openedW, w) : visitChanges(openedV, v, openedTitle);
  const canSave = !!changes && (Object.keys(changes).length > 0 || pending.length > 0);
  const label = isWeight
    ? `weight (${fmtWeight(record.weightData?.weight || 0, record.weightData?.unit || "lbs")}, ${fmtDay(toDate(record.date))})`
    : `vet visit (${record.vetVisitData?.reason || record.title || "visit"}, ${fmtDay(toDate(record.date))})`;

  async function save() {
    if (!canSave || !changes) return;
    setSaving(true); setError(null);
    try {
      const { db, storage, auth } = firebase();
      const ref = doc(db, `pets/${petId}/healthRecords/${record.id}`);
      let how: "sent" | "queued" = "sent";
      if (Object.keys(changes).length) {
        // A visit whose stored details the rules would refuse (an older over-cap
        // map) is saved whole, put right, with the edit (vaccineChangesOn)
        const send = isWeight ? changes : visitChangesOn(record.vetVisitData, changes);
        how = await sendOrQueue(updateDoc(ref, send));
      }
      if (pending.length && auth.currentUser) {
        try {
          await attachToRecord(storage, db, auth.currentUser, petId, record.id, pending);
        } catch (e) {
          throw new UploadRefused(`${Object.keys(changes).length ? "The changes are saved, but the" : "The"} files weren't attached. ${uploadErrorMessage(e)}`);
        }
      }
      onClose(savedText(isWeight ? "Weight saved." : "Vet visit saved.", how));
    } catch (e) {
      setError(e instanceof UploadRefused ? e.message : notSaved(e));
    } finally { setSaving(false); }
  }

  async function remove() {
    // Only files in the record's own folder are deleted (review fl22 #1)
    const files = ownedRecordPaths(petId, record.id, record.attachments || []).map((storagePath) => ({ storagePath }));
    const what = files.length ? ` and its ${files.length === 1 ? "file" : `${files.length} files`}` : "";
    if (!window.confirm(`Delete this ${label}${what}? This can't be undone.`)) return;
    setSaving(true); setError(null);
    try {
      const { db, storage } = firebase();
      let how: "sent" | "queued" = "sent";
      if (files.length) await deleteRecordWithFiles(storage, db, petId, record.id, files);
      else how = await sendOrQueue(deleteDoc(doc(db, `pets/${petId}/healthRecords/${record.id}`)));
      onClose(savedText(isWeight ? "Weight deleted." : "Vet visit deleted.", how));
    } catch (e) {
      setError(e instanceof UploadRefused ? e.message : notDeleted(e));
    } finally { setSaving(false); }
  }

  const id = (k: string) => `er-${record.id}-${k}`;
  const setVisit = (k: keyof VisitEdit) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((f) => ({ ...f, [k]: e.target.value }));
  const today = dayInput(new Date());
  const weightBad = isWeight && w.weight.trim() !== "" && parseWeight(w.weight, w.unit) === null;

  const focusRef = useFocusOnOpen<HTMLFormElement>();
  return (
    <form ref={focusRef} className="space-y-3 rounded-xl p-4" style={{ border: "1px solid var(--mist-gray)" }} onSubmit={(e) => { e.preventDefault(); save(); }}
      aria-label={`Edit ${label}`}>
      <Field id={id("day")} label={isWeight ? "Date" : "Visit date"}>
        <input id={id("day")} type="date" className={input} style={inputStyle} value={isWeight ? w.day : v.day} max={today}
          onChange={(e) => (isWeight ? setW((f) => ({ ...f, day: e.target.value })) : setV((f) => ({ ...f, day: e.target.value })))} />
      </Field>
      {isWeight ? (
        <Field id={id("w")} label="Weight">
          <div className="flex gap-2">
            <input id={id("w")} inputMode="decimal" className={input} style={inputStyle} value={w.weight} onChange={(e) => setW((f) => ({ ...f, weight: e.target.value }))} />
            <select className="rounded-lg px-3 font-inter" style={inputStyle} value={w.unit} onChange={(e) => setW((f) => ({ ...f, unit: e.target.value }))} aria-label="Unit">
              {(WEIGHT_UNITS as string[]).concat(WEIGHT_UNITS.includes(w.unit as never) ? [] : [w.unit]).map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          {weightBad && <p className="font-inter mt-1" style={{ fontSize: "14px", color: "var(--error-red)" }}>Enter a weight above 0{w.unit === "g" ? " and under 5,000,000 g" : ` and under 5,000 ${w.unit}`}.</p>}
        </Field>
      ) : (
        <>
          <Field id={id("clinic")} label="Clinic"><input id={id("clinic")} maxLength={200} className={input} style={inputStyle} value={v.clinic} onChange={setVisit("clinic")} /></Field>
          <Field id={id("reason")} label="Reason for the visit"><input id={id("reason")} maxLength={5000} className={input} style={inputStyle} value={v.reason} onChange={setVisit("reason")} /></Field>
          <Field id={id("vet")} label="Veterinarian (optional)"><input id={id("vet")} maxLength={200} className={input} style={inputStyle} value={v.vet} onChange={setVisit("vet")} /></Field>
          <Field id={id("diag")} label="Diagnosis (optional)"><input id={id("diag")} maxLength={5000} className={input} style={inputStyle} value={v.diagnosis} onChange={setVisit("diagnosis")} /></Field>
          <Field id={id("treat")} label="Treatment (optional)"><input id={id("treat")} maxLength={5000} className={input} style={inputStyle} value={v.treatment} onChange={setVisit("treatment")} /></Field>
          <Field id={id("fu")} label="Follow-up date (optional)">
            <input id={id("fu")} type="date" className={input} style={inputStyle} value={v.followUp} onChange={setVisit("followUp")} />
          </Field>
        </>
      )}
      <Field id={id("note")} label="Note (optional)">
        <textarea id={id("note")} className={input} style={inputStyle} rows={2} value={isWeight ? w.notes : v.notes}
          onChange={(e) => (isWeight ? setW((f) => ({ ...f, notes: e.target.value })) : setV((f) => ({ ...f, notes: e.target.value })))} />
      </Field>
      <div>
        <p className={labelCls} style={{ fontSize: "14px" }}>Files (optional)</p>
        <Files files={record.attachments} edit={{ petId, recordId: record.id, label: "this record" }} noAdd />
        <PickFiles files={pending} onChange={setPending} disabled={saving} />
      </div>
      {!isWeight && v.followUp && !dayFromInput(v.followUp) && <p className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }}>Pick a follow-up date or clear it.</p>}
      {error && <p className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }} role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-coral" style={{ padding: "10px 18px" }} disabled={!canSave || saving}>{saving ? "Saving…" : "Save"}</button>
        <button type="button" className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => onClose()} disabled={saving}>Cancel</button>
        <button type="button" className="font-inter underline ml-auto" style={{ color: "var(--error-red)", fontSize: "15px" }} onClick={remove} disabled={saving}>
          Delete
        </button>
      </div>
    </form>
  );
}
