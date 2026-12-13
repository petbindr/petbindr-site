// Vets and emergency contacts edited on petbindr.com/app (list 76 #7), in the
// iPhone app's shapes so the app reads them back unchanged:
// - Vets live on the pet (pets/{petId}: primaryVetClinic, emergencyVetClinic,
//   secondaryEmergencyVetClinic), as EditVetInfoView.swift saves them: each
//   clinic trimmed, a clinic with no name removed, optional fields left out
//   when empty (VetClinic.cleaned()). Owners and co-owners may write the pet
//   (firestore.rules); only the slots changed here are written, and a slot
//   someone else changed since the form opened stops the save (as the app's
//   FieldMerge / PetChangedElsewhere).
// - Emergency contacts are the household's (households/{ownerId}), written only
//   by the saveMyHousehold function: the whole list with keepHomeFields, and for
//   a co-owner the main owner's list (contactsOf), as HouseholdStore.saveContacts.
//   Shapes and limits as AddEmergencyContactSheet and the server's cleanContacts.
// No Firebase here, so the logic is tested in scripts/emergency-edit-test.mts.

// MARK: - Vets

export type VetClinic = {
  id?: string; name?: string; veterinarianName?: string; address?: string; city?: string; state?: string;
  zipCode?: string; phoneNumber?: string; email?: string; website?: string; hours?: string; notes?: string;
};

export const VET_SLOTS = [
  { key: "primaryVetClinic", title: "Primary Vet Clinic", help: "Your pet's regular veterinarian." },
  { key: "emergencyVetClinic", title: "Emergency Vet Clinic", help: "Where to go after hours or in an emergency." },
  { key: "secondaryEmergencyVetClinic", title: "Backup Emergency Vet", help: "If the emergency vet can't be reached." },
] as const;
export type VetSlot = (typeof VET_SLOTS)[number]["key"];

/** The form's fields, in the app's order (VetClinicFields); `optional` ones are left out of the record when empty */
export const VET_FIELDS: readonly { key: keyof VetClinic; label: string; optional?: boolean; type?: string; autoComplete?: string }[] = [
  { key: "name", label: "Clinic Name" },
  { key: "veterinarianName", label: "Veterinarian (optional)", optional: true },
  { key: "phoneNumber", label: "Phone Number", type: "tel", autoComplete: "off" },
  { key: "address", label: "Street Address" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "zipCode", label: "ZIP Code" },
  { key: "email", label: "Email (optional)", optional: true, type: "email" },
  { key: "website", label: "Website (optional)", optional: true, type: "url" },
  { key: "hours", label: "Hours (optional)", optional: true },
  { key: "notes", label: "Notes (optional)" },
];

export type VetForm = Record<Exclude<keyof VetClinic, "id">, string> & { id: string };

type PetVets = {
  primaryVetClinic?: VetClinic | null; emergencyVetClinic?: VetClinic | null;
  secondaryEmergencyVetClinic?: VetClinic | null; defaultVetClinic?: VetClinic | null;
};

/** A slot's stored clinic. Older records keep the main vet under defaultVetClinic (Pet.swift reads it when primaryVetClinic is missing). */
export function storedVet(pet: PetVets, slot: VetSlot): VetClinic | null {
  const v = slot === "primaryVetClinic" ? pet.primaryVetClinic || pet.defaultVetClinic : pet[slot];
  return v && typeof v === "object" ? v : null;
}

/** The form for one slot: the stored clinic's text, empty boxes when there's none (with a new id, as the app's VetClinic()) */
export function vetForm(v: VetClinic | null | undefined, id: () => string): VetForm {
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  const out = { id: s(v?.id) || id() } as VetForm;
  for (const f of VET_FIELDS) (out as Record<string, string>)[f.key] = s(v?.[f.key]);
  return out;
}

/** As VetClinic.cleaned(): trimmed; no clinic name, no clinic (null) */
export function cleanVet(f: VetForm): VetClinic | null {
  const name = f.name.trim();
  if (!name) return null;
  const out: VetClinic = { id: f.id };
  for (const field of VET_FIELDS) {
    const t = (f[field.key as keyof VetForm] || "").trim();
    if (field.optional && !t) continue;
    (out as Record<string, string>)[field.key] = t;
  }
  return out;
}

/** Same clinic? Field by field, so key order and stored blanks don't count, nor the id
 *  (an older clinic stored without one gets a new id in the form: unchanged all the same) */
function sameVet(a: VetClinic | null, b: VetClinic | null): boolean {
  if (!a || !b) return !a && !b;
  return VET_FIELDS.every((f) => (a[f.key] || "").trim() === (b[f.key] || "").trim());
}

/**
 * The pet fields to write for the vet forms. `opened`: the pet as the form opened;
 * `mine`: the forms; `current`: the pet now. Slots left as they were aren't written,
 * so someone else's change meanwhile stays; a slot changed both here and elsewhere is
 * a conflict (nothing is written). A removed clinic is deleted; a changed main vet also
 * clears the old defaultVetClinic (PetStore.updatePet), so a removal sticks.
 */
export function vetChanges(opened: PetVets, mine: Record<VetSlot, VetForm>, current: PetVets, deleteField: () => unknown):
  { changes: Record<string, unknown>; conflicts: VetSlot[] } {
  const changes: Record<string, unknown> = {};
  const conflicts: VetSlot[] = [];
  for (const { key } of VET_SLOTS) {
    const before = cleanVet(vetForm(storedVet(opened, key), () => ""));
    const after = cleanVet(mine[key]);
    if (sameVet(before, after)) continue;
    if (!sameVet(before, cleanVet(vetForm(storedVet(current, key), () => "")))) { conflicts.push(key); continue; }
    changes[key] = after ?? deleteField();
    if (key === "primaryVetClinic") changes.defaultVetClinic = deleteField();
  }
  return { changes: conflicts.length ? {} : changes, conflicts };
}

export function vetConflictText(conflicts: VetSlot[]): string {
  const names = conflicts.map((k) => VET_SLOTS.find((s) => s.key === k)!.title.toLowerCase());
  return `Not saved: the ${names.join(" and ")} changed since this opened (in the app or another browser). Cancel and open it again to see the latest, then make your change.`;
}

// MARK: - Emergency contacts

export type EmergencyContact = {
  id: string; name: string; relationship: string; phoneNumber: string; email?: string; address?: string; notes: string;
};
export type ContactForm = { id: string; name: string; relationship: string; phoneNumber: string; email: string; address: string; notes: string };

/** The server's limits (cleanContacts in functions/src/household.js; UTF-16 units, as maxLength counts) */
export const CONTACT_LIMITS = { name: 200, phoneNumber: 50, email: 320, address: 500, notes: 2000 } as const;
/** HOME_CONTACTS_MAX in functions/src/household.js */
export const CONTACTS_MAX = 20;

/** The app's choices; a relationship saved elsewhere (e.g. "Co-Owner" from setup) stays selectable */
export function relationships(saved?: string): string[] {
  const list = ["Friend", "Family", "Neighbor", "Other"];
  if (saved && !list.includes(saved)) list.unshift(saved);
  return list;
}

export function contactForm(c: Partial<EmergencyContact> | null | undefined, id: () => string): ContactForm {
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  return {
    id: s(c?.id) || id(), name: s(c?.name), relationship: s(c?.relationship) || "Friend",
    phoneNumber: s(c?.phoneNumber), email: s(c?.email), address: s(c?.address), notes: s(c?.notes),
  };
}

/** As AddEmergencyContactSheet.isPlausibleEmail: something@something.tld, no spaces (empty is fine) */
export function plausibleEmail(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  const parts = t.split("@");
  if (parts.length !== 2 || !parts[0] || t.includes(" ")) return false;
  const domain = parts[1].split(".");
  return domain.length >= 2 && domain.every(Boolean);
}

/** What stops the contact's Add/Done, as the app's sheet (an email saved before the check isn't checked) */
export function contactProblem(f: ContactForm, saved?: Partial<EmergencyContact> | null): string | null {
  if (!f.name.trim()) return "Add a name.";
  if (!f.phoneNumber.trim()) return "Add a phone number.";
  if (!(saved && f.email === (saved.email || "")) && !plausibleEmail(f.email)) {
    return "That doesn't look like an email address. Fix it or clear it to save.";
  }
  return null;
}

/** The contact as the app writes it (Swift's JSONEncoder leaves out empty optionals) */
export function cleanContact(f: ContactForm): EmergencyContact {
  const email = f.email.trim(), address = f.address.trim();
  const out: EmergencyContact = {
    id: f.id, name: f.name.trim(), relationship: f.relationship || "Friend", phoneNumber: f.phoneNumber.trim(), notes: f.notes,
  };
  if (email) out.email = email;
  if (address) out.address = address;
  return out;
}

/** A stored contact as the list sends it back (fields the server cleans to strings) */
export function storedContact(c: Partial<EmergencyContact>, id: () => string): EmergencyContact {
  const f = contactForm(c, id);
  const out: EmergencyContact = { id: f.id, name: f.name, relationship: f.relationship, phoneNumber: f.phoneNumber, notes: f.notes };
  if (f.email) out.email = f.email;
  if (f.address) out.address = f.address;
  return out;
}

/** A Firestore Timestamp, a Date or milliseconds (getSharedHousehold sends milliseconds) → milliseconds, or null */
export function stampMillis(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v instanceof Date) return v.getTime();
  const t = v as { toMillis?: () => number };
  return typeof t.toMillis === "function" ? t.toMillis() : null;
}

/**
 * The saveMyHousehold input for the contacts (HouseholdStore.saveContacts): the whole
 * list, the stored codes kept. `basedOn`: the list's last change as the form opened
 * (null: none saved); the server refuses the save if it changed since. `mainOwner`:
 * a co-owned pet's main owner, whose list co-owners share.
 */
export function contactsPayload(list: EmergencyContact[], basedOn: number | null, uid: string, mainOwner: string): Record<string, unknown> {
  const payload: Record<string, unknown> = { keepHomeFields: true, emergencyContacts: list, basedOn: basedOn === null ? null : Math.round(basedOn) };
  if (mainOwner && mainOwner !== uid) payload.contactsOf = mainOwner;
  return payload;
}

/** The message for a failed contacts save: the server's own words when it refused (changed meanwhile, too many), else the connection */
export const CONTACTS_NEED_CONNECTION = "Not saved: emergency contacts need a connection to save. Check your connection and try again.";
export function contactsSaveError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  const code = String(err?.code || "").replace(/^functions\//, "");
  if ((code === "failed-precondition" || code === "invalid-argument" || code === "permission-denied") && err.message) {
    return `Not saved: ${err.message}`;
  }
  return CONTACTS_NEED_CONNECTION;
}
