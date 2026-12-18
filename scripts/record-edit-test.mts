// Checks for changing weights and vet visits on petbindr.com/app (list 75 #10):
// records.ts weightChanges / visitChanges / visitChangesOn / parseWeight and
// health.ts weighings / licenseLine. Run: node scripts/record-edit-test.mts
import { Timestamp } from "firebase/firestore";
import { parseWeight, weightChanges, visitChanges, visitChangesOn, visitDetailsFixed, vaccineChangesOn, type VisitEdit, type WeightEdit } from "../app/app/records.ts";
import { weighings, licenseLine, type HealthRecord } from "../app/app/health.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const keys = (o: Record<string, unknown> | null) => (o ? Object.keys(o).sort().join(",") : "null");

// parseWeight: the limits of a new weight
check("12.4 lbs", parseWeight("12.4", "lbs") === 12.4);
check("comma decimal 4,5 kg", parseWeight("4,5", "kg") === 4.5);
check("rounded to 0.1", parseWeight("12.46", "lbs") === 12.5);
check("0 refused", parseWeight("0", "lbs") === null);
check("negative refused", parseWeight("-3", "kg") === null);
check("under 0.05 refused, not saved as 0 (list 75 review)", parseWeight("0.04", "kg") === null && parseWeight("0.05", "kg") === 0.1);
check("just under the cap that rounds onto it refused", parseWeight("4999.96", "lbs") === null && parseWeight("4999.94", "lbs") === 4999.9);
check("a 1,200 lbs horse ok", parseWeight("1200", "lbs") === 1200);
check("2,400 lbs draft horse ok", parseWeight("2400", "lbs") === 2400);
check("5000 lbs refused", parseWeight("5000", "lbs") === null);
check("999 kg ok", parseWeight("999", "kg") === 999);
check("85 g ok", parseWeight("85", "g") === 85);
check("5000 g ok (over 1,000 in grams)", parseWeight("5000", "g") === 5000);
check("1,000,000 g (a horse in grams) ok", parseWeight("1000000", "g") === 1000000);
check("5,000,000 g refused", parseWeight("5000000", "g") === null);
check("empty refused", parseWeight("  ", "lbs") === null);
check("text refused", parseWeight("abc", "lbs") === null);

// weightChanges
const w0: WeightEdit = { weight: "12.4", unit: "lbs", day: "2026-12-01", notes: "vet scale" };
check("nothing changed: no fields", keys(weightChanges(w0, { ...w0 })) === "");
check("value changed: the whole weightData", JSON.stringify(weightChanges(w0, { ...w0, weight: "12.9" })) === JSON.stringify({ weightData: { weight: 12.9, unit: "lbs" } }));
check("unit changed: kept value, new unit", JSON.stringify(weightChanges(w0, { ...w0, unit: "kg" })?.weightData) === JSON.stringify({ weight: 12.4, unit: "kg" }));
check("to grams", JSON.stringify(weightChanges(w0, { ...w0, weight: "5600", unit: "g" })?.weightData) === JSON.stringify({ weight: 5600, unit: "g" }));
check("date changed: date only", keys(weightChanges(w0, { ...w0, day: "2026-11-30" })) === "date");
check("date at noon", (weightChanges(w0, { ...w0, day: "2026-11-30" })!.date as Timestamp).toDate().getHours() === 12);
check("note changed, trimmed", weightChanges(w0, { ...w0, notes: " home scale " })?.notes === "home scale");
check("note spaces only: no change", keys(weightChanges(w0, { ...w0, notes: "vet scale  " })) === "");
check("bad weight: null", weightChanges(w0, { ...w0, weight: "0" }) === null);
check("bad date: null", weightChanges(w0, { ...w0, day: "" }) === null);
check("note capped at 5,000", (weightChanges(w0, { ...w0, notes: "x".repeat(6000) })!.notes as string).length === 5000);

// visitChanges
const v0: VisitEdit = { day: "2026-12-01", clinic: "Oak Vet", reason: "Ear infection", vet: "Dr. Lee", diagnosis: "", treatment: "Drops", followUp: "", notes: "" };
check("visit unchanged: no fields", keys(visitChanges(v0, { ...v0 }, "Ear infection")) === "");
check("reason changed: reason + title (title was the reason)", keys(visitChanges(v0, { ...v0, reason: "Ear check" }, "Ear infection")) === "title,vetVisitData.reason");
check("reason changed, own title kept", keys(visitChanges(v0, { ...v0, reason: "Ear check" }, "Spring visit")) === "vetVisitData.reason");
check("reason changed, empty title follows", visitChanges(v0, { ...v0, reason: "Ear check" }, "")?.title === "Ear check");
check("vet cleared: null", visitChanges(v0, { ...v0, vet: "" }, "Ear infection")?.["vetVisitData.veterinarianName"] === null);
check("diagnosis added", visitChanges(v0, { ...v0, diagnosis: "Yeast" }, "")?.["vetVisitData.diagnosis"] === "Yeast");
check("clinic capped at 200", (visitChanges(v0, { ...v0, clinic: "c".repeat(300) }, "")!["vetVisitData.clinicName"] as string).length === 200);
check("reason capped at 5,000, title at 200", (() => { const c = visitChanges(v0, { ...v0, reason: "r".repeat(6000) }, "Ear infection")!; return (c["vetVisitData.reason"] as string).length === 5000 && (c.title as string).length === 200; })());
// duck-typed: under tsx the test and records.ts load two copies of firebase/firestore, so instanceof Timestamp is false
check("follow-up set: a timestamp", typeof (visitChanges(v0, { ...v0, followUp: "2026-12-15" }, "")?.["vetVisitData.followUpDate"] as { toMillis?: unknown } | undefined)?.toMillis === "function");
check("follow-up cleared: null", visitChanges({ ...v0, followUp: "2026-12-15" }, v0, "")?.["vetVisitData.followUpDate"] === null);
check("empty clinic: null", visitChanges(v0, { ...v0, clinic: " " }, "") === null);
check("empty reason: null", visitChanges(v0, { ...v0, reason: "" }, "") === null);
check("visit date changed", keys(visitChanges(v0, { ...v0, day: "2026-11-20" }, "")) === "date");
check("spaces-only edit of the reason: no change", keys(visitChanges(v0, { ...v0, reason: "Ear infection " }, "Ear infection")) === "");

// visitChangesOn: an older stored map the rules would refuse is saved whole, put right
const okStored = { clinicName: "Oak Vet", reason: "Ear", cost: 120 };
check("stored map fine: field paths as they are", keys(visitChangesOn(okStored, { "vetVisitData.reason": "Ears" })) === "vetVisitData.reason");
const overCap = { clinicName: "c".repeat(250), reason: "Ear", cost: 120, extra: "x" };
const fixed = visitChangesOn(overCap, { "vetVisitData.reason": "Ears", notes: "n" });
const m = fixed.vetVisitData as Record<string, unknown>;
check("over-cap stored map: saved whole", keys(fixed) === "notes,vetVisitData");
check("  with the edit", m.reason === "Ears");
check("  clinic cut to 200", (m.clinicName as string).length === 200);
check("  cost kept", m.cost === 120);
check("  unknown field dropped", !("extra" in m));
check("no detail change: an over-cap map is left alone", keys(visitChangesOn(overCap, { notes: "n" })) === "notes");
check("visitDetailsFixed: fine map is null", visitDetailsFixed(okStored) === null);
check("vaccineChangesOn still works", keys(vaccineChangesOn({ vaccineName: "v".repeat(250) }, { "vaccinationData.administeredBy": "Dr" })) === "vaccinationData");

// weighings: the app's Weight list
const rec = (id: string, d: string, weight: number, unit: string, notes = ""): HealthRecord =>
  ({ id, type: "Weight", date: new Date(d), weightData: { weight, unit }, notes });
const list = weighings([rec("a", "2026-10-01T12:00", 10, "lbs"), rec("b", "2026-11-01T12:00", 10.4, "lbs", "after diet"), rec("c", "2026-12-01T12:00", 5, "kg")]);
check("newest first", list.map((w) => w.id).join("") === "cba");
check("in the latest one's unit (kg)", list.every((w) => w.unit === "kg") && Math.abs(list[2].value - 10 / 2.20462) < 1e-9);
check("delta from the one before, signed", list[0].delta === "+0.3" && list[1].delta === "+0.2");
check("first has no delta", list[2].delta === null);
check("notes carried", list[1].notes === "after diet");
const g = weighings([rec("x", "2026-11-01T12:00", 85, "g"), rec("y", "2026-12-01T12:00", 85.02, "g")]);
check("grams: under 0.05 change shows none", g[0].delta === null);
const g2 = weighings([rec("x", "2026-11-01T12:00", 1200, "g"), rec("y", "2026-12-01T12:00", 1150, "g")]);
check("grams: a loss shows −50", g2[0].delta === "−50");
check("no weights: empty", weighings([{ id: "v", type: "Vet Visit" }]).length === 0);

// licenseLine
const now = new Date("2026-12-12T12:00");
check("expired", licenseLine({ licenseType: "City License", licenseNumber: "A12", expirationDate: new Date("2026-12-01") }, now).state === "expired");
check("renew soon within 30 days", licenseLine({ licenseType: "Rabies Tag", expirationDate: new Date("2027-01-05") }, now).state === "soon");
check("renewalReminderDays 7: not yet", licenseLine({ expirationDate: new Date("2027-01-05"), renewalReminderDays: 7 }, now).state === null);
check("title with number", licenseLine({ licenseType: "County License", licenseNumber: " 778 " }, now).title === "County License #778");
check("no type: License", licenseLine({ licenseNumber: "9" }, now).title === "License #9");
check("detail names the authority", licenseLine({ issuingAuthority: "Lexington", expirationDate: new Date("2027-06-01") }, now).detail.startsWith("Lexington · Expires"));

console.log(`\n${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
