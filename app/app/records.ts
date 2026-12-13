// Health records in the iPhone app's format (Swift HealthRecord), written from
// petbindr.com/app (AddToRecord). Plain TypeScript so tests can import it.
import { Timestamp } from "firebase/firestore";

/** A record in the app's format (Swift HealthRecord) */
export function healthRecordDoc(petId: string, uid: string, type: "Weight" | "Vet Visit" | "Vaccination", day: Date, fields: {
  title: string; notes?: string;
  weightData?: { weight: number; unit: "lbs" | "kg" | "g" };
  vaccinationData?: { vaccineName: string; nextDueDate?: Date | null; administeredBy?: string };
  vetVisitData?: { clinicName: string; reason: string; veterinarianName?: string; diagnosis?: string; treatment?: string };
}, now = new Date(), id = crypto.randomUUID().toUpperCase()) {
  const clean = <T extends Record<string, unknown>>(o: T) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as T;
  return {
    id,
    data: {
      id, petId, type,
      date: Timestamp.fromDate(day),
      // The rules' caps (review 2026-12-01 #13): 200 for a title, 5,000 for notes
      title: fields.title.slice(0, 200),
      notes: (fields.notes || "").trim().slice(0, 5000),
      source: "owner",
      createdAt: Timestamp.fromDate(now),
      createdBy: uid,
      attachments: [],
      ...(fields.weightData ? { weightData: fields.weightData } : {}),
      ...(fields.vetVisitData ? { vetVisitData: clean(vetVisitCapped(fields.vetVisitData)) } : {}),
      ...(fields.vaccinationData ? { vaccinationData: vaccinationFields(fields.vaccinationData) } : {}),
    },
  };
}

/** A vet visit's texts cut to the rules' caps (review 2026-12-03 #1): 200 for the
 * clinic and vet, 5,000 for the reason, diagnosis and treatment. Uncut, the whole record was refused. */
export function vetVisitCapped(v: { clinicName: string; reason: string; veterinarianName?: string; diagnosis?: string; treatment?: string }) {
  const short = (t?: string) => (t === undefined ? undefined : t.trim().slice(0, 200));
  const long = (t?: string) => (t === undefined ? undefined : t.trim().slice(0, 5000));
  return {
    clinicName: short(v.clinicName) as string, reason: long(v.reason) as string,
    veterinarianName: short(v.veterinarianName), diagnosis: long(v.diagnosis), treatment: long(v.treatment),
  };
}

/** "2026-11-12" from a date input → that day at noon, local time (clear of time-zone edges) */
export function dayFromInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return isNaN(d.getTime()) ? null : d;
}


/** Saving the pet's notes from petbindr.com/app: true when someone (the app,
 * another tab, a co-owner) changed them after this editor opened, and the
 * change isn't the same text being saved. Saving anyway would erase theirs. */
export function notesChangedSinceOpened(opened: string, latest: string, mine: string): boolean {
  return latest !== opened && latest.trim() !== mine.trim();
}


// ---- Vaccines, allergies and reminders on petbindr.com/app (2026-11-24, review #14) ----
// Same shapes the iPhone app decodes (Swift VaccinationData, Allergy, CustomReminder):
// every field it needs is always written, optional ones are left out when empty.

function vaccinationFields(v: { vaccineName: string; nextDueDate?: Date | null; administeredBy?: string }) {
  return {
    // The rules cap these at 200 too (review 2026-12-02 #13)
    vaccineName: v.vaccineName.trim().slice(0, 200),
    ...(v.nextDueDate ? { nextDueDate: Timestamp.fromDate(v.nextDueDate) } : {}),
    ...(v.administeredBy && v.administeredBy.trim() ? { administeredBy: v.administeredBy.trim().slice(0, 200) } : {}),
  };
}

export type VaccineForm = { vaccineName: string; given: Date; nextDue: Date | null; administeredBy: string; notes: string };

/** A new vaccine record, titled by the vaccine's name (as the app does when no title is typed) */
export function vaccineDoc(petId: string, uid: string, f: VaccineForm, now = new Date(), id?: string) {
  return healthRecordDoc(petId, uid, "Vaccination", f.given, {
    title: f.vaccineName.trim(), notes: f.notes,
    vaccinationData: { vaccineName: f.vaccineName, nextDueDate: f.nextDue, administeredBy: f.administeredBy },
  }, now, id);
}

const sameDay = (a: Date | null, b: Date | null) => (a ? a.getTime() : null) === (b ? b.getTime() : null);

/** Only what changed, as field paths (keeps the manufacturer, lot number and
 * attachments the app may have added, and a co-owner's other edits) */
export function vaccineChanges(opened: VaccineForm, edited: VaccineForm, openedTitle = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const name = edited.vaccineName.trim().slice(0, 200);
  if (name !== opened.vaccineName.trim().slice(0, 200)) {
    out["vaccinationData.vaccineName"] = name;
    // The title follows the name only when it was the name (a title typed in
    // the app, like "Annual Rabies Booster", stays)
    // name is cut to the rules' 200, like a new record's (review 2026-12-02 #13)
    if (!openedTitle.trim() || openedTitle.trim() === opened.vaccineName.trim()) out.title = name;
  }
  if (!sameDay(opened.given, edited.given)) out.date = Timestamp.fromDate(edited.given);
  if (!sameDay(opened.nextDue, edited.nextDue)) {
    out["vaccinationData.nextDueDate"] = edited.nextDue ? Timestamp.fromDate(edited.nextDue) : null;
  }
  if (edited.administeredBy.trim() !== opened.administeredBy.trim()) {
    out["vaccinationData.administeredBy"] = edited.administeredBy.trim().slice(0, 200) || null;
  }
  if (edited.notes.trim() !== opened.notes.trim()) out.notes = edited.notes.trim().slice(0, 5000);
  return out;
}

// The rules' vaccine details (firestore.rules validHealthRecord): these fields
// only, the texts at most 200 characters
const VACCINE_KEYS = ["vaccineName", "manufacturer", "lotNumber", "expirationDate", "nextDueDate", "administeredBy"];
const VACCINE_TEXTS = ["vaccineName", "manufacturer", "lotNumber", "administeredBy"];

/** Stored vaccine details the rules would refuse (saved before their caps, or
 * by an older app with a field they don't list) put right: only the rules'
 * fields, texts cut to 200. null when they already pass. */
export function vaccineDetailsFixed(stored: unknown): Record<string, unknown> | null {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return null;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
    if (!VACCINE_KEYS.includes(k)) { changed = true; continue; }
    if (VACCINE_TEXTS.includes(k) && typeof v === "string" && v.length > 200) { out[k] = v.slice(0, 200); changed = true; }
    else out[k] = v;
  }
  return changed ? out : null;
}

/** vaccineChanges for a record whose stored details (`stored`, read just
 * before saving) the rules would refuse: the rules check the whole details
 * map after the save, so a field-path edit of an older over-cap map was
 * refused (review 2026-12-03 #1). Then the edits go into the whole map, cut
 * to the caps. Otherwise the changes as they are. */
export function vaccineChangesOn(stored: unknown, changes: Record<string, unknown>): Record<string, unknown> {
  return detailChangesOn("vaccinationData", vaccineDetailsFixed(stored), changes);
}

/** Field-path edits of one detail map put into the whole map `fixed` (the
 * stored map, put right for the rules) when there is one; otherwise as they are */
function detailChangesOn(field: string, fixed: Record<string, unknown> | null, changes: Record<string, unknown>): Record<string, unknown> {
  const prefix = `${field}.`;
  const paths = Object.keys(changes).filter((k) => k.startsWith(prefix));
  if (!paths.length) return changes;
  if (!fixed) return changes;
  const out: Record<string, unknown> = { ...changes };
  for (const p of paths) { fixed[p.slice(prefix.length)] = changes[p]; delete out[p]; }
  out[field] = fixed;
  return out;
}

// ---- Weights and vet visits: edit and delete on petbindr.com/app (list 75 #10) ----
// As the app's EditHealthRecordView: a weight's value, unit, date and note; a
// visit's date, clinic, vet, reason, diagnosis, treatment, follow-up date and
// note (its cost is kept as it is: the website never shows costs). Saved as
// the fields changed only, like vaccines, so the app's edits meanwhile stay.

/** A typed weight ("12.4", "4,5" as in the app) within the limits of a new one
 * (AddToRecord): above 0, under 5,000 lbs or kg (5,000,000 g; a draft horse can pass
 * 2,000 lbs, list 75 #17), to 0.1. null otherwise. */
export function parseWeight(text: string, unit: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const v = Math.round(Number(t.replace(",", ".")) * 10) / 10;
  // checked after rounding (list 75 review): "0.04" saved 0, "4999.96" 5000
  if (!Number.isFinite(v) || v <= 0 || v >= (unit === "g" ? 5_000_000 : 5000)) return null;
  return v;
}

export type WeightEdit = { weight: string; unit: string; day: string; notes: string };

/** What a weight edit changes (null: something can't be saved) */
export function weightChanges(opened: WeightEdit, edited: WeightEdit): Record<string, unknown> | null {
  const value = parseWeight(edited.weight, edited.unit);
  const day = dayFromInput(edited.day);
  if (value === null || !day) return null;
  const out: Record<string, unknown> = {};
  // The whole map: it has only these two fields (the rules), so an older map is put right too
  if (edited.weight.trim() !== opened.weight.trim() || edited.unit !== opened.unit) out.weightData = { weight: value, unit: edited.unit };
  if (edited.day !== opened.day) out.date = Timestamp.fromDate(day);
  if (edited.notes.trim() !== opened.notes.trim()) out.notes = edited.notes.trim().slice(0, 5000);
  return out;
}

export type VisitEdit = {
  day: string; clinic: string; reason: string; vet: string; diagnosis: string; treatment: string; followUp: string; notes: string;
};

/** What a visit edit changes (null: the clinic or reason is empty, or a date can't be read).
 * The title follows the reason when it was the reason (or empty), as for vaccines. */
export function visitChanges(opened: VisitEdit, edited: VisitEdit, openedTitle = ""): Record<string, unknown> | null {
  const day = dayFromInput(edited.day);
  const followUp = edited.followUp ? dayFromInput(edited.followUp) : null;
  if (!day || !edited.clinic.trim() || !edited.reason.trim() || (edited.followUp && !followUp)) return null;
  const a = vetVisitCapped({ clinicName: opened.clinic, reason: opened.reason, veterinarianName: opened.vet, diagnosis: opened.diagnosis, treatment: opened.treatment });
  const b = vetVisitCapped({ clinicName: edited.clinic, reason: edited.reason, veterinarianName: edited.vet, diagnosis: edited.diagnosis, treatment: edited.treatment });
  const out: Record<string, unknown> = {};
  for (const k of ["clinicName", "reason", "veterinarianName", "diagnosis", "treatment"] as const) {
    // A cleared optional one is removed (null), as the app leaves it out
    if (a[k] !== b[k]) out[`vetVisitData.${k}`] = b[k] || null;
  }
  if (a.reason !== b.reason && (!openedTitle.trim() || openedTitle.trim() === opened.reason.trim())) out.title = b.reason.slice(0, 200);
  if (edited.followUp !== opened.followUp) out["vetVisitData.followUpDate"] = followUp ? Timestamp.fromDate(followUp) : null;
  if (edited.day !== opened.day) out.date = Timestamp.fromDate(day);
  if (edited.notes.trim() !== opened.notes.trim()) out.notes = edited.notes.trim().slice(0, 5000);
  return out;
}

const VISIT_KEYS = ["clinicName", "veterinarianName", "reason", "diagnosis", "treatment", "followUpDate", "cost"];
const VISIT_CAPS: Record<string, number> = { clinicName: 200, veterinarianName: 200, reason: 5000, diagnosis: 5000, treatment: 5000 };

/** Stored visit details the rules would refuse (a field they don't list, a text
 * over its cap) put right; null when they already pass (vaccineDetailsFixed) */
export function visitDetailsFixed(stored: unknown): Record<string, unknown> | null {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return null;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
    if (!VISIT_KEYS.includes(k)) { changed = true; continue; }
    const cap = VISIT_CAPS[k];
    if (cap && typeof v === "string" && v.length > cap) { out[k] = v.slice(0, cap); changed = true; }
    else out[k] = v;
  }
  return changed ? out : null;
}

/** visitChanges on a record whose stored details (`stored`) the rules would
 * refuse: then the edits go into the whole map, put right (vaccineChangesOn) */
export function visitChangesOn(stored: unknown, changes: Record<string, unknown>): Record<string, unknown> {
  return detailChangesOn("vetVisitData", visitDetailsFixed(stored), changes);
}

export const ALLERGY_CATEGORIES = ["Food", "Environmental", "Medication", "Insect/Flea", "Contact", "Other"] as const;
export const ALLERGY_SEVERITIES = ["Mild", "Moderate", "Severe", "Life-Threatening", "Not specified"] as const;
export type AllergyForm = { allergenName: string; category: string; severity: string; symptoms: string; notes: string; isActive: boolean };

export function allergyDoc(petId: string, f: AllergyForm, id = crypto.randomUUID().toUpperCase()) {
  return {
    id,
    data: {
      id, petId,
      allergenName: f.allergenName.trim(),
      category: (ALLERGY_CATEGORIES as readonly string[]).includes(f.category) ? f.category : "Other",
      severity: (ALLERGY_SEVERITIES as readonly string[]).includes(f.severity) ? f.severity : "Moderate",
      symptoms: f.symptoms.trim(),
      notes: f.notes.trim(),
      isActive: f.isActive,
    },
  };
}

export function allergyChanges(opened: AllergyForm, edited: AllergyForm): Record<string, unknown> {
  const next = allergyDoc("", edited, "").data as Record<string, unknown>;
  const before = allergyDoc("", opened, "").data as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of ["allergenName", "category", "severity", "symptoms", "notes", "isActive"]) {
    if (next[k] !== before[k]) out[k] = next[k];
  }
  return out;
}

// Reminders (customReminders, ownerId = who made it). Since Fresh list 16 R1
// (2026-11-30) a pet's owner and co-owners all see, edit and check off each
// other's reminders for the pet, unless its maker made it private (private: true).
// Only the maker changes `private`; delete: the maker or the pet's primary owner.
export const REMINDER_CATEGORIES = ["Feeding", "Vet Visit", "Vaccination", "Medication", "Supplies", "Grooming", "Health", "Custom"] as const;
export const REMINDER_REPEATS: [number, string][] = [
  [1, "Daily"], [7, "Weekly"], [14, "Every 2 weeks"], [21, "Every 3 weeks"], [28, "Every 4 weeks"], [30, "Monthly"],
  [42, "Every 6 weeks"], [60, "Every 2 months"], [90, "Every 3 months"], [180, "Every 6 months"], [365, "Yearly"],
];
export type ReminderForm = { title: string; date: Date; category: string; notes: string; repeatDays: number | null; private?: boolean };

/** `uid`: who made it (the next of a repeating one keeps its maker, whoever checks it off).
 *  `rolledFrom`: the repeating reminder this next one follows (the rules need it
 *  when a co-owner makes it in its maker's name; review 2026-12-01 #10) */
export function reminderDoc(uid: string, petId: string, f: ReminderForm, id = crypto.randomUUID().toUpperCase(), rolledFrom?: string) {
  return {
    id,
    data: {
      id, ownerId: uid, petId,
      // Always there: the other owners' query asks for private == false
      private: f.private === true,
      // A next copy keeps the title exactly (review 2026-12-02 #3: the rules
      // match it with the one it follows, and the app saves stray spaces)
      title: rolledFrom ? f.title.slice(0, 200) : f.title.trim().slice(0, 200),
      date: Timestamp.fromDate(f.date),
      category: (REMINDER_CATEGORIES as readonly string[]).includes(f.category) ? f.category : "Custom",
      notes: rolledFrom ? f.notes.slice(0, 5000) : f.notes.trim().slice(0, 5000),
      isCompleted: false,
      isRecurring: !!f.repeatDays,
      ...(f.repeatDays ? { recurringFrequencyDays: f.repeatDays } : {}),
      ...(rolledFrom ? { rolledFrom } : {}),
    },
  };
}

export function reminderChanges(opened: ReminderForm, edited: ReminderForm): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (edited.title.trim() !== opened.title.trim()) out.title = edited.title.trim().slice(0, 200);
  if (edited.date.getTime() !== opened.date.getTime()) out.date = Timestamp.fromDate(edited.date);
  if (edited.category !== opened.category) out.category = edited.category;
  if (edited.notes.trim() !== opened.notes.trim()) out.notes = edited.notes.trim().slice(0, 5000);
  if ((edited.private === true) !== (opened.private === true)) out.private = edited.private === true;
  if ((edited.repeatDays || null) !== (opened.repeatDays || null)) {
    out.isRecurring = !!edited.repeatDays;
    out.recurringFrequencyDays = edited.repeatDays || null;
  }
  return out;
}

/** The app's CalendarStore.nextReminderId: the next one's ID comes from this one's,
 * so checking off in the app and on the web (or twice) makes it once */
/** Who may delete a reminder (the rules): its maker, or the pet's primary owner for a shared one */
export function canDeleteReminder(r: { ownerId: string; private?: boolean }, uid: string, petOwnerId: string): boolean {
  return r.ownerId === uid || (r.private !== true && petOwnerId === uid);
}

/** Mine and the shared ones for the pet, once each (mine first) */
export function mergeReminders<T extends { id: string }>(mine: T[], shared: T[]): T[] {
  const seen = new Set<string>();
  return [...mine, ...shared].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

export async function nextReminderId(id: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`next:${id}`)));
  const hex = Array.from(digest.slice(0, 16)).map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join("-");
}
