// The Emergency card on the website (2026-12-13), the same as the iPhone app's
// (PetBindr EmergencyCardView.swift: keep the wording, numbers and links the same).
// PetBindr writes no first aid instructions of its own (FIRST_AID_DRAFT.md
// section 0): nothing here may say what to do for an animal (no steps, doses,
// diagnoses or "you can wait"). Used by /app's pet page and the sitter link /s.

export const DISCLAIMER = "PetBindr doesn't give veterinary advice. In an emergency, call your vet or an emergency vet.";

/** Checked 2026-12-13 (FIRST_AID_DRAFT.md 4.2). Both charge a fee per case. */
export const POISON_LINES: readonly { name: string; number: string }[] = [
  { name: "ASPCA Animal Poison Control", number: "(888) 426-4435" },
  { name: "Pet Poison Helpline", number: "(855) 764-7661" },
];
export const POISON_LINE_DETAIL = "24/7. A fee may apply.";

/** The app's Pet.emergencyNotesLimit (the rules allow 4,000, for emoji counted twice) */
export const EMERGENCY_NOTES_LIMIT = 2000;

/** Characters as the app counts them (Swift's String.count: what a person sees as one) */
export function notesLength(text: string): number {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<unknown> } }).Segmenter;
  if (Seg) { let n = 0; for (const _ of new Seg(undefined, { granularity: "grapheme" }).segment(text)) n++; return n; }
  return [...text].length;
}

export type ExpertLink = { organization: string; page: string; url: string };

/** An organization's own first aid page (each opened on 2026-12-13, final address after redirects) */
const redCross: ExpertLink = { organization: "American Red Cross", page: "Pet first aid", url: "https://www.redcross.org/take-a-class/resources/learn-pet-first-aid" };
const avma: ExpertLink = { organization: "AVMA", page: "First aid tips for pet owners", url: "https://www.avma.org/resources-tools/pet-owners/emergencycare/first-aid-tips-pet-owners" };
const aspca: ExpertLink = { organization: "ASPCA Animal Poison Control", page: "Poison control", url: "https://www.aspca.org/pet-care/aspca-poison-control" };
const aspcaPlants: ExpertLink = { organization: "ASPCA Animal Poison Control", page: "Toxic and non-toxic plants", url: "https://www.aspca.org/pet-care/aspca-poison-control/toxic-and-non-toxic-plants" };
const petPoisonHelpline: ExpertLink = { organization: "Pet Poison Helpline", page: "Pet Poison Helpline", url: "https://www.petpoisonhelpline.com/" };
const aaep: ExpertLink = { organization: "AAEP", page: "Horse owner resources", url: "https://aaep.org/guidelines-resources/horse-owner-resources/" };

/** Dogs and cats: Red Cross first. Horses: AAEP first. The plants list covers
 *  dogs, cats and horses only. Every pet: AVMA and the two poison lines. */
export function expertLinks(species: string | null | undefined): ExpertLink[] {
  switch (species) {
    case "Dog": case "Cat": return [redCross, avma, aspca, aspcaPlants, petPoisonHelpline];
    case "Horse": return [aaep, avma, aspca, aspcaPlants, petPoisonHelpline];
    default: return [avma, aspca, petPoisonHelpline];
  }
}

/** Several pets on one sitter link: each page once, in the first pet's order */
export function expertLinksForAll(species: (string | null | undefined)[]): ExpertLink[] {
  const out: ExpertLink[] = [];
  for (const s of species.length ? species : [null]) {
    for (const l of expertLinks(s)) if (!out.some((o) => o.url === l.url)) out.push(l);
  }
  return out;
}

export type KitItem = { id: string; name: string };

/** Supplies only (FIRST_AID_DRAFT.md 2.5 without its how-to lines) */
export function kitItems(species: string | null | undefined | (string | null | undefined)[]): KitItem[] {
  const list: KitItem[] = [
    { id: "phones", name: "Phone numbers: your vet, the nearest emergency vet, a poison line" },
    { id: "records", name: "A copy of your pet's records" },
    { id: "thermometer", name: "Digital thermometer" },
    { id: "lubricant", name: "Petroleum jelly" },
    { id: "gauze", name: "Gauze pads and gauze rolls" },
    { id: "nonstick", name: "Non-stick pads" },
    { id: "wrap", name: "Self-sticking bandage wrap" },
    { id: "tape", name: "Adhesive tape" },
    { id: "towels", name: "Clean towels and a blanket" },
    { id: "scissors", name: "Blunt-ended scissors" },
    { id: "tweezers", name: "Tweezers and a tick remover" },
    { id: "saline", name: "Saline solution" },
    { id: "gloves", name: "Disposable gloves" },
    { id: "coldpack", name: "Cold pack" },
    { id: "muzzle", name: "A muzzle that fits" },
    { id: "leash", name: "A spare leash and collar, or a carrier" },
    { id: "cone", name: "An e-collar (cone)" },
    { id: "flashlight", name: "A flashlight" },
    { id: "styptic", name: "Styptic powder" },
  ];
  if ((Array.isArray(species) ? species : [species]).includes("Horse")) {
    list.push({ id: "horse", name: "Hoof pick, leg wraps and padding, a stethoscope, a spare halter and lead rope, a bucket" });
  }
  list.push({ id: "prescribed", name: "Medicines your vet prescribed for your pet, with the vet's written instructions" });
  return list;
}

/** The ticks, kept in this browser: a kit is a household thing, so one list for every pet (as the app) */
export const KIT_KEY = "petbindr.firstAidKitChecked";
type Store = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };

export function kitChecked(store: Store | null): Set<string> {
  try { return new Set((store?.getItem(KIT_KEY) || "").split(",").filter(Boolean)); } catch { return new Set(); }
}

/** Ticks or unticks one item; returns the new set (kept as the app keeps it: sorted, comma-separated) */
export function toggleKit(store: Store | null, id: string): Set<string> {
  const set = kitChecked(store);
  if (set.has(id)) set.delete(id); else set.add(id);
  try { store?.setItem(KIT_KEY, [...set].sort().join(",")); } catch { /* blocked or full: the tick shows until reload */ }
  return set;
}

export function kitStore(): Store | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}
