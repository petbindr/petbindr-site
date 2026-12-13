// Checks for app/app/emergencyEdit.ts (vets and emergency contacts edited on
// /app's Emergency card, list 76 #7): the app's shapes (VetClinic.cleaned(),
// AddEmergencyContactSheet, HouseholdStore.saveContacts), only changed vet slots
// written, a slot changed elsewhere refused, the server's limits. When the app's
// sources and functions are found, their lists and limits are compared too.
// Run: node scripts/emergency-edit-test.mts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  VET_SLOTS, VET_FIELDS, storedVet, vetForm, cleanVet, vetChanges, vetConflictText,
  CONTACT_LIMITS, CONTACTS_MAX, relationships, contactForm, plausibleEmail, contactProblem, cleanContact, storedContact,
  stampMillis, contactsPayload, contactsSaveError, CONTACTS_NEED_CONNECTION, type VetForm, type VetSlot,
} from "../app/app/emergencyEdit.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const DEL = { del: true };
const del = () => DEL;
const fixedId = () => "NEW-ID";

// MARK: - Vets

const clinic = { id: "V1", name: "Oak Vet", address: "1 Main St", city: "Lexington", state: "KY", zipCode: "40502",
  phoneNumber: "(859) 555-1234", notes: "", website: "https://oak.vet" };
const pet = { primaryVetClinic: clinic, emergencyVetClinic: null, secondaryEmergencyVetClinic: undefined };
const forms = (p: Parameters<typeof storedVet>[0]) =>
  Object.fromEntries(VET_SLOTS.map((s) => [s.key, vetForm(storedVet(p, s.key), fixedId)])) as Record<VetSlot, VetForm>;

check("three slots, the app's keys", VET_SLOTS.map((s) => s.key).join() === "primaryVetClinic,emergencyVetClinic,secondaryEmergencyVetClinic");
check("form keeps the stored id", forms(pet).primaryVetClinic.id === "V1");
check("an empty slot gets a new id", forms(pet).emergencyVetClinic.id === "NEW-ID" && forms(pet).emergencyVetClinic.name === "");
check("old defaultVetClinic read as the main vet", storedVet({ defaultVetClinic: clinic }, "primaryVetClinic")?.name === "Oak Vet");
check("primaryVetClinic wins over defaultVetClinic", storedVet({ primaryVetClinic: clinic, defaultVetClinic: { name: "Old" } }, "primaryVetClinic")?.name === "Oak Vet");

const f0 = { ...vetForm(null, fixedId), name: "  Elm Clinic ", phoneNumber: " 555-1234 ", veterinarianName: "  ", email: "", hours: " 9-5 " };
const c0 = cleanVet(f0)!;
check("cleaned: trimmed name and phone", c0.name === "Elm Clinic" && c0.phoneNumber === "555-1234");
check("cleaned: empty optionals left out (vet, email, website)", !("veterinarianName" in c0) && !("email" in c0) && !("website" in c0));
check("cleaned: non-optional blanks kept as \"\" (as Swift encodes them)", c0.address === "" && c0.city === "" && c0.notes === "");
check("cleaned: hours trimmed", c0.hours === "9-5");
check("no clinic name: no clinic", cleanVet({ ...f0, name: "   " }) === null);
check("cleaned keys = the app's VetClinic keys", Object.keys(cleanVet({ ...f0, veterinarianName: "Dr A", email: "a@b.co", website: "w", hours: "h" })!).sort().join() ===
  ["id", "name", "veterinarianName", "address", "city", "state", "zipCode", "phoneNumber", "email", "website", "hours", "notes"].sort().join());

let r = vetChanges(pet, forms(pet), pet, del);
check("nothing changed: nothing written", Object.keys(r.changes).length === 0 && r.conflicts.length === 0);

let mine = forms(pet);
mine.emergencyVetClinic = { ...mine.emergencyVetClinic, name: "Night Vet", phoneNumber: "859-555-9999" };
r = vetChanges(pet, mine, pet, del);
check("added emergency vet: only that slot written", Object.keys(r.changes).join() === "emergencyVetClinic" &&
  (r.changes.emergencyVetClinic as { name: string; id: string }).name === "Night Vet" && (r.changes.emergencyVetClinic as { id: string }).id === "NEW-ID");

mine = forms(pet);
mine.primaryVetClinic = { ...mine.primaryVetClinic, phoneNumber: "859-555-0000" };
r = vetChanges(pet, mine, pet, del);
check("changed main vet: written whole, keeps its id and website, clears defaultVetClinic",
  (r.changes.primaryVetClinic as { id: string; website: string; phoneNumber: string }).id === "V1" &&
  (r.changes.primaryVetClinic as { website: string }).website === "https://oak.vet" && r.changes.defaultVetClinic === DEL);

mine = forms(pet);
mine.primaryVetClinic = { ...mine.primaryVetClinic, name: "" };
r = vetChanges(pet, mine, pet, del);
check("cleared clinic name: the slot is deleted", r.changes.primaryVetClinic === DEL && r.changes.defaultVetClinic === DEL);

const elsewhere = { ...pet, emergencyVetClinic: { id: "E9", name: "Set in the app", phoneNumber: "1" } };
mine = forms(pet);
mine.primaryVetClinic = { ...mine.primaryVetClinic, notes: "Ask for Dr B" };
r = vetChanges(pet, mine, elsewhere, del);
check("a slot changed elsewhere and not here: kept (not written)", Object.keys(r.changes).sort().join() === "defaultVetClinic,primaryVetClinic");

mine = forms(pet);
mine.emergencyVetClinic = { ...mine.emergencyVetClinic, name: "Mine" };
r = vetChanges(pet, mine, elsewhere, del);
check("a slot changed both here and elsewhere: conflict, nothing written", r.conflicts.join() === "emergencyVetClinic" && Object.keys(r.changes).length === 0);
check("conflict message names the slot", vetConflictText(r.conflicts).includes("emergency vet clinic changed since this opened"));

const noId = { primaryVetClinic: { name: "No Id Vet", phoneNumber: "555-1234" } };
r = vetChanges(noId, forms(noId), noId, del);
check("an older clinic without an id, unchanged: not written", Object.keys(r.changes).length === 0);
const padded = { primaryVetClinic: { ...clinic, name: "Oak Vet  " } };
r = vetChanges(padded, forms(padded), padded, del);
check("stored blanks around a name, unchanged: not written", Object.keys(r.changes).length === 0);

// MARK: - Contacts

check("relationships as the app", relationships().join() === "Friend,Family,Neighbor,Other");
check("a saved relationship stays selectable, first", relationships("Co-Owner").join() === "Co-Owner,Friend,Family,Neighbor,Other");
check("limits as the server's cleanContacts", JSON.stringify(CONTACT_LIMITS) === JSON.stringify({ name: 200, phoneNumber: 50, email: 320, address: 500, notes: 2000 }) && CONTACTS_MAX === 20);

for (const [e, want] of [["", true], ["a@b.co", true], [" a@b.co ", true], ["a@b", false], ["@b.co", false], ["a b@c.co", false], ["a@b..co", false], ["a@@b.co", false], ["N/A", false]] as const) {
  check(`email ${JSON.stringify(e)} plausible: ${want}`, plausibleEmail(e) === want);
}

const blank = contactForm(null, fixedId);
check("new contact: Friend, new id", blank.relationship === "Friend" && blank.id === "NEW-ID");
check("needs a name", contactProblem({ ...blank, phoneNumber: "1" }) === "Add a name.");
check("needs a phone", contactProblem({ ...blank, name: "Sam" }) === "Add a phone number.");
check("bad email stops it", contactProblem({ ...blank, name: "Sam", phoneNumber: "1", email: "N/A" })!.includes("doesn't look like an email"));
check("an email saved before the check doesn't lock the contact", contactProblem({ ...blank, name: "Sam", phoneNumber: "2", email: "N/A" }, { email: "N/A" }) === null);
check("an undialable phone is still saved (only no call button)", contactProblem({ ...blank, name: "Sam", phoneNumber: "ask Mom" }) === null);

const cc = cleanContact({ id: "C1", name: " Sam ", relationship: "Neighbor", phoneNumber: " 555-1234 ", email: " ", address: " 2 Elm ", notes: " keys " });
check("contact: trimmed name/phone/address, notes as typed", cc.name === "Sam" && cc.phoneNumber === "555-1234" && cc.address === "2 Elm" && cc.notes === " keys ");
check("contact: empty email left out", !("email" in cc));
check("stored contact keeps its fields", JSON.stringify(storedContact({ id: "C2", name: "Al", relationship: "Family", phoneNumber: "1", notes: "", email: "a@b.co" }, fixedId)) ===
  JSON.stringify({ id: "C2", name: "Al", relationship: "Family", phoneNumber: "1", notes: "", email: "a@b.co" }));
check("stored contact without relationship: Friend (as the app's sheet)", storedContact({ name: "X" }, fixedId).relationship === "Friend");

check("stamp: Timestamp-like", stampMillis({ toMillis: () => 1234 }) === 1234);
check("stamp: milliseconds and Date", stampMillis(99) === 99 && stampMillis(new Date(5)) === 5);
check("stamp: none", stampMillis(undefined) === null && stampMillis("x") === null);

const own = contactsPayload([cc], 1700000000000.4, "me", "me");
check("owner payload: whole list, codes kept, basedOn, no contactsOf",
  own.keepHomeFields === true && (own.emergencyContacts as unknown[]).length === 1 && own.basedOn === 1700000000000 && !("contactsOf" in own));
check("owner payload with no list saved yet: basedOn null", contactsPayload([], null, "me", "me").basedOn === null);
const co = contactsPayload([cc], 5, "me", "mainOwner");
check("co-owner payload: the main owner's list (contactsOf)", co.contactsOf === "mainOwner" && co.keepHomeFields === true);

check("server refusal shown in its words", contactsSaveError({ code: "functions/failed-precondition", message: "These contacts were changed since this screen opened." }) ===
  "Not saved: These contacts were changed since this screen opened.");
check("too many: the server's words", contactsSaveError({ code: "functions/invalid-argument", message: "You can keep up to 20 emergency contacts." }).includes("up to 20"));
check("offline / unavailable: needs a connection", contactsSaveError({ code: "functions/unavailable", message: "x" }) === CONTACTS_NEED_CONNECTION &&
  contactsSaveError(new Error("Failed to fetch")) === CONTACTS_NEED_CONNECTION);

// MARK: - Against the app and the server, when found

const here = dirname(fileURLToPath(import.meta.url));
const appDir = [process.env.PETBINDR_APP, process.cwd(), join(here, "../../PetBindr")].find((p) => p && existsSync(join(p, "Features/Pets/ManageEmergencyContactsView.swift")));
if (!appDir) {
  console.log("skip  the app's sources weren't found (set PETBINDR_APP to the app folder)");
} else {
  const sheet = readFileSync(join(appDir, "Features/Pets/ManageEmergencyContactsView.swift"), "utf8");
  const lim = sheet.match(/nameLimit = (\d+), phoneLimit = (\d+), emailLimit = (\d+), addressLimit = (\d+), notesLimit = (\d+)/);
  check("app sheet limits match", !!lim && lim.slice(1).map(Number).join() === Object.values(CONTACT_LIMITS).join());
  check("app relationships match", sheet.includes(`var list = [${relationships().map((x) => `"${x}"`).join(", ")}]`));
  const vet = readFileSync(join(appDir, "Models/VetClinic.swift"), "utf8");
  const vetKeys = [...vet.matchAll(/^\s+(?:let|var) (\w+): String\??$/gm)].map((m) => m[1]).sort();
  check(`VetClinic.swift fields = the form's + id (${vetKeys.join()})`, vetKeys.join() === ["id", ...VET_FIELDS.map((f) => f.key)].sort().join());
  const optional = [...vet.matchAll(/^\s+var (\w+): String\?$/gm)].map((m) => m[1]).sort();
  check("optional VetClinic fields = the ones left out when empty", optional.join() === VET_FIELDS.filter((f) => f.optional).map((f) => f.key).sort().join());
  const hh = join(appDir, "functions/src/household.js");
  if (existsSync(hh)) {
    const js = readFileSync(hh, "utf8");
    check("server HOME_CONTACTS_MAX matches", js.includes(`HOME_CONTACTS_MAX = ${CONTACTS_MAX};`));
  }
}

// Review fl76 ii-1: the card reads the household live, so the stamp it passes moves when someone
// else saves meanwhile; the editor must send the stamp of the list it opened with
{
  const editors = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/app/EmergencyEditors.tsx"), "utf8");
  check("contacts: saved with the stamp from when the editor opened", editors.includes("const [openedStamp] = useState(basedOn);")
    && editors.includes("contactsPayload(list, openedStamp, uid, mainOwner)") && !editors.includes("contactsPayload(list, basedOn,"));
}

console.log(`${ok} ok, ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
