"use client";

// The Emergency card (2026-12-13), as the iPhone app's (EmergencyCardView.swift):
// call buttons first, the experts' own first aid pages, the owner's emergency
// notes and a first aid kit list. No first aid instructions of PetBindr's own
// (emergency.ts). The pieces are shared with the sitter link page (/s).
// Works from the browser's saved copy of the pet; the web links need a connection.
// Owners and co-owners edit the vets and emergency contacts here (list 76 #7,
// EmergencyEditors.tsx), so the card no longer sends them to the iPhone app.

import { useEffect, useState } from "react";
import { useFocusOnOpen } from "./focusOnOpen";
import { doc, onSnapshot, updateDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { firebase } from "./firebase";
import { canDial } from "./sitter";
import { Disclaimer, CallRow, PoisonLineRows, Footnote, ExpertLinks, KitChecklist } from "./EmergencyParts";
import { sendOrQueue, savedText, notSaved } from "./saving";
import { EMERGENCY_NOTES_LIMIT, notesLength, expertLinks } from "./emergency";
import { VetsEditor, ContactsEditor } from "./EmergencyEditors";
import { storedVet, storedContact, stampMillis, type VetClinic, type EmergencyContact } from "./emergencyEdit";
import { newId } from "./care";

// MARK: - The card on /app

type Vet = VetClinic | null | undefined;
type Contact = Partial<EmergencyContact>;
export type EmergencyPet = {
  name?: string; species?: string; ownerId?: string; emergencyNotes?: string; isDeceased?: boolean;
  primaryVetClinic?: Vet; emergencyVetClinic?: Vet; secondaryEmergencyVetClinic?: Vet; defaultVetClinic?: Vet;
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
  // The contacts' last change as loaded (the save sends it back), and whether they've loaded
  const [contactsStamp, setContactsStamp] = useState<number | null>(null);
  const [contactsLoaded, setContactsLoaded] = useState(false);
  // false: a former owner kept on as co-owner after handing the pet over sees the
  // new owner's contacts but can't change them (D9, list 83; the server says so)
  const [contactsEditable, setContactsEditable] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editingCalls, setEditingCalls] = useState<"vets" | "contacts" | null>(null);
  const [callsDone, setCallsDone] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const name = pet.name || "Pet";
  const mainOwner = pet.ownerId || "";

  useEffect(() => { window.scrollTo(0, 0); }, []);

  useEffect(() => {
    setContacts([]); setContactsError(false); setContactsLoaded(false); setContactsStamp(null); setContactsEditable(true);
    const { db, functions } = firebase();
    // My own pet: my household, read live (and from the browser's saved copy offline)
    if (owner && mainOwner === uid) {
      return onSnapshot(doc(db, "households", uid),
        (s) => {
          const d = s.data() as { emergencyContacts?: Contact[]; updatedAt?: unknown } | undefined;
          setContacts(d?.emergencyContacts || []); setContactsStamp(stampMillis(d?.updatedAt)); setContactsLoaded(true); setContactsError(false);
        },
        () => setContactsError(true));
    }
    // A sitter: this pet's share and its owner's contacts only (D15, list 83); none for a
    // pet who has passed (D16; the card isn't offered then either)
    const ask = owner ? { ownerId: mainOwner, as: "coOwner" }
      : sitter!.contacts && !pet.isDeceased ? { ownerId: sitter!.ownerId, petId, source: "petbindr.com" } : null;
    // Put in memorial while open: the contacts shown go too (review fl83 c-9)
    if (!owner && pet.isDeceased) { setContacts([]); return; }
    if (!ask || !ask.ownerId) return;
    let cancelled = false;
    httpsCallable<unknown, { household: { emergencyContacts?: Contact[]; updatedAt?: unknown } | null; canEdit?: boolean }>(functions, "getSharedHousehold")(ask)
      .then((r) => {
        if (cancelled) return;
        setContactsEditable(r.data.canEdit !== false);
        setContacts(r.data.household?.emergencyContacts || []); setContactsStamp(stampMillis(r.data.household?.updatedAt)); setContactsLoaded(true);
      })
      .catch((e) => {
        // A sitter whose access ended (or not started) sees no contacts, as the app
        if (!cancelled && !String((e as { code?: string }).code || "").includes("permission-denied")) setContactsError(true);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, mainOwner, owner, sitter?.ownerId, sitter?.contacts, petId, pet.isDeceased]);

  const shownContacts = contacts.filter((c) => (c.name || "").trim() && c.phoneNumber && canDial(c.phoneNumber));
  const primaryVet = storedVet(pet, "primaryVetClinic");
  const missingVets = [!dialable(primaryVet) && "your vet", !dialable(pet.emergencyVetClinic) && "an emergency vet"].filter(Boolean) as string[];
  const notes = (pet.emergencyNotes || "").trim();
  const vetDetail = (v: Vet) => (v?.name || "").trim() || null;

  return (
    <div className="space-y-5">
      <button className="font-inter underline text-(--bindr-navy)" style={{ minHeight: 44 }} onClick={onClose}>← Back to {name}</button>
      <h1 className="font-fraunces font-semibold text-(--bindr-navy)" style={{ fontSize: "clamp(26px, 6vw, 34px)" }}>Emergency</h1>
      <Disclaimer />

      <Panel title="Call for Help">
        <ul className="space-y-1">
          {dialable(primaryVet) && <CallRow title="Your Vet" number={primaryVet.phoneNumber} detail={vetDetail(primaryVet)} />}
          {dialable(pet.emergencyVetClinic) && <CallRow title="Emergency Vet" number={pet.emergencyVetClinic.phoneNumber} detail={vetDetail(pet.emergencyVetClinic)} />}
          {dialable(pet.secondaryEmergencyVetClinic) && <CallRow title="Backup Emergency Vet" number={pet.secondaryEmergencyVetClinic.phoneNumber} detail={vetDetail(pet.secondaryEmergencyVetClinic)} />}
          {shownContacts.map((c, i) => <CallRow key={c.id || i} title={c.name!.trim()} number={c.phoneNumber!} detail={(c.relationship || "").trim() || null} />)}
          <PoisonLineRows />
        </ul>
        {contactsError && <p className="font-inter mt-2" role="alert" style={{ fontSize: "14px", color: "var(--error-red)" }}>Couldn&apos;t load the emergency contacts. Check your connection.</p>}
        {owner && !editingCalls && (missingVets.length > 0 || (shownContacts.length === 0 && !contactsError)) && (
          <Footnote>
            {[missingVets.length > 0 ? `No phone number for ${missingVets.join(" or ")} yet.` : "",
              shownContacts.length === 0 ? "No emergency contacts yet." : ""].filter(Boolean).join(" ")}
          </Footnote>
        )}
        {owner && !pet.isDeceased && !editingCalls && (
          <div className="flex flex-wrap gap-2 mt-3">
            <button className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} onClick={() => { setCallsDone(null); setEditingCalls("vets"); }}>Edit Vets</button>
            {contactsEditable && (
              <button className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} disabled={!contactsLoaded}
                onClick={() => { setCallsDone(null); setEditingCalls("contacts"); }}>Edit Emergency Contacts</button>
            )}
          </div>
        )}
        {owner && !contactsEditable && !editingCalls && (
          <Footnote>These are {name}&apos;s owner&apos;s emergency contacts. You handed {name} over, so you can see them, but only the owner can change them.</Footnote>
        )}
        {callsDone && !editingCalls && <p role="status" className="font-inter text-(--slate-gray) mt-2" style={{ fontSize: "14px" }}>{callsDone}</p>}
      </Panel>

      {owner && editingCalls === "vets" && (
        <Panel title="Vets">
          <VetsEditor petId={petId} pet={pet} onDone={(msg) => { setEditingCalls(null); setCallsDone(msg || null); }} />
        </Panel>
      )}
      {owner && contactsEditable && editingCalls === "contacts" && (
        <Panel title="Emergency Contacts">
          <ContactsEditor uid={uid} mainOwner={mainOwner} petName={name}
            initial={contacts.map((c) => storedContact(c, newId))} basedOn={contactsStamp}
            onSaved={(list, stamp) => { setContacts(list); if (stamp !== null) setContactsStamp(stamp); }}
            onDone={(msg) => { setEditingCalls(null); setCallsDone(msg || null); }} />
        </Panel>
      )}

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
              <button className="btn-ghost" style={{ padding: "8px 14px", fontSize: "15px" }} onClick={() => { setDone(null); setEditing(true); }} data-focus-key="emergency-notes">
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
  const count = notesLength(text.trim()); // as saved
  const tooLong = count > EMERGENCY_NOTES_LIMIT;

  async function save() {
    setBusy(true); setError(null);
    try {
      const how = await sendOrQueue(updateDoc(doc(firebase().db, "pets", petId), { emergencyNotes: text.trim() }));
      onDone(savedText("Emergency notes saved.", how));
    } catch (e) {
      setError(notSaved(e));
      setBusy(false);
    }
  }

  const focusRef = useFocusOnOpen<HTMLDivElement>();
  return (
    <div ref={focusRef} className="font-inter space-y-2">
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
