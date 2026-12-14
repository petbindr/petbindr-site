"use client";

// The vets and emergency contacts editors on the Emergency card (list 76 #7), for
// owners and co-owners. The shapes, limits and checks are in emergencyEdit.ts.
// Vets are saved on the pet like the rest of /app: with no signal the save is kept
// on this device and sent later (sendOrQueue says so). Emergency contacts go through
// the saveMyHousehold function, as the app's: that needs a connection, and says so.

import { useState } from "react";
import { useFocusOnOpen } from "./focusOnOpen";
import { deleteField, doc, updateDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { firebase } from "./firebase";
import { canDial } from "./sitter";
import { newId } from "./care";
import { notSaved, savedText, sendOrQueue } from "./saving";
import {
  VET_SLOTS, VET_FIELDS, storedVet, vetForm, vetChanges, vetConflictText, type VetForm, type VetSlot,
  CONTACT_LIMITS, CONTACTS_MAX, CONTACTS_NEED_CONNECTION, relationships, contactForm, contactProblem, cleanContact,
  contactsPayload, contactsSaveError, type ContactForm, type EmergencyContact,
} from "./emergencyEdit";

const inputCls = "w-full min-h-11 rounded-lg px-3 py-2 font-inter text-(--charcoal)";
const inputStyle = { border: "1px solid var(--field-border)", background: "var(--input-bg, white)", fontSize: "16px" };
const labelCls = "block font-inter text-(--slate-gray) mb-1";

function Text({ id, label, value, onChange, type, maxLength, autoComplete, multiline, describedBy }: {
  id: string; label: string; value: string; onChange: (v: string) => void; type?: string; maxLength?: number;
  autoComplete?: string; multiline?: boolean; describedBy?: string;
}) {
  return (
    <div>
      <label className={labelCls} htmlFor={id} style={{ fontSize: "14px" }}>{label}</label>
      {multiline
        ? <textarea id={id} className={inputCls} style={inputStyle} rows={3} value={value} maxLength={maxLength}
            aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} />
        : <input id={id} className={inputCls} style={inputStyle} type={type || "text"} value={value} maxLength={maxLength}
            autoComplete={autoComplete} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}

/** Under a phone box: whether the card will have a call button for it (docs/phone-links.md) */
function DialHint({ id, number }: { id: string; number: string }) {
  if (!number.trim() || canDial(number)) return null;
  return (
    <p id={id} className="font-inter mt-1" style={{ fontSize: "13px", color: "var(--slate-gray)" }}>
      No call button for this: it can&apos;t be read as one phone number. It&apos;s saved as you typed it.
    </p>
  );
}

function Buttons({ saving, canSave, onCancel, saveLabel = "Save" }: { saving: boolean; canSave: boolean; onCancel: () => void; saveLabel?: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="btn-coral" style={{ padding: "10px 18px" }} disabled={!canSave || saving}>{saving ? "Saving…" : saveLabel}</button>
      <button type="button" className="btn-ghost" style={{ padding: "10px 16px" }} onClick={onCancel} disabled={saving}>Cancel</button>
    </div>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? <p role="alert" className="font-inter" style={{ fontSize: "14px", color: "var(--error-red)" }}>{text}</p> : null;
}

// MARK: - Vets

type PetWithVets = Parameters<typeof storedVet>[0];

/** The three vet slots of the app's Edit Vet Info. `pet`: the live pet (a change elsewhere meanwhile is checked against it). */
export function VetsEditor({ petId, pet, onDone }: { petId: string; pet: PetWithVets; onDone: (msg: string) => void }) {
  const [opened] = useState(() => ({ ...pet }));
  const [forms, setForms] = useState<Record<VetSlot, VetForm>>(() =>
    Object.fromEntries(VET_SLOTS.map((s) => [s.key, vetForm(storedVet(pet, s.key), newId)])) as Record<VetSlot, VetForm>);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (slot: VetSlot, key: keyof VetForm, v: string) => setForms((f) => ({ ...f, [slot]: { ...f[slot], [key]: v } }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { changes, conflicts } = vetChanges(opened, forms, pet, deleteField);
    if (conflicts.length) { setError(vetConflictText(conflicts)); return; }
    if (!Object.keys(changes).length) { onDone(""); return; }
    setSaving(true);
    try {
      const how = await sendOrQueue(updateDoc(doc(firebase().db, "pets", petId), changes));
      onDone(savedText("Vets saved.", how));
    } catch (e) {
      setError(notSaved(e));
      setSaving(false);
    }
  }

  const focusRef = useFocusOnOpen<HTMLFormElement>();
  return (
    <form ref={focusRef} onSubmit={save} className="font-inter space-y-5" aria-label="Edit vets">
      {VET_SLOTS.map((slot) => (
        <fieldset key={slot.key} className="space-y-3">
          <legend className="font-semibold text-(--bindr-navy)" style={{ fontSize: "16px" }}>{slot.title}</legend>
          <p className="text-(--slate-gray)" style={{ fontSize: "13px", marginTop: 0 }}>{slot.help} Leave the clinic name empty to remove it.</p>
          {VET_FIELDS.map((f) => {
            const id = `vet-${slot.key}-${f.key}`;
            const value = forms[slot.key][f.key as keyof VetForm] || "";
            return (
              <div key={f.key}>
                <Text id={id} label={f.label} value={value} type={f.type} autoComplete={f.autoComplete}
                  multiline={f.key === "notes"} maxLength={f.key === "notes" ? 2000 : 500}
                  describedBy={f.key === "phoneNumber" ? `${id}-hint` : undefined}
                  onChange={(v) => set(slot.key, f.key as keyof VetForm, v)} />
                {f.key === "phoneNumber" && <DialHint id={`${id}-hint`} number={value} />}
              </div>
            );
          })}
        </fieldset>
      ))}
      <ErrorLine text={error} />
      <Buttons saving={saving} canSave onCancel={() => onDone("")} />
    </form>
  );
}

// MARK: - Emergency contacts

/**
 * The household's emergency contacts (the app's Emergency Contacts screen): edit the
 * list, then Save sends it whole. `mainOwner`: the pet's main owner; for a co-owner
 * that's whose list is saved (co-owners share one list). `basedOn`: the list's last
 * change as loaded. `onSaved`: the list and stamp the server answered with.
 */
export function ContactsEditor({ uid, mainOwner, petName, initial, basedOn, onSaved, onDone }: {
  uid: string; mainOwner: string; petName: string; initial: EmergencyContact[]; basedOn: number | null;
  onSaved: (list: EmergencyContact[], updatedAt: number | null) => void; onDone: (msg: string) => void;
}) {
  const [start] = useState(initial);
  // The stamp of the list this form opened with (review fl76 ii-1): the card reads the household live,
  // so its stamp moves when someone else saves meanwhile, and sending that one would let this save
  // replace their change without a word
  const [openedStamp] = useState(basedOn);
  const [list, setList] = useState<EmergencyContact[]>(start);
  const [editing, setEditing] = useState<{ index: number | null; form: ContactForm } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const coOwner = !!mainOwner && mainOwner !== uid;
  const changed = JSON.stringify(list) !== JSON.stringify(start);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!changed) { onDone(""); return; }
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setError(CONTACTS_NEED_CONNECTION); return; }
    setSaving(true);
    try {
      const call = httpsCallable<unknown, { household?: { emergencyContacts?: EmergencyContact[]; updatedAt?: number } | null }>(
        firebase().functions, "saveMyHousehold", { timeout: 20000 });
      const r = await call(contactsPayload(list, openedStamp, uid, mainOwner));
      const h = r.data?.household;
      onSaved(h?.emergencyContacts || list, typeof h?.updatedAt === "number" ? h.updatedAt : null);
      onDone("Emergency contacts saved.");
    } catch (err) {
      setError(contactsSaveError(err));
      setSaving(false);
    }
  }

  // Before the early return (review fl81 c-2: React threw when a contact's editor opened or closed)
  const focusRef = useFocusOnOpen<HTMLFormElement>(!editing);
  if (editing) {
    const saved = editing.index === null ? null : list[editing.index];
    return (
      <ContactEditor form={editing.form} saved={saved} isNew={editing.index === null}
        onCancel={() => setEditing(null)}
        onDone={(c) => {
          setList((l) => editing.index === null ? [...l, c] : l.map((x, i) => (i === editing.index ? c : x)));
          setEditing(null);
        }} />
    );
  }

  return (
    <form ref={focusRef} onSubmit={save} className="font-inter space-y-3" aria-label="Edit emergency contacts">
      <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>
        {coOwner
          ? `These are the main owner's contacts for ${petName}. Everyone who owns ${petName} shares this one list and can change it. Sitters see it based on sharing permissions.`
          : "These contacts are shared across all your pets and visible to sitters based on sharing permissions."}
      </p>
      {list.length === 0
        ? <p className="text-(--slate-gray)" style={{ fontSize: "15px" }}>No emergency contacts added yet.</p>
        : (
          <ul className="space-y-2">
            {list.map((c, i) => (
              <li key={c.id || i} className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2" style={{ border: "1px solid var(--mist-gray)" }}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-(--charcoal)">{c.name}</span>
                  <span className="block text-(--slate-gray)" style={{ fontSize: "14px" }}>{[c.relationship, c.phoneNumber].filter(Boolean).join(" · ")}</span>
                </span>
                <button type="button" className="btn-ghost" style={{ padding: "6px 12px", fontSize: "14px", minHeight: 44 }}
                  aria-label={`Edit ${c.name}`} disabled={saving}
                  onClick={() => setEditing({ index: i, form: contactForm(c, newId) })}>Edit</button>
                <button type="button" className="btn-ghost" style={{ padding: "6px 12px", fontSize: "14px", minHeight: 44 }}
                  aria-label={`Remove ${c.name}`} disabled={saving}
                  onClick={() => setList((l) => l.filter((_, j) => j !== i))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      {list.length < CONTACTS_MAX
        ? <button type="button" className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} disabled={saving}
            onClick={() => setEditing({ index: null, form: contactForm(null, newId) })}>Add Contact</button>
        : <p className="text-(--slate-gray)" style={{ fontSize: "13px" }}>You can keep up to {CONTACTS_MAX} emergency contacts.</p>}
      {changed && <p className="text-(--slate-gray)" style={{ fontSize: "13px" }}>Changes aren&apos;t kept until you save. Saving needs a connection.</p>}
      <ErrorLine text={error} />
      <Buttons saving={saving} canSave={changed} onCancel={() => onDone("")} />
    </form>
  );
}

function ContactEditor({ form: start, saved, isNew, onCancel, onDone }: {
  form: ContactForm; saved: EmergencyContact | null; isNew: boolean; onCancel: () => void; onDone: (c: EmergencyContact) => void;
}) {
  const [f, setF] = useState(start);
  const [tried, setTried] = useState(false);
  const problem = contactProblem(f, saved);
  const set = (k: keyof ContactForm) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const focusRef = useFocusOnOpen<HTMLFormElement>();
  return (
    <form ref={focusRef} className="font-inter space-y-3" aria-label={isNew ? "Add emergency contact" : "Edit emergency contact"}
      onSubmit={(e) => { e.preventDefault(); setTried(true); if (!problem) onDone(cleanContact(f)); }}>
      <h3 className="font-semibold text-(--bindr-navy)" style={{ fontSize: "16px" }}>{isNew ? "Add Emergency Contact" : "Edit Contact"}</h3>
      <Text id="contact-name" label="Name" value={f.name} onChange={set("name")} maxLength={CONTACT_LIMITS.name} autoComplete="off" />
      <div>
        <label className={labelCls} htmlFor="contact-relationship" style={{ fontSize: "14px" }}>Relationship</label>
        <select id="contact-relationship" className={inputCls} style={inputStyle} value={f.relationship} onChange={(e) => set("relationship")(e.target.value)}>
          {relationships(saved?.relationship).map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      <div>
        <Text id="contact-phone" label="Phone Number" type="tel" value={f.phoneNumber} onChange={set("phoneNumber")}
          maxLength={CONTACT_LIMITS.phoneNumber} autoComplete="off" describedBy="contact-phone-hint" />
        <DialHint id="contact-phone-hint" number={f.phoneNumber} />
      </div>
      <Text id="contact-email" label="Email (optional)" type="email" value={f.email} onChange={set("email")} maxLength={CONTACT_LIMITS.email} autoComplete="off" />
      <Text id="contact-address" label="Address (optional)" value={f.address} onChange={set("address")} maxLength={CONTACT_LIMITS.address} autoComplete="off" />
      <Text id="contact-notes" label="Notes (optional)" value={f.notes} onChange={set("notes")} maxLength={CONTACT_LIMITS.notes} multiline />
      <ErrorLine text={tried ? problem : null} />
      <Buttons saving={false} canSave saveLabel={isNew ? "Add" : "Done"} onCancel={onCancel} />
      <p className="text-(--slate-gray)" style={{ fontSize: "13px" }}>Then Save the list to keep it.</p>
    </form>
  );
}
