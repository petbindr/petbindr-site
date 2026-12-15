"use client";

// Vaccines, allergies and reminders on petbindr.com/app for owners and
// co-owners (2026-11-24, review #14: web parity for Android co-owners). Written
// in the iPhone app's shapes (records.ts), so they show in the app, its
// calendar, the Full Record and the Health Summary. The Firestore rules let
// owners and co-owners write pets/{petId}/healthRecords and allergies, and
// the pet's reminders (shared ones; private ones only their maker), as
// scripts/web-app-rules-test.mts checks.
// Edits save only the fields changed, so a change made in the app meanwhile
// isn't put back (as the app's FieldMerge does).
import { useEffect, useState } from "react";
import { useFocusOnOpen } from "./focusOnOpen";
import { collection, deleteDoc, doc, getDoc, onSnapshot, query, runTransaction, setDoc, updateDoc, where } from "firebase/firestore";
import { firebase } from "./firebase";
import {
  vaccineDoc, vaccineChanges, vaccineChangesOn, allergyDoc, allergyChanges, reminderDoc, reminderChanges, nextReminderId, dayFromInput,
  canDeleteReminder, mergeReminders,
  ALLERGY_CATEGORIES, ALLERGY_SEVERITIES, REMINDER_CATEGORIES, REMINDER_REPEATS,
  type VaccineForm, type AllergyForm, type ReminderForm,
} from "./records";
import { toDate, fmtDay, latestVaccines, vaccineStatus, type HealthRecord } from "./health";
import { fmtDueDay, isPastDue, wallInputs, fromWallInputs, nextOccurrence } from "./today";
import { Files, PickFiles } from "./RecordFiles";
import { attachToRecord, deleteRecordWithFiles, newId, ownedRecordPaths, uploadRecordFiles, uploadErrorMessage, UploadRefused, type PendingFile } from "./uploads";
import { deleteObject, ref as fileRef } from "firebase/storage";
import { notDeleted, notSaved, savedText, sendOrQueue } from "./saving";

const input = "w-full min-h-11 rounded-lg px-3 py-2 font-inter text-(--charcoal)";
const inputStyle = { border: "1px solid var(--field-border)", background: "var(--input-bg, white)", fontSize: "16px" };
const labelCls = "block font-inter text-(--slate-gray) mb-1";

function dayInput(d: Date | null): string {
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function Shell({ title, tone, children }: { title: string; tone?: "alert"; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-5 md:p-6"
      style={{ background: tone === "alert" ? "var(--tone-alert-bg, #FEF1EE)" : "var(--pure-white)", border: "1px solid var(--mist-gray)" }}>
      <h2 className="font-fraunces font-semibold mb-3" style={{ fontSize: "20px", color: tone === "alert" ? "var(--error-red)" : "var(--bindr-navy)" }}>{title}</h2>
      {children}
    </section>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return <div><label className={labelCls} htmlFor={id} style={{ fontSize: "14px" }}>{label}</label>{children}</div>;
}

function Buttons({ saving, canSave, onCancel, onDelete, deleteLabel }: {
  saving: boolean; canSave: boolean; onCancel: () => void; onDelete?: () => void; deleteLabel?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="btn-coral" style={{ padding: "10px 18px" }} disabled={!canSave || saving}>{saving ? "Saving…" : "Save"}</button>
      <button type="button" className="btn-ghost" style={{ padding: "10px 16px" }} onClick={onCancel} disabled={saving}>Cancel</button>
      {onDelete && (
        <button type="button" className="font-inter underline ml-auto" style={{ color: "var(--error-red)", fontSize: "15px" }} onClick={onDelete} disabled={saving}>
          {deleteLabel || "Delete"}
        </button>
      )}
    </div>
  );
}

function Done({ text }: { text: string | null }) {
  return text ? <p className="font-inter mt-3" style={{ fontSize: "15px", color: "var(--success-green)" }} role="status">✓ {text}</p> : null;
}
function Err({ text }: { text: string | null }) {
  return text ? <p className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }} role="alert">{text}</p> : null;
}

// ---------------- Vaccines ----------------

export function VaccinesEditor({ petId, uid, records }: { petId: string; uid: string; records: HealthRecord[] }) {
  const vaccines = records.filter((r) => r.type === "Vaccination")
    .sort((a, b) => (toDate(b.date)?.getTime() || 0) - (toDate(a.date)?.getTime() || 0));
  const [editing, setEditing] = useState<null | "new" | HealthRecord>(null);
  const [opened, setOpened] = useState<VaccineForm | null>(null);
  const [name, setName] = useState("");
  const [given, setGiven] = useState("");
  const [nextDue, setNextDue] = useState("");
  const [by, setBy] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  // Photos and PDFs to attach on Save (Fresh list 22 #9)
  // The new record's ID, made when the form opens and kept for every Save until one succeeds, so a retry
  // reuses the same file paths and trial slots (review fl22 #4)
  const [newRecordId, setNewRecordId] = useState(newId);
  const [pending, setPending] = useState<PendingFile[]>([]);

  function formOf(r: HealthRecord | null): VaccineForm {
    return {
      vaccineName: r ? (r.vaccinationData?.vaccineName || r.title || "") : "",
      given: (r && toDate(r.date)) || new Date(),
      nextDue: r ? toDate(r.vaccinationData?.nextDueDate) : null,
      administeredBy: (r?.vaccinationData?.administeredBy as string) || "",
      notes: r?.notes || "",
    };
  }
  function open(r: HealthRecord | null) {
    const f = formOf(r);
    setEditing(r || "new"); setOpened(f); setError(null); setDone(null); setPending([]); setNewRecordId(newId());
    setName(f.vaccineName); setGiven(dayInput(f.given)); setNextDue(dayInput(f.nextDue)); setBy(f.administeredBy); setNotes(f.notes);
  }
  const givenDay = dayFromInput(given);
  const dueDay = nextDue ? dayFromInput(nextDue) : null;
  const canSave = name.trim() !== "" && !!givenDay && (!nextDue || !!dueDay);

  async function save() {
    if (!canSave || !editing) return;
    setSaving(true); setError(null);
    const edited: VaccineForm = { vaccineName: name, given: givenDay!, nextDue: dueDay, administeredBy: by, notes };
    try {
      const { db, storage, auth } = firebase();
      if (editing === "new") {
        const rec = vaccineDoc(petId, uid, edited, new Date(), newRecordId);
        // Files first, as the app does; if the record then can't be saved,
        // nothing points to them, so they're removed again
        const files = pending.length && auth.currentUser
          ? await uploadRecordFiles(storage, db, auth.currentUser, petId, rec.id, pending) : [];
        let how: "sent" | "queued";
        try {
          how = await sendOrQueue(setDoc(doc(db, `pets/${petId}/healthRecords/${rec.id}`), { ...rec.data, attachments: files }));
        } catch (e) {
          for (const a of files) await deleteObject(fileRef(storage, a.storagePath)).catch(() => {});
          throw e;
        }
        setDone(savedText(`${edited.vaccineName.trim()} saved.`, how));
      } else {
        const changes = vaccineChanges(opened!, edited, editing.title || "");
        const ref = doc(db, `pets/${petId}/healthRecords/${editing.id}`);
        let how: "sent" | "queued" = "sent";
        if (Object.keys(changes).some((k) => k.startsWith("vaccinationData."))) {
          // Read the stored details first: an older over-cap map is saved
          // whole, cut, with the edit (review 2026-12-03 #1)
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists()) throw new Error("gone");
            tx.update(ref, vaccineChangesOn(snap.data().vaccinationData, changes));
          });
        } else if (Object.keys(changes).length) how = await sendOrQueue(updateDoc(ref, changes));
        if (pending.length && auth.currentUser) {
          try {
            await attachToRecord(storage, db, auth.currentUser, petId, editing.id, pending);
          } catch (e) {
            // The details are saved; only the files didn't go
            throw new UploadRefused(`The changes are saved, but the files weren't attached. ${uploadErrorMessage(e)}`);
          }
        }
        setDone(savedText("Vaccine saved.", how));
      }
      setEditing(null); setPending([]);
    } catch (e) { setError(e instanceof UploadRefused ? e.message : notSaved(e)); } finally { setSaving(false); }
  }

  async function remove() {
    if (!editing || editing === "new") return;
    // With its files (HealthStore.deleteRecord: the record, then each file)
    // Only files in the record's own folder are deleted (review fl22 #1)
    const files = ownedRecordPaths(petId, editing.id, live?.attachments || []).map((storagePath) => ({ storagePath }));
    const what = files.length ? ` and its ${files.length === 1 ? "file" : `${files.length} files`}` : "";
    if (!window.confirm(`Delete this ${name.trim() || "vaccine"} record${what}? This can't be undone.`)) return;
    setSaving(true); setError(null);
    try {
      const { db, storage } = firebase();
      let how: "sent" | "queued" = "sent";
      if (files.length) await deleteRecordWithFiles(storage, db, petId, editing.id, files);
      else how = await sendOrQueue(deleteDoc(doc(db, `pets/${petId}/healthRecords/${editing.id}`)));
      setDone(savedText("Vaccine deleted.", how)); setEditing(null);
    } catch (e) {
      setError(e instanceof UploadRefused ? e.message : notDeleted(e));
    } finally { setSaving(false); }
  }

  // The one vaccine list on the pet page (list 75 #10: the Health card listed them too):
  // each vaccine's latest dose with its status and files, soonest due first;
  // "Show every dose" adds the earlier ones, to change or delete them too
  const latest = latestVaccines(records, new Date());
  const latestIds = new Set(latest.map((l) => l.id));
  const earlier = vaccines.filter((r) => !latestIds.has(r.id));
  // The record as saved now (files added or removed meanwhile show)
  const live = editing && editing !== "new" ? records.find((r) => r.id === editing.id) || editing : null;
  const focusRef = useFocusOnOpen<HTMLFormElement>(editing !== null);
  return (
    <Shell title="Vaccines">
      {editing === null ? (
        <>
          {vaccines.length === 0 && <p className="font-inter text-(--slate-gray) mb-3">None recorded yet.</p>}
          {latest.length > 0 && (
            <ul className="space-y-3 mb-3">
              {latest.map((l) => {
                const r = vaccines.find((x) => x.id === l.id)!;
                const st = vaccineStatus(l.status, l.nextDue);
                return (
                  <li key={l.id} className="font-inter">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-(--charcoal)">{l.name}</p>
                        <p style={{ fontSize: "15px" }}>
                          <span className="text-(--slate-gray)">Given {fmtDay(l.given)} · </span>
                          <span style={{ color: st.color, fontWeight: 600 }}>{st.text}</span>
                        </p>
                      </div>
                      <button className="underline text-(--bindr-navy) shrink-0" style={{ fontSize: "15px" }} onClick={() => open(r)}
                        aria-label={`Edit ${l.name} given ${fmtDay(l.given)}`}>Edit</button>
                    </div>
                    <Files files={l.attachments} edit={{ petId, recordId: l.id, label: `the ${l.name} record` }} />
                  </li>
                );
              })}
            </ul>
          )}
          {earlier.length > 0 && (
            <>
              <button className="font-inter underline text-(--bindr-navy) mb-3 block" style={{ fontSize: "15px" }} onClick={() => setShowAll(!showAll)}>
                {showAll ? "Hide earlier doses" : `Show earlier doses (${earlier.length})`}
              </button>
              {showAll && (
                <ul className="space-y-2 mb-3">
                  {earlier.map((r) => (
                    <li key={r.id} className="flex items-start gap-3 font-inter">
                      <p className="min-w-0 flex-1 text-(--charcoal)" style={{ fontSize: "15px" }}>
                        {r.vaccinationData?.vaccineName || r.title} <span className="text-(--slate-gray)">· given {fmtDay(toDate(r.date))}</span>
                      </p>
                      <button className="underline text-(--bindr-navy) shrink-0" style={{ fontSize: "15px" }} onClick={() => open(r)}
                        aria-label={`Edit ${r.vaccinationData?.vaccineName || r.title} given ${fmtDay(toDate(r.date))}`}>Edit</button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => open(null)}>Add a Vaccine</button>
          <Done text={done} />
        </>
      ) : (
        <form ref={focusRef} className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Field id="vx-name" label="Vaccine">
            <input id="vx-name" className={input} style={inputStyle} value={name} placeholder="e.g. Rabies, DHPP, Bordetella"
              onChange={(e) => setName(e.target.value)} autoFocus={editing === "new"} />
          </Field>
          <Field id="vx-given" label="Date given">
            <input id="vx-given" type="date" className={input} style={inputStyle} value={given} max={dayInput(new Date())} onChange={(e) => setGiven(e.target.value)} />
          </Field>
          <Field id="vx-due" label="Next due (optional)">
            <input id="vx-due" type="date" className={input} style={inputStyle} value={nextDue} onChange={(e) => setNextDue(e.target.value)} />
          </Field>
          <Field id="vx-by" label="Given by (optional)">
            <input id="vx-by" className={input} style={inputStyle} value={by} placeholder="Vet or clinic" onChange={(e) => setBy(e.target.value)} />
          </Field>
          <Field id="vx-notes" label="Note (optional)">
            <textarea id="vx-notes" className={input} style={inputStyle} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div>
            <p className={labelCls} style={{ fontSize: "14px" }}>Files (optional)</p>
            {live && <Files files={live.attachments} edit={{ petId, recordId: live.id, label: "this record" }} noAdd />}
            <PickFiles files={pending} onChange={setPending} disabled={saving} />
          </div>
          <Err text={error} />
          <Buttons saving={saving} canSave={canSave} onCancel={() => setEditing(null)}
            onDelete={editing !== "new" ? remove : undefined} />
        </form>
      )}
    </Shell>
  );
}

// ---------------- Allergies ----------------

export type AllergyDoc = { id: string; allergenName?: string; category?: string; severity?: string; symptoms?: string; notes?: string; isActive?: boolean };

/** The pet page's one allergy list for owners and co-owners (list 75 #10: it was
 * listed twice, once to read and once to edit). `legacy`: names from first-pet
 * setup stored on the pet before the list existed (shown, not editable here). */
export function AllergiesEditor({ petId, allergies, legacy = [] }: { petId: string; allergies: AllergyDoc[]; legacy?: string[] }) {
  const lifeThreatening = (a: AllergyDoc) => a.isActive !== false && a.severity === "Life-Threatening";
  const list = [...allergies].sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false) ||
    Number(lifeThreatening(b)) - Number(lifeThreatening(a)) ||
    (a.allergenName || "").localeCompare(b.allergenName || ""));
  const [editing, setEditing] = useState<null | "new" | AllergyDoc>(null);
  const [opened, setOpened] = useState<AllergyForm | null>(null);
  const [form, setForm] = useState<AllergyForm>({ allergenName: "", category: "Other", severity: "Moderate", symptoms: "", notes: "", isActive: true });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function open(a: AllergyDoc | null) {
    const f: AllergyForm = {
      allergenName: a?.allergenName || "", category: a?.category || "Other", severity: a?.severity || "Moderate",
      symptoms: a?.symptoms || "", notes: a?.notes || "", isActive: a ? a.isActive !== false : true,
    };
    setEditing(a || "new"); setOpened(f); setForm(f); setError(null); setDone(null);
  }
  const set = (k: keyof AllergyForm, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const canSave = form.allergenName.trim() !== "";

  async function save() {
    if (!canSave || !editing) return;
    setSaving(true); setError(null);
    try {
      const { db } = firebase();
      let how: "sent" | "queued" = "sent";
      if (editing === "new") {
        const a = allergyDoc(petId, form);
        how = await sendOrQueue(setDoc(doc(db, `pets/${petId}/allergies/${a.id}`), a.data));
      } else {
        const changes = allergyChanges(opened!, form);
        if (Object.keys(changes).length) how = await sendOrQueue(updateDoc(doc(db, `pets/${petId}/allergies/${editing.id}`), changes));
      }
      setDone(savedText(`${form.allergenName.trim()} saved.`, how)); setEditing(null);
    } catch (e) { setError(notSaved(e)); } finally { setSaving(false); }
  }
  async function remove() {
    if (!editing || editing === "new") return;
    if (!window.confirm(`Delete the ${form.allergenName.trim() || "allergy"} allergy? This can't be undone.`)) return;
    setSaving(true); setError(null);
    try {
      const how = await sendOrQueue(deleteDoc(doc(firebase().db, `pets/${petId}/allergies/${editing.id}`)));
      setDone(savedText("Allergy deleted.", how)); setEditing(null);
    } catch (e) { setError(notDeleted(e)); } finally { setSaving(false); }
  }

  const focusRef = useFocusOnOpen<HTMLFormElement>(editing !== null);
  return (
    <Shell title="Allergies" tone={list.some(lifeThreatening) ? "alert" : undefined}>
      {editing === null ? (
        <>
          {list.length === 0 && legacy.length === 0 && <p className="font-inter text-(--slate-gray) mb-3">None recorded yet.</p>}
          {list.length > 0 && (
            <ul className="space-y-2 mb-3">
              {list.map((a) => (
                <li key={a.id} className="flex items-start gap-3 font-inter">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold" style={{ color: a.isActive === false ? "var(--slate-gray)" : lifeThreatening(a) ? "var(--error-red)" : "var(--charcoal)" }}>
                      {a.allergenName}{a.isActive === false ? " (no longer allergic)" : ""}
                    </p>
                    <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>
                      {[a.category, a.severity && a.severity !== "Not specified" ? a.severity : "", a.symptoms ? `Signs: ${a.symptoms}` : ""].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <button className="underline text-(--bindr-navy) shrink-0" style={{ fontSize: "15px" }} onClick={() => open(a)}
                    aria-label={`Edit ${a.allergenName}`}>Edit</button>
                </li>
              ))}
              {legacy.map((n) => (
                <li key={`legacy-${n}`} className="font-inter font-semibold text-(--charcoal)">{n}</li>
              ))}
            </ul>
          )}
          {list.length === 0 && legacy.length > 0 && (
            <ul className="space-y-2 mb-3">
              {legacy.map((n) => <li key={`legacy-${n}`} className="font-inter font-semibold text-(--charcoal)">{n}</li>)}
            </ul>
          )}
          <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => open(null)}>Add an Allergy</button>
          <Done text={done} />
        </>
      ) : (
        <form ref={focusRef} className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Field id="al-name" label="Allergic to">
            <input id="al-name" className={input} style={inputStyle} value={form.allergenName} placeholder="e.g. Chicken, Penicillin, Fleas"
              onChange={(e) => set("allergenName", e.target.value)} autoFocus={editing === "new"} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="al-cat" label="Type">
              <select id="al-cat" className={input} style={inputStyle} value={form.category} onChange={(e) => set("category", e.target.value)}>
                {ALLERGY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field id="al-sev" label="How serious">
              <select id="al-sev" className={input} style={inputStyle} value={form.severity} onChange={(e) => set("severity", e.target.value)}>
                {ALLERGY_SEVERITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          <Field id="al-sym" label="Signs to watch for (optional)">
            <input id="al-sym" className={input} style={inputStyle} value={form.symptoms} placeholder="e.g. Itching, vomiting" onChange={(e) => set("symptoms", e.target.value)} />
          </Field>
          <Field id="al-notes" label="Note (optional)">
            <textarea id="al-notes" className={input} style={inputStyle} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
          {editing !== "new" && (
            <label className="flex items-center gap-2 min-h-11 font-inter text-(--charcoal)">
              <input type="checkbox" checked={!form.isActive} onChange={(e) => set("isActive", !e.target.checked)} />
              No longer allergic (keeps it in the record, hides it from sitters)
            </label>
          )}
          <Err text={error} />
          <Buttons saving={saving} canSave={canSave} onCancel={() => setEditing(null)} onDelete={editing !== "new" ? remove : undefined} />
        </form>
      )}
    </Shell>
  );
}

// ---------------- Reminders ----------------

type ReminderDoc = { id: string; ownerId: string; petId: string; title?: string; date?: { toDate(): Date }; category?: string; notes?: string;
  isCompleted?: boolean; isRecurring?: boolean; recurringFrequencyDays?: number | null; private?: boolean };

/** timeZone: the pet's home zone; reminder times are shown and entered on that clock, like the app (review 2026-12-01 #15) */
export function RemindersEditor({ petId, uid, petName, petOwnerId, timeZone }: { petId: string; uid: string; petName: string; petOwnerId: string; timeZone?: string }) {
  const [mine, setMine] = useState<ReminderDoc[]>([]);
  const [shared, setShared] = useState<ReminderDoc[]>([]);
  const reminders = mergeReminders(mine, shared);
  const [names, setNames] = useState<Record<string, string>>({});
  const [isPrivate, setIsPrivate] = useState(false);
  const [editing, setEditing] = useState<null | "new" | ReminderDoc>(null);
  const [opened, setOpened] = useState<ReminderForm | null>(null);
  const [title, setTitle] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("09:00");
  const [category, setCategory] = useState("Custom");
  const [notes, setNotes] = useState("");
  const [repeat, setRepeat] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Same queries as the app (CalendarStore): the ones I made (private or
  // not), and the shared ones anyone made for this pet. Only this pet's open
  // ones (review 2026-12-01 #15: every reminder of mine, done ones included,
  // was read for each pet page). The shared query leaves out the ones I made
  // (Fresh list 82 #7: a shared one I made matched both and was read twice); that
  // needs the customReminders index with ownerId in firestore.indexes.json, and
  // until it's built the server refuses it, so it's asked again without.
  useEffect(() => {
    const { db } = firebase();
    const filled = new Set<string>();
    const offMine = onSnapshot(query(collection(db, "customReminders"), where("ownerId", "==", uid), where("petId", "==", petId), where("isCompleted", "==", false)),
      (s) => {
        const list = s.docs.map((d) => ({ ...(d.data() as ReminderDoc), id: d.id }));
        setMine(list);
        // Made on the web before shared reminders (Fresh list 16 R1) with no
        // `private`: co-owners' query (private == false) never found them. Fill
        // it in once, as the app does.
        for (const r of list) {
          if (r.private === undefined && !filled.has(r.id)) {
            filled.add(r.id);
            updateDoc(doc(db, `customReminders/${r.id}`), { private: false }).catch(() => {});
          }
        }
      },
      () => setMine([]));
    let offShared = () => {};
    const listenShared = (skipMine: boolean) => {
      const shared = [where("petId", "==", petId), where("private", "==", false), where("isCompleted", "==", false)];
      offShared = onSnapshot(query(collection(db, "customReminders"), ...shared, ...(skipMine ? [where("ownerId", "!=", uid)] : [])),
        (s) => setShared(s.docs.map((d) => ({ ...(d.data() as ReminderDoc), id: d.id }))),
        (e) => {
          if (skipMine && (e as { code?: string }).code === "failed-precondition") listenShared(false);
          else setShared([]);
        });
    };
    listenShared(true);
    return () => { offMine(); offShared(); };
  }, [uid, petId]);

  // "Added by": other people's names (publicProfiles; their profile is private)
  const makers = [...new Set(reminders.map((r) => r.ownerId).filter((id) => id && id !== uid))].sort().join(",");
  useEffect(() => {
    const { db } = firebase();
    for (const id of makers ? makers.split(",") : []) {
      getDoc(doc(db, "publicProfiles", id)).then((d) => {
        const name = String(d.get("displayName") || "").trim();
        if (name) setNames((n) => ({ ...n, [id]: name }));
      }).catch(() => {});
    }
  }, [makers]);
  const addedBy = (r: ReminderDoc) => (r.ownerId === uid ? null : names[r.ownerId] || "another owner");

  const upcoming = reminders.filter((r) => !r.isCompleted)
    .sort((a, b) => (a.date?.toDate().getTime() || 0) - (b.date?.toDate().getTime() || 0));

  function formOf(r: ReminderDoc | null): ReminderForm {
    // Tomorrow 9 AM on the pet's home clock
    const tomorrow = wallInputs(new Date(Date.now() + 86400000), timeZone);
    const base = fromWallInputs(tomorrow.day, "09:00", timeZone) || new Date();
    return {
      title: r?.title || "", date: r?.date?.toDate() || base, category: r?.category || "Custom",
      notes: r?.notes || "", repeatDays: r?.isRecurring ? (r.recurringFrequencyDays || 30) : null,
      private: r?.private === true,
    };
  }
  function open(r: ReminderDoc | null) {
    const f = formOf(r);
    setEditing(r || "new"); setOpened(f); setError(null); setDone(null);
    setTitle(f.title); setDay(wallInputs(f.date, timeZone).day); setTime(wallInputs(f.date, timeZone).time); setCategory(f.category); setNotes(f.notes); setRepeat(f.repeatDays || 0);
    setIsPrivate(f.private === true);
  }
  // A new one, or one I made: only its maker makes it private
  const editingMine = editing === "new" || (editing !== null && editing.ownerId === uid);
  const when = fromWallInputs(day, time, timeZone);
  const canSave = title.trim() !== "" && !!when;

  async function save() {
    if (!canSave || !editing) return;
    setSaving(true); setError(null);
    const edited: ReminderForm = { title, date: when!, category, notes, repeatDays: repeat || null,
      private: editingMine ? isPrivate : opened?.private === true };
    try {
      const { db } = firebase();
      let how: "sent" | "queued" = "sent";
      if (editing === "new") {
        const r = reminderDoc(uid, petId, edited);
        how = await sendOrQueue(setDoc(doc(db, `customReminders/${r.id}`), r.data));
      } else {
        const changes = reminderChanges(opened!, edited);
        if (Object.keys(changes).length) how = await sendOrQueue(updateDoc(doc(db, `customReminders/${editing.id}`), changes));
      }
      setDone(savedText(`${title.trim()} saved.`, how)); setEditing(null);
    } catch (e) { setError(notSaved(e)); } finally { setSaving(false); }
  }

  // As the app's completeReminder: a repeating one makes its next one (same ID
  // the app would give, so it's made once whichever checks it off). In a
  // transaction that reads the next one first (review 2026-12-02 #7): only
  // open reminders are listed here, so a next copy someone already checked off
  // wasn't seen, and saving it whole opened it again.
  async function complete(r: ReminderDoc) {
    setError(null); setDone(null);
    try {
      const { db } = firebase();
      const nextId = r.isRecurring && r.recurringFrequencyDays && r.date ? await nextReminderId(r.id) : null;
      // Still its maker's (and private if theirs was), whoever checks it off;
      // its date on the pet's home calendar (#11)
      const next = nextId ? reminderDoc(r.ownerId || uid, petId, {
        title: r.title || "", date: nextOccurrence(r.date!.toDate(), r.recurringFrequencyDays!, new Date(), timeZone),
        category: r.category || "Custom", notes: r.notes || "", repeatDays: r.recurringFrequencyDays!, private: r.private === true,
      }, nextId, r.id) : null;
      const nextRef = next ? doc(db, `customReminders/${next.id}`) : null;
      const denied = (e: unknown) => (e as { code?: string })?.code === "permission-denied";
      try {
        await runTransaction(db, async (tx) => {
          const there = nextRef ? (await tx.get(nextRef)).exists() : true;
          tx.update(doc(db, `customReminders/${r.id}`), { isCompleted: true });
          if (nextRef && next && !there) tx.set(nextRef, next.data);
        });
      } catch (e) {
        // Review 2026-12-03 #5: its maker made the next copy private, so
        // reading it is refused (the rules let an owner read a missing one),
        // which refused the whole check-off. It's there: just check this off.
        if (!nextRef || !denied(e)) throw e;
        const hidden = await getDoc(nextRef).then(() => false, (err) => denied(err));
        if (!hidden) throw e;
        await updateDoc(doc(db, `customReminders/${r.id}`), { isCompleted: true });
      }
      setDone(`${r.title} done.`);
    } catch (e) { setError(notSaved(e)); }
  }

  async function remove() {
    if (!editing || editing === "new") return;
    if (!window.confirm(`Delete the reminder "${title.trim()}"?`)) return;
    setSaving(true); setError(null);
    try {
      const how = await sendOrQueue(deleteDoc(doc(firebase().db, `customReminders/${editing.id}`)));
      setDone(savedText("Reminder deleted.", how)); setEditing(null);
    } catch (e) { setError(notDeleted(e)); } finally { setSaving(false); }
  }

  const now = new Date();
  const focusRef = useFocusOnOpen<HTMLFormElement>(editing !== null);
  return (
    <Shell title="Reminders">
      {editing === null ? (
        <>
          <p className="font-inter text-(--slate-gray) mb-3" style={{ fontSize: "14px" }}>
            Flea meds, grooming, a vet visit for {petName}. Everyone who owns {petName} sees them, in the PetBindr app too, unless you make one private.
          </p>
          {upcoming.length > 0 && (
            <ul className="space-y-2 mb-3">
              {upcoming.map((r) => {
                const d = r.date?.toDate();
                const late = d && isPastDue(d, now, timeZone);
                const repeatLabel = r.isRecurring ? REMINDER_REPEATS.find(([n]) => n === r.recurringFrequencyDays)?.[1] || `Every ${r.recurringFrequencyDays} days` : "";
                return (
                  <li key={r.id} className="flex items-start gap-3 font-inter">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-(--charcoal)">{r.title}</p>
                      <p style={{ fontSize: "14px", color: late ? "var(--error-red)" : "var(--slate-gray)" }}>
                        {d ? `${late ? "Was due " : ""}${fmtDueDay(d, timeZone)}` : ""}
                        {repeatLabel ? ` · ${repeatLabel}` : ""}
                        {r.private === true ? " · Private" : ""}
                        {addedBy(r) ? ` · Added by ${addedBy(r)}` : ""}
                      </p>
                    </div>
                    <button className="underline text-(--bindr-navy) shrink-0" style={{ fontSize: "15px" }} onClick={() => complete(r)}
                      aria-label={`Mark ${r.title} done`}>Done</button>
                    <button className="underline text-(--bindr-navy) shrink-0" style={{ fontSize: "15px" }} onClick={() => open(r)}
                      aria-label={`Edit ${r.title}`}>Edit</button>
                  </li>
                );
              })}
            </ul>
          )}
          <button className="btn-ghost" style={{ padding: "10px 16px" }} onClick={() => open(null)}>Add a Reminder</button>
          <Err text={error} />
          <Done text={done} />
        </>
      ) : (
        <form ref={focusRef} className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Field id="rm-title" label="Reminder">
            <input id="rm-title" className={input} style={inputStyle} value={title} placeholder="e.g. Flea and tick dose"
              onChange={(e) => setTitle(e.target.value)} autoFocus={editing === "new"} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="rm-day" label="Date">
              <input id="rm-day" type="date" className={input} style={inputStyle} value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
            <Field id="rm-time" label="Time">
              <input id="rm-time" type="time" className={input} style={inputStyle} value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="rm-cat" label="Category">
              <select id="rm-cat" className={input} style={inputStyle} value={category} onChange={(e) => setCategory(e.target.value)}>
                {REMINDER_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field id="rm-repeat" label="Repeat">
              <select id="rm-repeat" className={input} style={inputStyle} value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
                <option value={0}>Never</option>
                {REMINDER_REPEATS.map(([n, l]) => <option key={n} value={n}>{l}</option>)}
              </select>
            </Field>
          </div>
          <Field id="rm-notes" label="Note (optional)">
            <textarea id="rm-notes" className={input} style={inputStyle} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {editingMine ? (
            <div className="font-inter">
              <label className="flex items-center gap-2 min-h-11 text-(--charcoal)">
                <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} aria-describedby="rm-private-help" />
                Private
              </label>
              <p id="rm-private-help" className="text-(--slate-gray) mt-1" style={{ fontSize: "14px" }}>
                {isPrivate
                  ? "Only you see this reminder."
                  : `Everyone who owns ${petName} sees it and can check it off. Sitters see it if it's due during their sit.`}
              </p>
            </div>
          ) : (
            <p className="font-inter text-(--slate-gray)" style={{ fontSize: "14px" }}>
              Added by {addedBy(editing as ReminderDoc)}. Everyone who owns {petName} can change it or check it off.
            </p>
          )}
          <Err text={error} />
          <Buttons saving={saving} canSave={canSave} onCancel={() => setEditing(null)}
            onDelete={editing !== "new" && canDeleteReminder(editing as ReminderDoc, uid, petOwnerId) ? remove : undefined} />
        </form>
      )}
    </Shell>
  );
}
