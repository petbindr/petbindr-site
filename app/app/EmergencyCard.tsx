"use client";

// The Emergency card (2026-12-13), as the iPhone app's (EmergencyCardView.swift):
// call buttons first, the experts' own first aid pages, the owner's emergency
// notes and a first aid kit list. No first aid instructions of PetBindr's own
// (emergency.ts). The pieces are shared with the sitter link page (/s).
// Works from the browser's saved copy of the pet; the web links need a connection.

import { useEffect, useState } from "react";
import { doc, onSnapshot, updateDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { firebase } from "./firebase";
import { canDial } from "./sitter";
import { Disclaimer, CallRow, PoisonLineRows, Footnote, ExpertLinks, KitChecklist } from "./EmergencyParts";
import { sendOrQueue, savedText, NOT_SAVED } from "./saving";
import { IPHONE_APP_NOT_OUT } from "./iphoneApp";
import { EMERGENCY_NOTES_LIMIT, notesLength, expertLinks } from "./emergency";

// MARK: - The card on /app

type Vet = { name?: string; phoneNumber?: string } | null | undefined;
type Contact = { id?: string; name?: string; relationship?: string; phoneNumber?: string };
export type EmergencyPet = {
  name?: string; species?: string; ownerId?: string; emergencyNotes?: string; isDeceased?: boolean;
  primaryVetClinic?: Vet; emergencyVetClinic?: Vet; secondaryEmergencyVetClinic?: Vet;
};

const dialable = (v: Vet): v is { name?: string; phoneNumber: string } => !!v && !!v.phoneNumber && canDial(v.phoneNumber);

/**
 * Owners and co-owners: the household's contacts (the main owner's for a
 * co-owner, through getSharedHousehold as the app) and the notes to edit.
 * Sitters: read-only; contacts only when the share has Emergency Contacts on.
 */
export default function EmergencyCard({ petId, pet, uid, sitter, onClose }: {
  petId: string; pet: EmergencyPet; uid: string;
  sitter?: { ownerId: string; contacts: boolean };
  onClose: () => void;
}) {
  const owner = !sitter;
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsError, setContactsError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const name = pet.name || "Pet";
  const mainOwner = pet.ownerId || "";

  useEffect(() => { window.scrollTo(0, 0); }, []);

  useEffect(() => {
    setContacts([]); setContactsError(false);
    const { db, functions } = firebase();
    // My own pet: my household, read live (and from the browser's saved copy offline)
    if (owner && mainOwner === uid) {
      return onSnapshot(doc(db, "households", uid),
        (s) => { setContacts(((s.data() as { emergencyContacts?: Contact[] } | undefined)?.emergencyContacts) || []); setContactsError(false); },
        () => setContactsError(true));
    }
    const ask = owner ? { ownerId: mainOwner, as: "coOwner" } : sitter!.contacts ? { ownerId: sitter!.ownerId, source: "petbindr.com" } : null;
    if (!ask || !ask.ownerId) return;
    let cancelled = false;
    httpsCallable<unknown, { household: { emergencyContacts?: Contact[] } | null }>(functions, "getSharedHousehold")(ask)
      .then((r) => { if (!cancelled) setContacts(r.data.household?.emergencyContacts || []); })
      .catch((e) => {
        // A sitter whose access ended (or not started) sees no contacts, as the app
        if (!cancelled && !String((e as { code?: string }).code || "").includes("permission-denied")) setContactsError(true);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, mainOwner, owner, sitter?.ownerId, sitter?.contacts]);

  const shownContacts = contacts.filter((c) => (c.name || "").trim() && c.phoneNumber && canDial(c.phoneNumber));
  const missingVets = [!dialable(pet.primaryVetClinic) && "your vet", !dialable(pet.emergencyVetClinic) && "an emergency vet"].filter(Boolean) as string[];
  const notes = (pet.emergencyNotes || "").trim();
  const vetDetail = (v: Vet) => (v?.name || "").trim() || null;

  return (
    <div className="space-y-5">
      <button className="font-inter underline text-(--bindr-navy)" style={{ minHeight: 44 }} onClick={onClose}>← Back to {name}</button>
      <h1 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "clamp(26px, 6vw, 34px)" }}>Emergency</h1>
      <Disclaimer />

      <Panel title="Call for Help">
        <ul className="space-y-1">
          {dialable(pet.primaryVetClinic) && <CallRow title="Your Vet" number={pet.primaryVetClinic.phoneNumber} detail={vetDetail(pet.primaryVetClinic)} />}
          {dialable(pet.emergencyVetClinic) && <CallRow title="Emergency Vet" number={pet.emergencyVetClinic.phoneNumber} detail={vetDetail(pet.emergencyVetClinic)} />}
          {dialable(pet.secondaryEmergencyVetClinic) && <CallRow title="Backup Emergency Vet" number={pet.secondaryEmergencyVetClinic.phoneNumber} detail={vetDetail(pet.secondaryEmergencyVetClinic)} />}
          {shownContacts.map((c, i) => <CallRow key={c.id || i} title={c.name!.trim()} number={c.phoneNumber!} detail={(c.relationship || "").trim() || null} />)}
          <PoisonLineRows />
        </ul>
        {contactsError && <p className="font-inter mt-2" role="alert" style={{ fontSize: "14px", color: "var(--error-red)" }}>Couldn&apos;t load the emergency contacts. Check your connection.</p>}
        {/* There's no vet or contacts editor on the website yet: say where they're added */}
        {owner && (missingVets.length > 0 || (shownContacts.length === 0 && !contactsError)) && (
          <Footnote>
            {[missingVets.length > 0 ? `No phone number for ${missingVets.join(" or ")} yet.` : "",
              shownContacts.length === 0 ? "No emergency contacts yet." : ""].filter(Boolean).join(" ")}
            {" "}Vets and emergency contacts are added in the PetBindr iPhone app. {IPHONE_APP_NOT_OUT}
          </Footnote>
        )}
      </Panel>

      <Panel><ExpertLinks links={expertLinks(pet.species)} /></Panel>

      <Panel title="Emergency Notes">
        {editing && owner ? (
          <NotesEditor petId={petId} initial={pet.emergencyNotes || ""} onDone={(msg) => { setEditing(false); setDone(msg); }} />
        ) : (
          <div className="font-inter space-y-3">
            {notes
              ? <p className="text-(--charcoal) whitespace-pre-line" data-testid="emergency-notes">{notes}</p>
              : <p className="text-(--slate-gray)" style={{ fontSize: "15px" }}>
                  {owner ? "Allergies, what your vet told you, where the carrier is: anything a sitter should know in an emergency." : "No emergency notes yet."}
                </p>}
            {owner && !pet.isDeceased && (
              <button className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} onClick={() => { setDone(null); setEditing(true); }}>
                {notes ? "Edit Emergency Notes" : "Add Emergency Notes"}
              </button>
            )}
            {done && <p role="status" className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{done}</p>}
            {owner && <Footnote>Co-owners and sitters see these notes.</Footnote>}
          </div>
        )}
      </Panel>

      <Panel><KitChecklist species={pet.species} /></Panel>
    </div>
  );
}

function Panel({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-5 md:p-6" style={{ background: "var(--pure-white)", border: "1px solid var(--mist-gray)" }}>
      {title && <h2 className="font-fraunces font-semibold mb-3" style={{ fontSize: "20px", color: "var(--bindr-navy)" }}>{title}</h2>}
      {children}
    </section>
  );
}

function NotesEditor({ petId, initial, onDone }: { petId: string; initial: string; onDone: (msg: string) => void }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = notesLength(text);
  const tooLong = count > EMERGENCY_NOTES_LIMIT;

  async function save() {
    setBusy(true); setError(null);
    try {
      const how = await sendOrQueue(updateDoc(doc(firebase().db, "pets", petId), { emergencyNotes: text.trim() }));
      onDone(savedText("Emergency notes saved.", how));
    } catch {
      setError(NOT_SAVED);
      setBusy(false);
    }
  }

  return (
    <div className="font-inter space-y-2">
      <label className="block">
        <span className="sr-only">Emergency notes</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6}
          placeholder="Allergies, what your vet told you, where the carrier is"
          aria-describedby="emergency-notes-count"
          className="w-full rounded-xl px-4 py-3 text-(--charcoal)"
          style={{ border: "1px solid var(--field-border)", background: "var(--warm-cream)", fontSize: "16px" }} />
      </label>
      <p id="emergency-notes-count" style={{ fontSize: "13px", color: tooLong ? "var(--error-red)" : "var(--slate-gray)" }}>
        {count.toLocaleString()} of {EMERGENCY_NOTES_LIMIT.toLocaleString()} characters. Co-owners and sitters see these notes.
      </p>
      {error && <p role="alert" style={{ fontSize: "14px", color: "var(--error-red)" }}>{error}</p>}
      <div className="flex gap-2">
        <button className="btn-coral" style={{ padding: "8px 16px" }} disabled={busy || tooLong} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button className="btn-ghost" style={{ padding: "8px 16px" }} disabled={busy} onClick={() => onDone("")}>Cancel</button>
      </div>
    </div>
  );
}
