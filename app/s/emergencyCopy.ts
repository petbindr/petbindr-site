// The sitter link's Emergency card with no signal (list 76 #8). The page itself is kept
// by its service worker (/s-sw.js); the link's data comes from getSitterLink, so with no
// signal there was nothing to show. Each load that works keeps a copy of what the
// "In an emergency" card shows, and only that: names, phone numbers, roles, the vets'
// addresses, the emergency notes and the pets' species (for the first aid pages and kit).
// Kept in this browser (localStorage), one per link. Deleted when the link answers that it
// no longer works (turned off, ended, not found), after the link's end date, and 30 days
// after it was saved. Tested by scripts/emergency-copy-test.mts.

export type CopyVet = { name: string; role: string; address: string | null; phone: string | null };
export type CopyContact = { name: string; relationship: string | null; phone: string };
export type CopyPet = { id: string; name: string; species: string | null; emergencyNotes: string | null };
export type EmergencyCopy = {
  v: 1; savedAt: number; expiresAt: number;
  pets: CopyPet[]; vets: CopyVet[]; contacts: CopyContact[];
};

type LinkVet = { role: string; name: string; phone: string | null; address: string | null };
type ActiveData = {
  endDate: string | null;
  pets: { id: string; name: string; species: string | null; emergencyNotes?: string | null; vets: LinkVet[] | null }[];
  emergencyContacts: { name: string; relationship: string | null; phone: string }[] | null;
};
type Store = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; removeItem: (k: string) => void };

export const COPY_MAX_AGE_MS = 30 * 24 * 3600_000;
export const copyKey = (link: string) => `petbindr-link-emergency:${link}`;

/** Vets across pets, without repeats: emergency vets first, then the regular vet (the card's order) */
export function cardVets(pets: { vets: LinkVet[] | null }[]): CopyVet[] {
  const byRole = (v: LinkVet) => (v.role === "Emergency vet" ? 0 : v.role === "Regular vet" ? 2 : 1);
  const out: CopyVet[] = [];
  for (const vet of pets.flatMap((p) => p.vets || []).sort((a, b) => byRole(a) - byRole(b))) {
    if (!out.some((v) => v.name === vet.name && v.phone === vet.phone)) out.push({ name: vet.name, role: vet.role, address: vet.address ?? null, phone: vet.phone ?? null });
  }
  return out;
}

/** The card's content from an active link's data. `endDate` (the server sends an ISO time; a bare day reads as
 *  that day's start in UTC): kept until two days after it, whatever the time zone. */
export function emergencyCopyOf(data: ActiveData, now: number): EmergencyCopy {
  const end = data.endDate ? Date.parse(data.endDate) + 2 * 24 * 3600_000 : NaN;
  return {
    v: 1, savedAt: now, expiresAt: Math.min(now + COPY_MAX_AGE_MS, Number.isFinite(end) ? end : Infinity),
    pets: data.pets.map((p) => ({ id: p.id, name: p.name, species: p.species ?? null, emergencyNotes: (p.emergencyNotes || "").trim() || null })),
    vets: cardVets(data.pets),
    contacts: (data.emergencyContacts || []).map((c) => ({ name: c.name, relationship: c.relationship ?? null, phone: c.phone })),
  };
}

export function saveCopy(store: Store | null, link: string, copy: EmergencyCopy): void {
  // Full or blocked: no copy, not the older one, which may still list what the owner has since removed (review fl76 iii-4)
  try { store?.setItem(copyKey(link), JSON.stringify(copy)); } catch { dropCopy(store, link); }
}

export function dropCopy(store: Store | null, link: string): void {
  try { store?.removeItem(copyKey(link)); } catch { /* blocked */ }
}

/** The saved copy, or null (none, unreadable or past its time: then it's deleted) */
export function readCopy(store: Store | null, link: string, now: number): EmergencyCopy | null {
  let raw: string | null = null;
  try { raw = store?.getItem(copyKey(link)) ?? null; } catch { return null; }
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as EmergencyCopy;
    const shaped = c && c.v === 1 && typeof c.savedAt === "number" && typeof c.expiresAt === "number" &&
      Array.isArray(c.pets) && Array.isArray(c.vets) && Array.isArray(c.contacts);
    if (shaped && now < c.expiresAt && c.savedAt <= now + 60_000) return c;
  } catch { /* unreadable */ }
  dropCopy(store, link);
  return null;
}

type ListedStore = Store & { readonly length: number; key: (i: number) => string | null };

/** Deletes every link's copy that is past its time or unreadable, not only the link being opened
 *  (review fl76 iii-3: a link never opened again kept its copy for good). Run on every /s visit. */
export function sweepCopies(store: ListedStore | null, now: number): void {
  if (!store) return;
  const prefix = copyKey("");
  const links: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k && k.startsWith(prefix)) links.push(k.slice(prefix.length)); }
  } catch { return; }
  for (const link of links) readCopy(store, link, now);
}
