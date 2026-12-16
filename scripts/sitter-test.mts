// Checks for app/app/sitter.ts (sitter mode on petbindr.com/app). Run: node scripts/sitter-test.mts
import { type Sit, toSit, isLive, isUpcoming, isPending, clientsFrom, sitsByPet, may, datesText, doneToday, reportDoc, reportPhotoPath, fitInside, telHref, canDial, homeInfoAsks, askOneView, keepListening, withoutView, livingSits, mergeContactGroups } from "../app/app/sitter.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const ts = (date: Date) => ({ toDate: () => date });
const now = new Date(2026, 10, 20, 9, 0);
const share = (o: object) => ({ id: "x", petId: "rex", ownerId: "dana", status: "active", ...o });

// Which shares count
check("link shares aren't sits", toSit(share({ shareType: "link" })) === null);
check("no pet: ignored", toSit({ id: "y", ownerId: "dana" }) === null);
const live = toSit(share({ startDate: ts(new Date(2026, 10, 19)), endDate: ts(new Date(2026, 10, 23)), ownerName: "Dana", petName: "Rex" }))!;
check("live: active and within dates", isLive(live, now) && !isUpcoming(live, now));
check("no dates: live while active", isLive(toSit(share({}))!, now));
const later = toSit(share({ petId: "mia", ownerId: "sam", startDate: ts(new Date(2026, 10, 24)), endDate: ts(new Date(2026, 10, 26)) }))!;
check("starts in 4 days: upcoming, not live", !isLive(later, now) && isUpcoming(later, now));
const far = toSit(share({ startDate: ts(new Date(2026, 11, 20)) }))!;
check("starts in a month: neither", !isLive(far, now) && !isUpcoming(far, now));
const ended = toSit(share({ startDate: ts(new Date(2026, 10, 10)), endDate: ts(new Date(2026, 10, 19)) }))!;
check("ended: neither", !isLive(ended, now) && !isUpcoming(ended, now));
check("revoked: not live", !isLive(toSit(share({ status: "revoked" }))!, now));
check("pending: an invite", isPending(toSit(share({ status: "pending" }))!, now) && !isLive(toSit(share({ status: "pending" }))!, now));
check("pending past its end: no invite", !isPending(toSit(share({ status: "pending", endDate: ts(new Date(2026, 10, 1)) }))!, now));

// Switches: the app's defaults when missing
check("feeding on by default", may(live, "canViewFoodInstructions"));
check("home access off by default", !may(live, "canViewHouseholdAccess"));
const noMeds = toSit(share({ permissions: { canViewMedications: false, canViewHouseholdAccess: true } }))!;
check("medications switched off", !may(noMeds, "canViewMedications"));
check("home access switched on", may(noMeds, "canViewHouseholdAccess"));
check("junk value: default used", may(toSit(share({ permissions: { canViewFoodInstructions: "yes" } }))!, "canViewFoodInstructions"));

// Clients
const second = toSit(share({ id: "z", petId: "bo", ownerName: "", ownerNotes: "Trash goes out Wed", ownerPhone: "555-0100", startDate: ts(new Date(2026, 10, 18)), endDate: ts(new Date(2026, 10, 25)) }))!;
const clients = clientsFrom([later, live, second, far, ended], now);
check("two clients (far and ended left out)", clients.length === 2);
check("the live client first", clients[0].ownerId === "dana" && clients[1].ownerId === "sam");
check("name from the share that has one", clients[0].name === "Dana");
check("phone from the share that has one", clients[0].phone === "555-0100");
check("dates: earliest start to latest end", clients[0].start!.getDate() === 18 && clients[0].end!.getDate() === 25);
check("this-time notes kept", clients[0].notes.join() === "Trash goes out Wed");
check("both pets live", clients[0].live.length === 2 && clients[0].upcoming.length === 0);
check("no name: Client", clients[1].name === "Client" && clients[1].upcoming.length === 1);
const twice = sitsByPet([toSit(share({ id: "a", startDate: ts(new Date(2026, 10, 22)) }))!, toSit(share({ id: "b", ownerId: "co" }))!], now);
check("a pet shared twice: the live share wins", twice.get("rex")!.shareId === "b");

// Dates
check("end is the moment after the last day", datesText(new Date(2026, 10, 19), new Date(2026, 10, 23)) === "Thu, Nov 19 – Sun, Nov 22");
check("one day", datesText(new Date(2026, 10, 20, 8), new Date(2026, 10, 20, 18)) === "Fri, Nov 20");
check("no dates", datesText(null, null) === "");

// Visit report: only my check-offs, for the chosen pets
const at = (h: number) => new Date(2026, 10, 20, h, 5);
const task = (o: object) => ({ key: "k", kind: "feeding", petId: "rex", petName: "Rex", itemId: "am", title: "Breakfast", detail: "1 cup", time: at(8), done: null, ...o });
const tasks = [
  task({ done: { by: "Jess", at: at(8), amount: "some", logId: "f1", byUserId: "jess" } }),
  task({ key: "k2", itemId: "pm", title: "Dinner", done: { by: "Dana", at: at(7), amount: "all", logId: "f2", byUserId: "dana" } }),
  task({ key: "k3", kind: "medication", title: "Apoquel", detail: "16 mg", time: at(9), done: { by: "Jess", at: at(9), amount: "all", logId: "m1", byUserId: "jess", skipped: false } }),
  task({ key: "k4", petId: "bo", petName: "Bo", done: { by: "Jess", at: at(6), amount: "all", logId: "f3", byUserId: "jess" } }),
  task({ key: "k5", title: "Lunch", done: null }),
] as never;
const items = doneToday(tasks, ["rex"], "jess", { rex: { medicationLogs: [{ id: "m1", notes: "with food" }] } });
check("my two check-offs for Rex only", items.length === 2);
check("feeding detail: how much", items[0].detail === "Ate some");
check("dose detail: dose and note", items[1].detail === "16 mg · with food");
check("oldest first", items[0].time < items[1].time);
const skippedItems = doneToday([task({ kind: "medication", title: "Apoquel", detail: "16 mg", done: { by: "Jess", at: at(9), amount: "all", logId: "m9", byUserId: "jess", skipped: true } })] as never, ["rex"], "jess", {});
check("skipped dose says so", skippedItems[0].detail === "Skipped · 16 mg");

const rd = reportDoc({ uid: "jess", sitterName: "  Jess Park  ", ownerId: "dana", coOwnerIds: ["sam"], pets: [{ id: "rex", name: "Rex" }], note: " Good walk ", items, photoPaths: ["a", "b", "c", "d", "e"] }, "TS");
check("report has exactly the keys the rules allow", Object.keys(rd).sort().join() === "createdAt,items,note,ownerIds,petIds,petNames,photoPaths,sitterId,sitterName");
check("owners: owner then co-owners", rd.ownerIds.join() === "dana,sam");
check("trimmed name and note", rd.sitterName === "Jess Park" && rd.note === "Good walk");
check("at most 4 photos", rd.photoPaths.length === 4);
check("photo path under the first pet", reportPhotoPath("rex", "r1", 0) === "visit-reports/rex/r1/0.jpg");
check("photo fits 1600", fitInside(4032, 3024).width === 1600 && fitInside(4032, 3024).height === 1200);
check("small photo kept", fitInside(800, 600).width === 800);
check("tel link", telHref("(555) 010-0100") === "tel:5550100100");
check("tel keeps a leading +", telHref("+1 555 010 0100") === "tel:+15550100100");
check("tel stops at an extension", telHref("555-1234 x89") === "tel:5551234" && telHref("555-1234 ext. 2") === "tel:5551234");
check("a + after a whole number starts the second (review fl60 #19)",
  telHref("+1 859-555-1234 +1 859-555-9876") === "tel:+18595551234" && telHref("555-1234 +1 859-555-9876") === "tel:5551234");
check("tel takes the first of two numbers", telHref("555-1234 / 555-9876") === "tel:5551234" && telHref("555-1234, 555-9876") === "tel:5551234");
check("tel skips words before the number", telHref("Mom: 555-1234") === "tel:5551234");
check("tel with no digits has none", telHref("none") === "tel:");

// A pending invite carries the pet's zone (petTimeZone): its days are read there
const invite = toSit(share({ status: "pending", petTimeZone: "America/Los_Angeles",
  startDate: ts(new Date("2026-11-20T08:00:00Z")), endDate: ts(new Date("2026-11-23T08:00:00Z")) }))!;
check("toSit keeps petTimeZone", invite.petTimeZone === "America/Los_Angeles");
check("invite days in the pet's zone", datesText(invite.start, invite.end, invite.petTimeZone) === "Fri, Nov 20 – Sun, Nov 22");
check("no petTimeZone: none", toSit(share({}))!.petTimeZone === undefined);

check("tel takes the first of two numbers split by a bar, an ampersand or a new line",
  telHref("555-1234 | 555-9876") === "tel:5551234" && telHref("555-1234 & 555-9876") === "tel:5551234" && telHref("555-1234\n555-9876") === "tel:5551234");
check("tel keeps brackets after the first digit in one number", telHref("1 (859) 555-1234") === "tel:18595551234");
check("tel: a vanity number dials the keypad", telHref("1-800-PET-HELP") === "tel:18007384357" && telHref("1-800-PETS-NOW") === "tel:18007387669" && telHref("800FLOWERS") === "tel:8003569377");
check("tel: a vanity number then an extension", telHref("1-800-FLOWERS x5") === "tel:18003569377");
check("tel: an extension alone dials nothing", telHref("x89") === "tel:" && telHref("ext. 2") === "tel:" && telHref("Ext 22") === "tel:");
check("tel: letters after a space still end the number", telHref("555-1234 or 555-9876") === "tel:5551234" && telHref("555-1234x89") === "tel:5551234");
check("tel: a word after a whole number isn't dialed (review fl59 #3)", telHref("555-1234-Mom") === "tel:5551234" && telHref("555-1234.Call after 5") === "tel:5551234"
  && telHref("859-555-1234-HOME") === "tel:8595551234" && telHref("1-800-FLOWERS.com") === "tel:18003569377" && telHref("+44 20 7946 0958-Desk") === "tel:+442079460958");
check("tel: a vanity number with its digits in brackets dials once", telHref("800-PETCARE(738-2273)") === "tel:8007382273" && telHref("1-800-PET-CARE (738-2273)") === "tel:18007382273");
check("tel: short and three-word vanity numbers", telHref("555-HOME") === "tel:5554663" && telHref("1-800-GO-FEDEX") === "tel:18004633339");
// review fl59 #15 (fl60 item 2): ambiguous text is not dialed; a certain reading still is
check("tel: a vanity number after a bracket or spaces dials", telHref("(800) PET-CARE") === "tel:8007382273" && telHref("800 PET CARE") === "tel:8007382273"
  && telHref("1 (800) PET-HELP") === "tel:18007384357" && telHref("(800) PET-CARE x5") === "tel:8007382273");
check("tel: letters that don't make a full number dial nothing", telHref("(800) PETCARE5") === "tel:" && telHref("(800) PET") === "tel:");
check("tel: an extension or #12 before any number dials nothing", telHref("x555-1234") === "tel:" && telHref("Dr. X 555-1234") === "tel:"
  && telHref("#12") === "tel:" && telHref("x-12") === "tel:");
check("tel: other words before the number are still skipped", telHref("Dr. Smith 555-1234") === "tel:5551234" && telHref("555-1234 #2") === "tel:5551234"
  && telHref("859 555 1234 Home") === "tel:8595551234");
// review fl60 #1-#7: words after a short number are a note unless the prefix is toll-free
check("tel: an emergency number and a note dials the number only", telHref("911 if dying") === "tel:911" && telHref("999 call now") === "tel:999"
  && telHref("911 emergency") === "tel:911" && telHref("call 911 or 555-1234") === "tel:911" && telHref("555-123 Mom") === "tel:555123"
  && telHref("1 call Mom now") === "tel:1" && telHref("(212) PET-CARE") === "tel:212");
check("tel: toll-free prefixes take spaced vanity letters, also after a +", telHref("888 PET CARE") === "tel:8887382273"
  && telHref("1 833 PET HELP") === "tel:18337384357" && telHref("+1 (800) PET-CARE") === "tel:+18007382273");
check("tel: a note's digits after a vanity number aren't dialed", telHref("(800) PET-CARE 24h") === "tel:8007382273"
  && telHref("(800) PET-CARE or 555-1234") === "tel:8007382273" && telHref("1-800-FLOWERS 24h") === "tel:18003569377");
check("tel: a number sign is a label before a whole number", telHref("Cell # 555-1234") === "tel:5551234" && telHref("Vet #555-1234") === "tel:5551234"
  && telHref("Phone #: (555) 123-4567") === "tel:5551234567" && telHref("Apt #4") === "tel:" && telHref("# 2") === "tel:");
check("tel: an x word that is a label is skipped", telHref("X-ray clinic 555-1234") === "tel:5551234" && telHref("Extension 555-1234") === "tel:"
  && telHref("Max x 555-1234") === "tel:");
check("tel: every line break ends the number, as the app", telHref("555-1234\u2028555-9876") === "tel:5551234" && telHref("555-1234\u0085555-9876") === "tel:5551234"
  && telHref("555-1234\u000b555-9876") === "tel:5551234");
// review fl60 #19 (list 61 item 11), the same cases as the app's scripts/phone-dial-test.swift
const dials = (label: string, cases: [string, string][]) => {
  const wrong = cases.filter(([typed, want]) => telHref(typed) !== "tel:" + want);
  check(label + (wrong.length ? ": " + wrong.map(([t]) => `"${t}" gave ${telHref(t)}`).join("; ") : ""), wrong.length === 0);
};
dials("tel: the trunk 0 in brackets after a country code isn't dialed", [["+44 (0)20 7946 0958", "+442079460958"], ["+49 (0) 30 1234567", "+49301234567"],
  ["(0)20 7946 0958", "02079460958"], ["+1 (859) 555-1234", "+18595551234"]]);
dials("tel: a label's one or two digits aren't the number", [["24h vet 555-1234", "5551234"], ["Apt 4, 555-1234", "5551234"], ["Apt 12B, 555-1234", "5551234"],
  ["24/7 line 859-555-1234", "8595551234"], ["4 paws clinic 555-1234", "5551234"], ["K9 clinic 555-1234", "5551234"], ["Apt #4, 555-1234", "5551234"]]);
dials("tel: a label alone dials nothing; three digits and a 1 are left", [["24h vet", ""], ["2nd floor", ""], ["Apt 204, 555-1234", "5551234"], ["1 859 555 1234", "18595551234"]]);
dials("tel: two whole numbers split by spaces, a tab, brackets or a colon", [["555-1234  555-9876", "5551234"], ["859-555-1234 859-555-9876", "8595551234"],
  ["555-1234\t555-9876", "5551234"], ["859-555-1234 (859-555-9876)", "8595551234"], ["555-1234(555-9876)", "5551234"], ["555-1234 [555-9876]", "5551234"],
  ["555-1234: 555-9876", "5551234"], ["(859) 555-1234 (859) 555-9876", "8595551234"]]);
dials("tel: a gap or brackets inside one number don't end it", [["859  555 1234", "8595551234"], ["+44 20 7946  0958", "+442079460958"], ["+44 20 7946 (0958)", "+442079460958"]]);
dials("tel: numbered labels and opening hours", [["Line 2: 555-1234", "5551234"], ["1: 555-1234, 2: 555-9876", "5551234"], ["555-1234 9:00-5:00", "5551234"],
  ["open 9:00-5:00 555-1234", "5551234"], ["Mon-Fri 8:30-17:00, 555-1234", "5551234"], ["open 9:00", ""], ["911: emergency", "911"]]);
dials("tel: a star code dials nothing; a bullet is skipped", [["*67 555-1234", ""], ["*82 859-555-1234", ""], ["* 555-1234", "5551234"], ["555-1234 *22", "5551234"]]);
dials("tel: a toll-free vanity number must come to ten digits", [["800-PETS-4-U", ""], ["1-800-PETS-4-YOU", ""], ["1-800-PET-4-YOU", "18007384968"]]);
// review of list 61 item 11: three rules misread (as the app's phone-dial-test)
dials("tel: an international number isn't cut at a space", [["011 44 20 7946 0958", "011442079460958"], ["011 52 55 1234 5678", "011525512345678"],
  ["0086 138 0013 8000", "008613800138000"], ["0049 151 12345678", "004915112345678"], ["+49 15123 4567890", "+49151234567890"],
  ["Vet: 011 44 20 7946 0958", "011442079460958"], ["+1 859-555-1234 859-555-9876", "+18595551234"]]);
dials("tel: the 7 of 24/7 isn't the number's first digit", [["24/7 859-555-1234", "8595551234"], ["ER 24/7 (859) 555-1234", "8595551234"],
  ["24/7: 859-555-1234", "8595551234"], ["24/7", "24"]]);
dials("tel: a label, then hours, then the number", [["12 9:00 859-555-1234", "8595551234"], ["12 9:00-5:00 859-555-1234", "8595551234"]]);
dials("tel: a star before a whole number is not a star code", [["*859-555-1234", "8595551234"], ["**859-555-1234**", "8595551234"],
  ["Vet *859-555-1234", "8595551234"], ["*555-1234", "5551234"], ["*272 555-1234", ""], ["*67-555-1234", ""], ["*67", ""]]);
// Fresh list 62 item 13 (review fl61 #19-#21), the same cases as the app's phone-dial-test
dials("tel: a list label isn't dialed", [["2) 859-555-1234", "8595551234"], ["2. 859-555-1234", "8595551234"], ["1) 555-1234 2) 555-9876", "5551234"],
  ["1. 555-1234 2. 555-9876", "5551234"], ["10) 859-555-1234", "8595551234"], ["1.\n859-555-1234", "8595551234"]]);
dials("tel: what looks like a list label and isn't", [["(1) 859-555-1234", "18595551234"], ["1.859.555.1234", "18595551234"], ["+1) 859-555-1234", "+18595551234"], ["2) 55", ""]]); // "2) 55": no link since list 64 (was 255)
check("tel: a bracket label before a short number is dropped too (list 63)", telHref("2) 555") === "tel:555");
dials("tel: a numbered label before a short number", [["Line 2: 911", "911"], ["Line 2: 911 or 555-1234", "911"], ["Line 2: 55", "2"]]);
dials("tel: hours after the number aren't dialed", [["859-555-1234 9-5", "8595551234"], ["555-1234 9\u20135", "5551234"], ["859-555-1234 24h", "8595551234"],
  ["859-555-1234 8am-5pm", "8595551234"], ["859-555-1234 24/7", "8595551234"], ["+1 859 555 1234 9-5", "+18595551234"]]);
dials("tel: a number's short last group isn't hours; two-digit hours after a whole number are (list 63)", [["8 495 123 45-67", "84951234567"], ["030 1234 56/57", "030123456"],
  ["555 1234 5-67", "5551234567"], ["859-555-1234 10-6", "8595551234"]]);
dials("tel: the app and the site read the same characters", [["5\u030155-1234", "5551234"], ["555\u200d1234", "5551234"], ["555-123\ufe0f\u20e34", "5551234"],
  ["555-1234\ufeff555-9876", "5551234"], ["555\ufeff1234", "5551234"], ["555-1234\u216389", "5551234"], ["555-1234\u24b689", "5551234"],
  ["859\u00a0555\u00a01234 x2", "8595551234"]]);
dials("tel: long text is read up to 200 characters", [["#".repeat(2000), ""], ["#".repeat(50_000), ""], ["1,".repeat(25_000), ""],
  ["859-555-1234, " + "x".repeat(300), "8595551234"], ["859-555-1234 " + "call after five ".repeat(20), "8595551234"],
  ["x".repeat(250) + " 859-555-1234", ""], ["x".repeat(190) + " 859-555-1234", ""], ["Mom, " + "x".repeat(185) + " 859-555-1234", ""],
  ["x".repeat(188) + "859-555-12345678", ""], ["x".repeat(187) + " 859-555-1234", "8595551234"]]);
check("canDial", canDial("555-1234") && !canDial("none") && !canDial("x89") && !canDial(""));

// Fresh list 63 items 11-13 (review fl62 iii-4 to iii-6)
check("tel: a list label before a short number is dropped", telHref("1) 911") === "tel:911");
check("tel: ... \"2.\"", telHref("2. 911") === "tel:911");
check("tel: ... two digits", telHref("10) 911") === "tel:911");
check("tel: ... in brackets with a \")\" too", telHref("(2) 911") === "tel:911");
check("tel: O5 review iii-1: a country code after a word stays (UK 44)", telHref("UK 44 20 7946 0958") === "tel:442079460958");
check("tel: O5 ... Mexico 52", telHref("Mexico 52 55 1234 5678") === "tel:525512345678");
check("tel: O5 ... France 33", telHref("France 33 1 42 68 53 00") === "tel:33142685300");
check("tel: O5 review iii-2: a leading 0 after a word stays", telHref("UK 0 20 7946 0958") === "tel:02079460958");
check("tel: O5 ... Sydney 02", telHref("Sydney 02 9876 5432") === "tel:0298765432");
check("tel: O5 ... a two-digit label before a short number still goes", telHref("Rm 12 911") === "tel:911");
check("tel: O5 ... and before seven digits", telHref("Apt 12 555-1234") === "tel:5551234");
check("tel: O5 ... a one-digit label before a whole number still goes", telHref("Line 2 859-555-1234") === "tel:8595551234");
check("tel: a word and a short label before a short number", telHref("Line 2 911") === "tel:911");
check("tel: ... before a whole number", telHref("Line 2 859-555-1234") === "tel:8595551234");
check("tel: ... \"Apt 4\"", telHref("Apt 4 555-1234") === "tel:5551234");
check("tel: ... \"Option 3\"", telHref("Option 3 411") === "tel:411");
check("tel: ... then a second number", telHref("Line 2 911 or 859-555-1234") === "tel:911");
check("tel: a 1 after a word before ten digits is still the country code", telHref("Phone 1 859 555 1234") === "tel:18595551234");
check("tel: ... with no word, as before", telHref("1 859 555 1234") === "tel:18595551234");
check("tel: a short group after a whole number ends it: \"7 days\"", telHref("859-555-1234 7 days") === "tel:8595551234");
check("tel: ... \"(24/7)\"", telHref("859-555-1234 (24/7)") === "tel:8595551234");
check("tel: ... \"9 to 5\"", telHref("859-555-1234 9 to 5") === "tel:8595551234");
check("tel: ... \"(9am-5pm)\"", telHref("859-555-1234 (9am-5pm)") === "tel:8595551234");
check("tel: ... \"9-5.\"", telHref("859-555-1234 9-5.") === "tel:8595551234");
check("tel: ... an em dash", telHref("859-555-1234 9—5") === "tel:8595551234");
check("tel: ... a minus sign", telHref("859-555-1234 9−5") === "tel:8595551234");
check("tel: ... a non-breaking hyphen", telHref("859-555-1234 9‑5") === "tel:8595551234");
check("tel: ... a comma after it", telHref("859-555-1234 7, call") === "tel:8595551234");
check("tel: ... at the end", telHref("859-555-1234 12") === "tel:8595551234");
check("tel: ... after +1", telHref("+1 859 555 1234 7 days") === "tel:+18595551234");
check("tel: ... after a 1", telHref("1-859-555-1234 7 days") === "tel:18595551234");
check("tel: a number written in two-digit groups isn't cut", telHref("859 555 12 34") === "tel:8595551234");
check("tel: ... with a 1", telHref("1 859 555 12 34") === "tel:18595551234");
check("tel: ... nor an international one", telHref("+49 30 1234 56 78") === "tel:+493012345678");
check("tel: ... nor one in groups without a +", telHref("8 495 123 45-67") === "tel:84951234567");
check("tel: an extension after a whole number still ends it", telHref("859-555-1234 x123") === "tel:8595551234");
check("tel: ... \"ext. 45\"", telHref("859-555-1234 ext. 45") === "tel:8595551234");
check("tel: after another country's number of 11 digits or more a lone digit is a note (list 67)", telHref("+44 20 7946 0958 7 days") === "tel:+442079460958");
check("tel: a bracketed one-digit label is dropped", telHref("(2) 859-555-1234") === "tel:8595551234");
check("tel: ... after a word", telHref("Vet (2) 859-555-1234") === "tel:8595551234");
check("tel: \"(1)\" is still a country code", telHref("(1) 859-555-1234") === "tel:18595551234");
check("tel: a slash after an area code is a separator", telHref("859/555-1234") === "tel:8595551234");
check("tel: ... after a 1", telHref("1-859/555-1234") === "tel:18595551234");
check("tel: ... then a short group", telHref("859/555-1234 7 days") === "tel:8595551234");
check("tel: a slash between two short groups still ends the number", telHref("555/1234") === "tel:555");
check("tel: ... after 911 it is two numbers", telHref("911/555-1234") === "tel:911");
check("tel: ... nor with spaces around it", telHref("859 / 555-1234") === "tel:859");
check("tel: fullwidth digits link as ASCII (list 68; were no link by design)", telHref("１２３-４５６７") === "tel:1234567");
check("tel: fractions and other scripts' digits don't count: \"½ ߅߅߅\" (N'Ko) (list 68)", telHref("½ ߅߅߅") === "tel:");

// Fresh list 64 items 7-9 (review fl63 iii-3 to iii-7, fl61 #18)
check("tel: a list label before one or two digits gives no link (\"1) 12\" dialed 112)", telHref("1) 12") === "tel:");
check("tel: ... \"1. 12\"", telHref("1. 12") === "tel:");
check("tel: ... with no space", telHref("1)12") === "tel:");
check("tel: ... \"2) 11\" (211)", telHref("2) 11") === "tel:");
check("tel: ... \"9) 11\"", telHref("9) 11") === "tel:");
check("tel: ... \"9. 11\"", telHref("9. 11") === "tel:");
check("tel: ... the short number in two groups", telHref("1) 1 2") === "tel:");
check("tel: ... a bracketed \"(1)\" before one or two digits", telHref("(1) 12") === "tel:");
check("tel: ... \"(9) 11\"", telHref("(9) 11") === "tel:");
check("tel: a word and a label before one or two digits give no link (\"Apt 1 12\" dialed 112)", telHref("Apt 1 12") === "tel:");
check("tel: ... \"Rm 9 11\"", telHref("Rm 9 11") === "tel:");
check("tel: ... \"Box 9 1 1\"", telHref("Box 9 1 1") === "tel:");
check("tel: ... \"Rm 1 1 2\"", telHref("Rm 1 1 2") === "tel:");
check("tel: ... a period after the word", telHref("Apt. 9 11") === "tel:");
check("tel: ... three digits, \"Room 99 9\"", telHref("Room 99 9") === "tel:");
check("tel: a range after a word gives no link (\"Rm 9-11\" dialed 911)", telHref("Rm 9-11") === "tel:");
check("tel: fl64 ii-1 a range with spaces around its dash: Rm 9 - 11", telHref("Rm 9 - 11") === "tel:");
check("tel: fl64 ii-1 a range with spaces around its dash: Rm 9 -11", telHref("Rm 9 -11") === "tel:");
check("tel: fl64 ii-1 a range with spaces around its dash: Rm 9- 11", telHref("Rm 9- 11") === "tel:");
check("tel: fl64 ii-1 a range with spaces around its dash: Rm 9 – 11", telHref("Rm 9 – 11") === "tel:");
check("tel: fl64 ii-1 a range with spaces around its dash: Ward 1 - 12", telHref("Ward 1 - 12") === "tel:");
check("tel: fl64 ii-1 a range with spaces around its dash: Dial 9 - 1 - 1", telHref("Dial 9 - 1 - 1") === "tel:911");
check("tel: fl64 ii-1 a range with spaces around its dash: Unit 4 - 12, 859-555-1234", telHref("Unit 4 - 12, 859-555-1234") === "tel:8595551234");
check("tel: ... \"Ward 1-12\"", telHref("Ward 1-12") === "tel:");
check("tel: a short number typed in groups is still dialed", telHref("9 1 1") === "tel:911");
check("tel: ... with dashes after a word", telHref("Dial 9-1-1") === "tel:911");
check("tel: ... after a list label", telHref("1) 9 1 1") === "tel:911");
check("tel: a list label before 911 still dials 911", telHref("1) 911") === "tel:911");
check("tel: two labels after a word (\"Box 2 1 911\" dialed 1911)", telHref("Box 2 1 911") === "tel:911");
check("tel: ... \"Rm 12 1 911\"", telHref("Rm 12 1 911") === "tel:911");
check("tel: ... then one or two digits: no link", telHref("Box 2 1 12") === "tel:");
check("tel: ... a 1 before ten digits stays the country code", telHref("Line 2 1 859 555 1234") === "tel:18595551234");
check("tel: ... a two-digit group before a long number is left as before", telHref("Line 2 44 20 7946 0958") === "tel:442079460958");
check("tel: a period after the word (\"Apt. 4 911\" dialed 4911)", telHref("Apt. 4 911") === "tel:911");
check("tel: ... before a whole number", telHref("Apt. 4 555-1234") === "tel:5551234");
check("tel: ... two digits", telHref("Rm. 12 911") === "tel:911");
check("tel: two short labels before a whole number (\"Vet 24 7 859-555-1234\")", telHref("Vet 24 7 859-555-1234") === "tel:8595551234");
check("tel: ... before 911", telHref("Vet 24 7 911") === "tel:911");
check("tel: three digits or more after a whole number end it (\"859-555-1234 205\")", telHref("859-555-1234 205") === "tel:8595551234");
check("tel: ... then words", telHref("859-555-1234 205 days") === "tel:8595551234");
check("tel: ... with a country code", telHref("+1 859 555 1234 4567") === "tel:+18595551234");
check("tel: labels joined by \"&\" (\"Kids 2 & 3 555-1234\" dialed 35551234)", telHref("Kids 2 & 3 555-1234") === "tel:5551234");
check("tel: ... by a comma", telHref("Kids 2, 3 555-1234") === "tel:5551234");
check("tel: a word before an area code and a slash: no link (\"Rm 205/555-1234\" dialed 2055551234)", telHref("Rm 205/555-1234") === "tel:");
check("tel: ... after a label word (a plain word dials: \"Vet 859/555-1234\", list 65)", telHref("Rm 859/555-1234") === "tel:");
check("tel: ... with no word the slash still joins", telHref("859/555-1234") === "tel:8595551234");
check("tel: an over-long toll-free vanity number dials its first 7 letters (\"877-GO-KENNEL\" had no link)", telHref("877-GO-KENNEL") === "tel:8774653663");
check("tel: ... with the 1", telHref("1-877-GO-KENNEL") === "tel:18774653663");
check("tel: ... \"1-800-MATTRESS\"", telHref("1-800-MATTRESS") === "tel:18006288737");
check("tel: ... a digit after the letters: no link", telHref("877-GO-KENNEL5") === "tel:");
check("tel: ... after a space, words joined by a dash run past 7 too (no link before list 69)", telHref("(877) GO-KENNEL") === "tel:8774653663");
check("tel: ... words joined by spaces must still make exactly 7: they may be a note", telHref("(877) GO KENNEL") === "tel:");

check("tel: fl65 ii-7 a 1-2 digit group after \"(1)\" is a label too (\"(1) 12, 555-1234\" dialed 112)", telHref("(1) 12, 555-1234") === "tel:5551234");
check("tel: ... with no space", telHref("(1)12, 555-1234") === "tel:5551234");
check("tel: ... in square brackets", telHref("[1] 12, 555-1234") === "tel:5551234");
check("tel: ... \"(1) 9 9, 555-1234\" dialed 199", telHref("(1) 9 9, 555-1234") === "tel:5551234");
check("tel: ... with nothing after: no link", telHref("(1) 12, 911") === "tel:");
check("tel: ... a label in square brackets before 1-2 digits: no link (\"[9] 11\" dialed 911)", telHref("[9] 11") === "tel:");
check("tel: ... \"[1] 12\" dialed 112", telHref("[1] 12") === "tel:");
check("tel: ... a dash after the bracket: no link (\"(1)-12\" dialed 112)", telHref("(1)-12") === "tel:");
check("tel: ... \"(9)-11\"", telHref("(9)-11") === "tel:");
check("tel: ... a list label \"1.)\": no link (\"1.) 12\" dialed 112)", telHref("1.) 12") === "tel:");
check("tel: ... a square-bracketed label before a number is dropped as a round one (\"[2] 859-555-1234\" dialed 28595551234)", telHref("[2] 859-555-1234") === "tel:8595551234");
check("tel: ... \"(1)\" before ten digits is still a country code", telHref("(1) 859-555-1234") === "tel:18595551234");
check("tel: fl65 ii-7 a label before 1-859-555-1234 is dropped (\"Suite 12 1-859-555-1234\" dialed 1218595551234)", telHref("Suite 12 1-859-555-1234") === "tel:18595551234");
check("tel: ... with spaces", telHref("Suite 12 1 859 555 1234") === "tel:18595551234");
check("tel: ... with brackets", telHref("Suite 12 1 (859) 555-1234") === "tel:18595551234");
check("tel: ... a two-digit country code typed without \"+\" is read as before", telHref("Germany 49 151 23456789") === "tel:4915123456789");
check("tel: ... \"UK 44 20 7946 0958\" too", telHref("UK 44 20 7946 0958") === "tel:442079460958");
check("tel: fl65 ii-7 a list number and a label with no number after: no link (\"1) Apt. 4-12\" dialed 1)", telHref("1) Apt. 4-12") === "tel:");
check("tel: ... \"1) Apt 4 12\"", telHref("1) Apt 4 12") === "tel:");
check("tel: ... \"1) call Mom\"", telHref("1) call Mom") === "tel:");
check("tel: ... \"2. Apt 4\"", telHref("2. Apt 4") === "tel:");
check("tel: ... an apartment after them is no phone either, as alone (dialed 412 until list 74)", telHref("1) Apt 412") === "tel:");
check("tel: fl65 ii-7 \"Russia 7 495 ...\" drops the 7: can't be told from \"Apt 7 859 555 1234\"", telHref("Russia 7 495 123 45 67") === "tel:4951234567");
check("tel: fl65 ii-2 a range and a comma before a whole number: the number (\"Unit 4-12, 859-555-1234\" had no link)", telHref("Unit 4-12, 859-555-1234") === "tel:8595551234");
check("tel: ... \"Mon-Fri 8-12, 859-555-1234\"", telHref("Mon-Fri 8-12, 859-555-1234") === "tel:8595551234");
check("tel: ... without the comma (\"Unit 4-12 859-555-1234\" dialed 4128595551234)", telHref("Unit 4-12 859-555-1234") === "tel:8595551234");
check("tel: ... \"Mon-Fri 9-5 859-555-1234\" dialed 958595551234", telHref("Mon-Fri 9-5 859-555-1234") === "tel:8595551234");
check("tel: ... spaces around the dash (\"Unit 4 - 12 859-555-1234\" dialed 128595551234)", telHref("Unit 4 - 12 859-555-1234") === "tel:8595551234");
check("tel: ... words between", telHref("Unit 4-12 Main St 859-555-1234") === "tel:8595551234");
check("tel: ... a short number after the range: no link", telHref("Rm 9-11, 911") === "tel:");
check("tel: ... \"Mon-Fri 8-12, 911\"", telHref("Mon-Fri 8-12, 911") === "tel:");
check("tel: ... the range alone: no link", telHref("Unit 4-12") === "tel:");
check("tel: ... \"Dial 9-1-1\" still dials", telHref("Dial 9-1-1") === "tel:911");
check("tel: ... a label, a dash and a short number: the number", telHref("Line 2 - 911") === "tel:911");
check("tel: ... a label, a dash and a dashed number: the number", telHref("Rm 1 - 1-859-555-1234") === "tel:18595551234");
check("tel: fl65 ii-3 a spaced 1 and ten digits then a group: the whole number (\"1 859 555 1234 205\" dialed 1859555)", telHref("1 859 555 1234 205") === "tel:18595551234");
check("tel: ... \"1 800 555 1234 365 days\" dialed 1800555", telHref("1 800 555 1234 365 days") === "tel:18005551234");
check("tel: ... after a word", telHref("Phone 1 859 555 1234 205") === "tel:18595551234");
check("tel: ... two numbers are still two", telHref("555 1234 555 9876") === "tel:5551234");

check("tel: fl65 ii-7 a list label before groups of one and two digits: no link (\"1) 1 12\" dialed 112)", telHref("1) 1 12") === "tel:");
check("tel: ... \"1) 9 11\"", telHref("1) 9 11") === "tel:");
check("tel: ... \"1) 9-11\"", telHref("1) 9-11") === "tel:");
check("tel: ... \"(9) 1 12\"", telHref("(9) 1 12") === "tel:");
check("tel: ... \"[9] 9-11\"", telHref("[9] 9-11") === "tel:");
check("tel: ... \"1.) 99 9\"", telHref("1.) 99 9") === "tel:");
check("tel: ... one digit at a time still dials", telHref("1) 9 1 1") === "tel:911");
check("tel: ... \"[9] 9-1-1\"", telHref("[9] 9-1-1") === "tel:911");
check("tel: ... \"1) 911\"", telHref("1) 911") === "tel:911");
check("tel: ... a \")\" after a short group further on isn't a list label: no link, as before", telHref("Rm 9 1 1) days") === "tel:");
check("tel: ... \"(9) 99) days\"", telHref("(9) 99) days") === "tel:");
check("tel: fl65 ii-4 a plain word before an area code and a slash dials (\"Vet 859/555-1234\" had no link)", telHref("Vet 859/555-1234") === "tel:8595551234");
check("tel: ... \"Cell 859/555-1234\"", telHref("Cell 859/555-1234") === "tel:8595551234");
check("tel: ... \"Dr. Lee 859/555-1234\"", telHref("Dr. Lee 859/555-1234") === "tel:8595551234");
check("tel: ... \"Mom: 859/555-1234\", as before", telHref("Mom: 859/555-1234") === "tel:8595551234");
check("tel: ... a label word still gives no link: \"Apt. 205/555-1234\"", telHref("Apt. 205/555-1234") === "tel:");
check("tel: ... \"Suite 205/555-1234\"", telHref("Suite 205/555-1234") === "tel:");
check("tel: ... \"Unit 205/555-1234\"", telHref("Unit 205/555-1234") === "tel:");
check("tel: ... \"PO Box 205/555-1234\"", telHref("PO Box 205/555-1234") === "tel:");
check("tel: ... \"Room 205/555-1234\"", telHref("Room 205/555-1234") === "tel:");
check("tel: ... \"rm 205/555-1234\" in small letters", telHref("rm 205/555-1234") === "tel:");
check("tel: fl65 ii-5 a leading 1 doesn't count against the vanity word limit (\"1-888-GO-PETS-NOW\" had no link)", telHref("1-888-GO-PETS-NOW") === "tel:18884673876");
check("tel: ... \"+1-888-GO-PETS-NOW\"", telHref("+1-888-GO-PETS-NOW") === "tel:+18884673876");
check("tel: ... \"888-GO-PETS-NOW\", as before", telHref("888-GO-PETS-NOW") === "tel:8884673876");
check("tel: ... \"1-859-555-PETS\" (dialed 1859555)", telHref("1-859-555-PETS") === "tel:18595557387");
check("tel: ... a word after a whole number is still a note: \"1-555-1234-Mom\"", telHref("1-555-1234-Mom") === "tel:15551234");
check("tel: fl65 ii-6 labels joined by \",\" with no space (\"Kids 2,3 555-1234\" dialed 35551234)", telHref("Kids 2,3 555-1234") === "tel:5551234");
check("tel: ... by \"&\" with no space", telHref("Kids 2&3 555-1234") === "tel:5551234");
check("tel: ... \"Apt 4,5, 555-1234\"", telHref("Apt 4,5, 555-1234") === "tel:5551234");
check("tel: fl65 i-2 a label word and an N11 code before a slash: no link (\"Rm 911/555-1234\" dialed 911) (review fl65 i-2)", telHref("Rm 911/555-1234") === "tel:");
check("tel: ... \"Suite 112/555-1234\" (review fl65 i-2)", telHref("Suite 112/555-1234") === "tel:");
check("tel: ... \"Flat 911/555-1234\" (review fl65 i-2)", telHref("Flat 911/555-1234") === "tel:");
check("tel: ... \"Vet 000/555-1234\" (review fl65 i-2)", telHref("Vet 000/555-1234") === "tel:");
check("tel: ... \"Rm 1 911/555-1234\" (review fl65 i-2)", telHref("Rm 1 911/555-1234") === "tel:");
check("tel: ... with nothing before it, two numbers as before (review fl65 i-2)", telHref("911/555-1234") === "tel:911");
check("tel: ... after a \":\", as before (review fl65 i-2)", telHref("Emergency: 911/555-1234") === "tel:911");
check("tel: fl65 i-3 a decimal is no number: \"Weight 9.11 kg\" dialed 911 (review fl65 i-3)", telHref("Weight 9.11 kg") === "tel:");
check("tel: ... \"Temp 99.9\" (review fl65 i-3)", telHref("Temp 99.9") === "tel:");
check("tel: ... \"1) 0.00\" (review fl65 i-3)", telHref("1) 0.00") === "tel:");
check("tel: ... \"1.) 9.11 kg\" (review fl65 i-3)", telHref("1.) 9.11 kg") === "tel:");
check("tel: ... \"[9] 1.12 kg\" (review fl65 i-3)", telHref("[9] 1.12 kg") === "tel:");
check("tel: ... \"(1) 9.11\" (review fl65 i-3)", telHref("(1) 9.11") === "tel:");
check("tel: ... \"Rm 4 9.11\" (review fl65 i-3)", telHref("Rm 4 9.11") === "tel:");
check("tel: ... \"1) 11.2 lbs\" (review fl65 i-3)", telHref("1) 11.2 lbs") === "tel:");
check("tel: ... the number after it is dialed: \"1.) 9.11, 555-1234\" (review fl65 i-3)", telHref("1.) 9.11, 555-1234") === "tel:5551234");
check("tel: ... \"1) 9.11 kg 555-1234\" (review fl65 i-3)", telHref("1) 9.11 kg 555-1234") === "tel:5551234");
check("tel: ... a decimal after a number isn't more of it: \"555-1234 9.5 kg\" (review fl65 i-3)", telHref("555-1234 9.5 kg") === "tel:5551234");
check("tel: ... dotted numbers still dial: \"+44 20.7946.0958\" (review fl65 i-3)", telHref("+44 20.7946.0958") === "tel:+442079460958");
check("tel: ... \"01.42.68.53.00\" (review fl65 i-3)", telHref("01.42.68.53.00") === "tel:0142685300");
check("tel: ... \"+1.859.555.1234\" (review fl65 i-3)", telHref("+1.859.555.1234") === "tel:+18595551234");
check("tel: fl65 i-1 a word that isn't a phone word before an area code and a slash: no link (\"Flat 205/555-1234\" dialed 2055551234) (review fl65 i-1)", telHref("Flat 205/555-1234") === "tel:");
check("tel: ... \"Studio 205/555-1234\" (review fl65 i-1)", telHref("Studio 205/555-1234") === "tel:");
check("tel: ... \"Cage 205/555-1234\" (review fl65 i-1)", telHref("Cage 205/555-1234") === "tel:");
check("tel: ... \"Order 205/555-1234\" (review fl65 i-1)", telHref("Order 205/555-1234") === "tel:");
check("tel: ... \"Case 205/555-1234\" (review fl65 i-1)", telHref("Case 205/555-1234") === "tel:");
check("tel: ... \"Mile 205/555-1234\" (review fl65 i-1)", telHref("Mile 205/555-1234") === "tel:");
check("tel: ... \"Chip 985/112-0000\" (review fl65 i-1)", telHref("Chip 985/112-0000") === "tel:");
check("tel: ... a phone word dials: \"Home 859/555-1234\" (review fl65 i-1)", telHref("Home 859/555-1234") === "tel:8595551234");
check("tel: ... \"Tel. 859/555-1234\" (review fl65 i-1)", telHref("Tel. 859/555-1234") === "tel:8595551234");
check("tel: ... a name after \"Dr\": \"Dr Lee 859/555-1234\" (review fl65 i-1)", telHref("Dr Lee 859/555-1234") === "tel:8595551234");
check("tel: fl65 i-4 a range after a list label: the number after it (\"1.) 9-11 555-1234\" dialed 9115551234) (review fl65 i-4)", telHref("1.) 9-11 555-1234") === "tel:5551234");
check("tel: ... \"[9] 9-11 555-1234\" (review fl65 i-4)", telHref("[9] 9-11 555-1234") === "tel:5551234");
check("tel: ... \"1) 4-12 555-1234\" (review fl65 i-4)", telHref("1) 4-12 555-1234") === "tel:5551234");
check("tel: ... \"(2) 9-11 555-1234\" (review fl65 i-4)", telHref("(2) 9-11 555-1234") === "tel:5551234");
check("tel: ... \"2. 9-11 555-1234\" (review fl65 i-4)", telHref("2. 9-11 555-1234") === "tel:5551234");
check("tel: ... after joined labels: \"Kids 2,3 4-12 555-1234\" (review fl65 i-4)", telHref("Kids 2,3 4-12 555-1234") === "tel:5551234");
check("tel: ... after a label's digits: \"Rm 2 4-12 555-1234\" (review fl65 i-4)", telHref("Rm 2 4-12 555-1234") === "tel:5551234");
check("tel: ... \"Dial 9-1-1\" still dials (review fl65 i-4)", telHref("1) 9-1-1") === "tel:911");
check("tel: fl65 i-5 \"(1)\" before 3 digits in groups: no link, as \"(2)\" (\"(1) 9 11\" dialed 1911) (review fl65 i-5)", telHref("(1) 9 11") === "tel:");
check("tel: ... \"(1) 99 9\" (review fl65 i-5)", telHref("(1) 99 9") === "tel:");
check("tel: ... \"[1] 1 12\" (review fl65 i-5)", telHref("[1] 1 12") === "tel:");
check("tel: fl66 6 a spaced short group after a whole number ends it (\"859 555 1234 9 11\" dialed 8595551234911) (list 66)", telHref("859 555 1234 9 11") === "tel:8595551234");
check("tel: ... \"859 555 1234 7 8\" (list 66)", telHref("859 555 1234 7 8") === "tel:8595551234");
check("tel: ... \"1 859 555 1234 1 12\" (list 66)", telHref("1 859 555 1234 1 12") === "tel:18595551234");
check("tel: ... \"(859) 555-1234 2 30\" (list 66)", telHref("(859) 555-1234 2 30") === "tel:8595551234");
check("tel: ... two numbers still the first: \"859 555 1234 1 859 555 9876\" (list 66)", telHref("859 555 1234 1 859 555 9876") === "tel:8595551234");
check("tel: ... a lone 1 after a room word is a label: \"Rm 1 4-12 555-1234\" (dialed 14125551234) (list 66)", telHref("Rm 1 4-12 555-1234") === "tel:5551234");
check("tel: ... \"Rm 1 4-12 859-555-1234\" (list 66)", telHref("Rm 1 4-12 859-555-1234") === "tel:8595551234");
check("tel: ... \"Apt 1 859-555-1234\" (list 66)", telHref("Apt 1 859-555-1234") === "tel:8595551234");
check("tel: ... after a phone word the 1 is still the country code: \"Phone 1 859 555 1234\" (list 66)", telHref("Phone 1 859 555 1234") === "tel:18595551234");
check("tel: ... \"9.11/7\" no link (list 66)", telHref("9.11/7") === "tel:");
check("tel: fl66 7 comma-joined short groups after a word are a label: \"Kids 22,33 859-555-1234\" (dialed 338595551234) (list 66)", telHref("Kids 22,33 859-555-1234") === "tel:8595551234");
check("tel: ... \"Kids 2,3 911\" as \"Kids 2 ,3 911\" (dialed 2) (list 66)", telHref("Kids 2,3 911") === "tel:911");
check("tel: a 7-digit vanity number ends at a dash and digits too: \"555-PETS-911\" (dialed 5557387911; review fl66 ii-1)", telHref("555-PETS-911") === "tel:5557387");
check("tel: a short group after a dashed 7-digit number is a note: \"555-1234 9 11\" (dialed 5551234911; review fl66 ii-2)", telHref("555-1234 9 11") === "tel:5551234");
check("tel: ... \"555.1234 9 11\"", telHref("555.1234 9 11") === "tel:5551234");
check("tel: ... \"(555) 1234 9 11\"", telHref("(555) 1234 9 11") === "tel:5551234");
check("tel: ... \"555-1234 1 2\"", telHref("555-1234 1 2") === "tel:5551234");
check("tel: ... \"Kids 2 ,3 911\" (list 66)", telHref("Kids 2 ,3 911") === "tel:911");
check("tel: ... \"Kids 2&3 911\" (list 66)", telHref("Kids 2&3 911") === "tel:911");
check("tel: ... a country code typed without \"+\" stays: \"UK 44 20 7946 0958\" (list 66)", telHref("UK 44 20 7946 0958") === "tel:442079460958");
check("tel: ... a vanity number short of a whole number: no link (\"1-212-555-MOM\" dialed 1212555666) (list 66)", telHref("1-212-555-MOM") === "tel:");
check("tel: ... \"212-555-MOM\" (list 66)", telHref("212-555-MOM") === "tel:");
check("tel: ... \"555-PET\" (list 66)", telHref("555-PET") === "tel:");
check("tel: ... \"1-212-555-MOMS\" dials (list 66)", telHref("1-212-555-MOMS") === "tel:12125556667");
check("tel: ... \"859-555-PETS\" (list 66)", telHref("859-555-PETS") === "tel:8595557387");
check("tel: ... \"555-PETS\" (list 66)", telHref("555-PETS") === "tel:5557387");
check("tel: fl66 8 a name ending in a business word before an area code and a slash dials: \"Pet Office 859/555-1234\" (no link) (list 66)", telHref("Pet Office 859/555-1234") === "tel:8595551234");
check("tel: ... \"Shady Pines Kennel 859/555-1234\" (list 66)", telHref("Shady Pines Kennel 859/555-1234") === "tel:8595551234");
check("tel: ... \"Phone no. 859/555-1234\" (list 66)", telHref("Phone no. 859/555-1234") === "tel:8595551234");
check("tel: ... \"Cell number 859/555-1234\" (list 66)", telHref("Cell number 859/555-1234") === "tel:8595551234");
check("tel: ... \"Dr. 859/555-1234\" (list 66)", telHref("Dr. 859/555-1234") === "tel:8595551234");
check("tel: ... \"Dr. 1-859/555-1234\" (list 66)", telHref("Dr. 1-859/555-1234") === "tel:18595551234");
check("tel: ... the word alone stays no link: \"Office 859/555-1234\" (list 66)", telHref("Office 859/555-1234") === "tel:");
check("tel: ... \"Kennel 205/555-1234\" (list 66)", telHref("Kennel 205/555-1234") === "tel:");
check("tel: ... \"Shady Pines Kennel205/555-1234\" (list 66)", telHref("Shady Pines Kennel205/555-1234") === "tel:");
check("tel: ... a room after a name: \"Hilton Room 205/555-1234\" (list 66)", telHref("Hilton Room 205/555-1234") === "tel:");
check("tel: ... \"Lucky Dog Run 205/555-1234\" (list 66)", telHref("Lucky Dog Run 205/555-1234") === "tel:");
check("tel: ... \"Oak Flat 205/555-1234\" (list 66)", telHref("Oak Flat 205/555-1234") === "tel:");
check("tel: ... \"No. 205/555-1234\" (list 66)", telHref("No. 205/555-1234") === "tel:");
check("tel: ... \"Pet Office 911/555-1234\" (list 66)", telHref("Pet Office 911/555-1234") === "tel:");
check("tel: ... digits after a vanity number of 10 digits end it: \"859-555-PETS-911\" (dialed 8595557387911) (list 66)", telHref("859-555-PETS-911") === "tel:8595557387");
check("tel: ... \"Kids 2,859-555-PETS-911\" (list 66)", telHref("Kids 2,859-555-PETS-911") === "tel:8595557387");
check("tel: ... after joined labels only a short number typed whole: \"Kids 2,0 00 kg\" (no 000, nor the label 2; lists 66, 67)", telHref("Kids 2,0 00 kg") === "tel:");
check("tel: ... \"Rm 9,9 1 1 9-5\" (lists 66, 67: no label 9)", telHref("Rm 9,9 1 1 9-5") === "tel:");
check("tel: ... a short number after them that goes on is no number typed whole: \"Kids 2,3 859/555-1234-911\" (lists 66, 67: nor the label 2)", telHref("Kids 2,3 859/555-1234-911") === "tel:");
check("tel: review fl66 ii-4: after joined labels only a whole number or a short code: \"Kids 2,3 555\" (dialed 555) (list 67)", telHref("Kids 2,3 555") === "tel:");
check("tel: ... \"Kids 2 ,3 555\" (dialed 555) (list 67)", telHref("Kids 2 ,3 555") === "tel:");
check("tel: ... \"Kids 2,3 1 555\" (dialed 555 the other way) (list 67)", telHref("Kids 2,3 1 555") === "tel:");
check("tel: ... nor the label alone: \"Kids 2,3\" (dialed 2) (list 67)", telHref("Kids 2,3") === "tel:");
check("tel: ... \"Kids 2,3 kg\" (list 67)", telHref("Kids 2,3 kg") === "tel:");
check("tel: ... a whole number still: \"Kids 2,3,4 555-1234\" (list 67)", telHref("Kids 2,3,4 555-1234") === "tel:5551234");
check("tel: ... \"Kids 2&11 2 859-555-1234\" (a second label) (list 67)", telHref("Kids 2&11 2 859-555-1234") === "tel:8595551234");
check("tel: ... 911 still: \"Kids 2,3 911\" (list 67)", telHref("Kids 2,3 911") === "tel:911");
check("tel: ... 112, 999, 000 and N11 codes: \"Kids 2,3 112\" (list 67)", telHref("Kids 2,3 112") === "tel:112");
check("tel: ... \"Kids 2,3 411\" (list 67)", telHref("Kids 2,3 411") === "tel:411");
check("tel: review fl66 ii-5: \"Kids 2,3,4 911\" (dialed 2) (list 67)", telHref("Kids 2,3,4 911") === "tel:911");
check("tel: ... \"Kids 2, 3, 4 911\" (dialed 2) (list 67)", telHref("Kids 2, 3, 4 911") === "tel:911");
check("tel: ... \"Kids 2,3 911 9\" (dialed 2) (list 67)", telHref("Kids 2,3 911 9") === "tel:911");
check("tel: ... \"Kids 2,3 911/555-1234\" (dialed 2) (list 67)", telHref("Kids 2,3 911/555-1234") === "tel:911");
check("tel: ... \"Kids 2 ,3 911 205\" (dialed 911205) (list 67)", telHref("Kids 2 ,3 911 205") === "tel:911");
check("tel: ... \"Kids 22,33 911/555-1234\" (dialed 22) (list 67)", telHref("Kids 22,33 911/555-1234") === "tel:911");
check("tel: review fl66 ii-6: a dose: \"2 tabs 3x 555-1234\" (dialed 2) (list 67)", telHref("2 tabs 3x 555-1234") === "tel:5551234");
check("tel: ... \"3x\" alone (dialed 3) (list 67)", telHref("3x") === "tel:");
check("tel: ... an extension still: \"555-1234x89\" (list 67)", telHref("555-1234x89") === "tel:5551234");
check("tel: a price: \"$45 859 555 1234\" (dialed 458595551234) (list 67)", telHref("$45 859 555 1234") === "tel:8595551234");
check("tel: ... \"$45\" alone (dialed 45) (list 67)", telHref("$45") === "tel:");
check("tel: ... \"€12,50 555-1234\" (list 67)", telHref("€12,50 555-1234") === "tel:5551234");
check("tel: ... after the number: \"859-555-1234 $45\" (dialed 859555123445) (list 67)", telHref("859-555-1234 $45") === "tel:8595551234");
check("tel: ... \"859-555-1234 9 $45\" (list 67)", telHref("859-555-1234 9 $45") === "tel:8595551234");
check("tel: hours: \"Open 9 11 555-1234\" (dialed 115551234) (list 67)", telHref("Open 9 11 555-1234") === "tel:5551234");
check("tel: ... \"Box 2 12 859-555-1234\" (dialed 128595551234) (list 67)", telHref("Box 2 12 859-555-1234") === "tel:8595551234");
check("tel: ... \"Flat 9 11 859-555-1234\" (dialed 118595551234) (list 67)", telHref("Flat 9 11 859-555-1234") === "tel:8595551234");
check("tel: ... not before another country's grouping: \"Line 2 44 20 7946 0958\" as before (list 67)", telHref("Line 2 44 20 7946 0958") === "tel:442079460958");
check("tel: ... \"Open 9 11\" still no link (list 67)", telHref("Open 9 11") === "tel:");
check("tel: review fl66 ii-7: a spaced vanity number: \"1 859 555 PETS\" (dialed 1859555) (list 67)", telHref("1 859 555 PETS") === "tel:18595557387");
check("tel: ... \"859 555 PETS\" (dialed 859555) (list 67)", telHref("859 555 PETS") === "tel:8595557387");
check("tel: ... \"1 800 555 PETS\" (list 67)", telHref("1 800 555 PETS") === "tel:18005557387");
check("tel: ... a word of other than 4 letters: no link (\"859 555 Mom\" dialed 859555) (list 67)", telHref("859 555 Mom") === "tel:");
check("tel: ... \"859 555 PETSHOP\" (list 67)", telHref("859 555 PETSHOP") === "tel:");
check("tel: ... digits after it are a note: \"859 555 PETS 24h\" (list 67)", telHref("859 555 PETS 24h") === "tel:8595557387");
check("tel: review fl66 ii-3: after another country's number of 11 digits or more a lone digit is a note: \"+44 20 7946 0958 1 2\" (dialed +44207946095812) (list 67)", telHref("+44 20 7946 0958 1 2") === "tel:+442079460958");
check("tel: ... \"+44 20 7946 0958 9\" (list 67)", telHref("+44 20 7946 0958 9") === "tel:+442079460958");
check("tel: ... \"0044 20 7946 0958 9\" (list 67)", telHref("0044 20 7946 0958 9") === "tel:00442079460958");
check("tel: ... a group of two still joins: \"+33 6 12 34 56 78\" (list 67)", telHref("+33 6 12 34 56 78") === "tel:+33612345678");
check("tel: ... \"+33 1 42 68 53 00\" (list 67)", telHref("+33 1 42 68 53 00") === "tel:+33142685300");
check("tel: fl65 i-8 (list 66): \"Shady Pines Kennel 859/555-1234\" (list 67)", telHref("Shady Pines Kennel 859/555-1234") === "tel:8595551234");
check("tel: ... \"Phone no. 859/555-1234\" (list 67)", telHref("Phone no. 859/555-1234") === "tel:8595551234");
check("tel: the site's rule after a dashed 7-digit number, now in the app too: \"555-1234 205\" (the app dialed 5551234205) (list 67)", telHref("555-1234 205") === "tel:5551234");
check("tel: ... \"Phone 1 555-1234 205\" (the app dialed 15551234205) (list 67)", telHref("Phone 1 555-1234 205") === "tel:5551234");
check("tel: long label chains read in time: \"Kids 2 ,3 ,3 … 911\" (40 labels) (list 67)", telHref("Kids 2 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 ,3 911") === "tel:911");
check("tel: review iii-1 (list 67 O5): \"(1) 1) \" 28 times is read in time (it hung; the memo wasn't shared)", telHref("(1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) ") === "tel:1111111");
check("tel: ... \"1) (1) \" 28 times", telHref("1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) 1) (1) ") === "tel:1111111");
check("tel: review iii-3 (list 67 O5): the 4-letter vanity word after an area code and exchange is in capitals: \"859 555 Home 1234\" (dialed 8595554663)", telHref("859 555 Home 1234") === "tel:");
check("tel: ... \"859 555 Cell\" (dialed 8595552355)", telHref("859 555 Cell") === "tel:");
check("tel: ... \"Suite 205 555 Main St\" (dialed 2055556246)", telHref("Suite 205 555 Main St") === "tel:");
check("tel: ... \"Address: 1 800 555 Main St\" (dialed 18005556246)", telHref("Address: 1 800 555 Main St") === "tel:");
check("tel: ... \"Call 859 555 PETS now\" still dials", telHref("Call 859 555 PETS now") === "tel:8595557387");
check("tel: review iii-2 (list 67 O5): keycap digits read as the site does: \"Open 9 11 5⃣5⃣5⃣-1⃣2⃣3⃣4⃣\" (the app's regexes took a digit with a mark for a digit)", telHref("Open 9 11 5⃣5⃣5⃣-1⃣2⃣3⃣4⃣") === "tel:115551234");
check("tel: iii-4: after joined labels a \";\" before the code dials it (dialed 2) (list 68)", telHref("Kids 2,3; 911") === "tel:911");
check("tel: iii-4: ... a \" - \" (dialed 2) (list 68)", telHref("Kids 2,3 - 911") === "tel:911");
check("tel: iii-4: ... a bracket (dialed 2) (list 68)", telHref("Kids 2,3 (911)") === "tel:911");
check("tel: iii-4: ... a \":\" (dialed 2) (list 68)", telHref("Kids 2,3: 911") === "tel:911");
check("tel: iii-4: ... another \",\" (dialed 2) (list 68)", telHref("Kids 2,3, 911") === "tel:911");
check("tel: iii-4: ... a short number that isn't a code: no link, never the label (dialed 2) (list 68)", telHref("Kids 2,3; 555") === "tel:");
check("tel: iii-4: ... one-digit groups after it: no link (list 68)", telHref("Kids 2,3 - 9 11") === "tel:");
check("tel: iii-4: ... a whole number is dialed as before (list 68)", telHref("Kids 2,3; 555-1234") === "tel:5551234");
check("tel: iii-4: a dose label \"3x\" after a first label: the code (dialed 2) (list 68)", telHref("2 tabs 3x 911") === "tel:911");
check("tel: iii-4: ... with a \":\" (dialed 2) (list 68)", telHref("2 tabs 3x: 911") === "tel:911");
check("tel: iii-4: ... in brackets (dialed 2) (list 68)", telHref("2 tabs 3x (911)") === "tel:911");
check("tel: iii-4: ... a short number that isn't a code: no link (dialed 2) (list 68)", telHref("2 tabs 3x 555") === "tel:");
check("tel: iii-4: ... a whole number as before (list 68)", telHref("2 tabs 3x 555-1234") === "tel:5551234");
check("tel: iii-5: \"$ 45\" with a space is a price (dialed 458595551234) (list 68)", telHref("$ 45 859-555-1234") === "tel:8595551234");
check("tel: iii-5: a sign after the digits is a price (dialed 45) (list 68)", telHref("45$") === "tel:");
check("tel: iii-5: ... \"45€\" (dialed 45) (list 68)", telHref("45€") === "tel:");
check("tel: iii-5: ... \"$ 45\" alone (dialed 45) (list 68)", telHref("$ 45") === "tel:");
check("tel: iii-5: ... \"120 USD,\" (dialed 120) (list 68)", telHref("Vet bill 120 USD, 859-555-1234") === "tel:8595551234");
check("tel: iii-5: ... \"45 EUR\" (dialed 45) (list 68)", telHref("Fee 45 EUR 555-1234") === "tel:5551234");
check("tel: iii-5: ... a sign after a space before the number, as before (list 68)", telHref("45 $ 859-555-1234") === "tel:8595551234");
check("tel: iii-5: ... \"$45\" as before (list 68)", telHref("$45 859-555-1234") === "tel:8595551234");
check("tel: iii-6: a gate code before a number typed whole is a note (dialed 12348595551234) (list 68)", telHref("Gate code 1234 859-555-1234") === "tel:8595551234");
check("tel: iii-6: ... a room (dialed 2058595551234) (list 68)", telHref("Room 205 859-555-1234") === "tel:8595551234");
check("tel: iii-6: ... a date (dialed 20268595551234) (list 68)", telHref("Vet 12/25/2026 859-555-1234") === "tel:8595551234");
check("tel: iii-6: ... a street number (dialed 123) (list 68)", telHref("123 Oak Ave, 859-555-1234") === "tel:8595551234");
check("tel: iii-6: ... \"(12)\" after a name (dialed 125551234) (list 68)", telHref("Sam (12) 555-1234") === "tel:5551234");
check("tel: iii-6: \"Open 9 11\" before \"555 1234\" typed with a space (dialed 115551234) (list 68)", telHref("Open 9 11 555 1234") === "tel:5551234");
check("tel: iii-6: a lot and a street before the number (no link) (list 68)", telHref("Lot 250 350 Farm Rd 859-555-1234") === "tel:8595551234");
check("tel: iii-6: an area code before 7 digits is still one number (list 68)", telHref("Vet 859 555-1234") === "tel:8595551234");
check("tel: iii-6: a street address alone: no link (dialed 911) (list 68)", telHref("911 Main St") === "tel:");
check("tel: iii-6: \"911 or\" is still the code (list 68)", telHref("911 or 555-1234") === "tel:911");
check("tel: iii-6: an international prefix before a number stays (list 68)", telHref("Dial 011 1 859-555-1234") === "tel:01118595551234");
check("tel: iii-6: a number in Arabic-Indic digits links (no link) (list 68)", telHref("٨٥٩-٥٥٥-١٢٣٤") === "tel:8595551234");
check("tel: ... in Persian digits (no link) (list 68)", telHref("۸۵۹-۵۵۵-۱۲۳۴") === "tel:8595551234");
check("tel: ... in full-width digits (no link) (list 68)", telHref("８５９-５５５-１２３４") === "tel:8595551234");
check("tel: ... after a word, in groups (no link) (list 68)", telHref("Vet ٨٥٩ ٥٥٥ ١٢٣٤") === "tel:8595551234");
check("tel: ... in brackets (no link) (list 68)", telHref("(٨٥٩) ٥٥٥-١٢٣٤") === "tel:8595551234");
check("tel: ... another country's number (no link) (list 68)", telHref("+٤٤ ٢٠ ٧٩٤٦ ٠٩٥٨") === "tel:+442079460958");
check("tel: ... a code in Arabic-Indic digits before a number is the code, as in ASCII (dialed 5551234) (list 68)", telHref("٩١١ or 555-1234") === "tel:911");
check("tel: ... an extension in those digits isn't dialed (no link) (list 68)", telHref("٥٥٥-١٢٣٤ x٨٩") === "tel:5551234");
check("tel: ... a label in those digits is a label, as in ASCII (list 68)", telHref("Kids ٢,٣ 911") === "tel:911");
check("tel: iii-8: a lone digit after a group of three is the number's last (dialed +62211234567) (list 68)", telHref("+62 21 1234 567 8") === "tel:+622112345678");
check("tel: ... after a group of four it is still a note (list 68)", telHref("+62 21 123 4567 8") === "tel:+62211234567");
check("tel: ... nor past 15 digits (list 68)", telHref("+44 0958 859-555-1234 911 9") === "tel:+4409588595551234911");
check("tel: L-3: an emergency code after a word that dials is the code, a street's name after it (no link) (list 69)", telHref("Call 911 Animal Court") === "tel:911");
check("tel: ... \"Dial 911 Then Drive\" (no link) (list 69)", telHref("Dial 911 Then Drive") === "tel:911");
check("tel: ... \"Dial: 112 Oak Ave\" (no link) (list 69)", telHref("Dial: 112 Oak Ave") === "tel:112");
check("tel: ... a street after a word that doesn't dial stays a street (list 69)", telHref("Vet 911 Main St") === "tel:");
check("tel: ... whatever follows the street (list 69)", telHref("Call 911 Elm Way, 859-555-1234") === "tel:911");
check("tel: ... \"Phone 911 Pike Rd\" (no link) (list 69)", telHref("Phone 911 Pike Rd") === "tel:911");
check("tel: ... without one, \"911 Court St\" stays a street (list 69)", telHref("911 Court St") === "tel:");
check("tel: ... \"911 Elm Way, 859-555-1234\" never dials 911 (list 69)", telHref("911 Elm Way, 859-555-1234") === "tel:8595551234");
check("tel: ... only a code typed whole: \"Call 205 Animal Court\" (list 69)", telHref("Call 205 Animal Court") === "tel:");
check("tel: ... nor \"Call 9 11 Animal Court\" (list 69)", telHref("Call 9 11 Animal Court") === "tel:");
check("tel: fl63 iii: a list label with a space before its \")\" is a label (\"1 ) 12\" dialed 112) (list 69)", telHref("1 ) 12") === "tel:");
check("tel: ... \"1 . 12\" (dialed 112) (list 69)", telHref("1 . 12") === "tel:");
check("tel: ... \"1] 12\" (dialed 112) (list 69)", telHref("1] 12") === "tel:");
check("tel: ... \"1 ] 12\" (dialed 112) (list 69)", telHref("1 ] 12") === "tel:");
check("tel: ... \"1 . ) 12\" (dialed 112) (list 69)", telHref("1 . ) 12") === "tel:");
check("tel: ... \"1 . ) 9 11\" (dialed 1911) (list 69)", telHref("1 . ) 9 11") === "tel:");
check("tel: ... \"1 ) 12, 555-1234\" (dialed 112) (list 69)", telHref("1 ) 12, 555-1234") === "tel:5551234");
check("tel: ... before a whole number (dialed 18595551234) (list 69)", telHref("1 ) 859-555-1234") === "tel:8595551234");
check("tel: fl64 ii-5: a toll-free number's letters past the seventh after a bracket aren't dialed, as after a dash (no link) (list 69)", telHref("(888) GO-PETS-NOW") === "tel:8884673876");
check("tel: review fl69 #4: a bracketed vanity word past seven letters before another number dials the vanity only, as the dashed form (list 69 O4)", telHref("(800) PET-CARES 555-1234") === "tel:8007382273");
check("tel: ... \"(888) GO-PETS-NOW, 555-1234\" (list 69 O4)", telHref("(888) GO-PETS-NOW, 555-1234") === "tel:8884673876");
check("tel: ... with the 1 (no link) (list 69)", telHref("1 (888) GO-PETS-NOW") === "tel:18884673876");
check("tel: ... \"(800) PET-CAREE\" dials as \"800-PET-CAREE\" (no link) (list 69)", telHref("(800) PET-CAREE") === "tel:8007382273");
check("tel: ... only a word joined by a dash or dot runs past: \"(800) PET CAREE\" no link (list 69)", telHref("(800) PET CAREE") === "tel:");
check("tel: ... not words after a space: \"800 Gate code\" no link (list 69)", telHref("800 Gate code") === "tel:");
// Fresh list 70 O2 (items 9-11; review fl66 ii-4..ii-6, fl67 iii-4..iii-6), as the app's phone-dial-test
check("tel: a fraction before a short code is a label: no link: Kids 2/3 911 (list 70)".replace(/"/g, "\""), telHref("Kids 2/3 911") === "tel:");
check("tel: a fraction before a short number: no link: 2/3 555 (list 70)".replace(/"/g, "\""), telHref("2/3 555") === "tel:");
check("tel: a fraction before a word and a code: no link: 1/2 cup 911 (list 70)".replace(/"/g, "\""), telHref("1/2 cup 911") === "tel:");
check("tel: a fraction before a whole number still gives it: Kids 2/3 555-1234 (list 70)".replace(/"/g, "\""), telHref("Kids 2/3 555-1234") === "tel:5551234");
check("tel: the listed label forms keep their code: Kids 2,3; 911 (list 70)".replace(/"/g, "\""), telHref("Kids 2,3; 911") === "tel:911");
check("tel: a price before a number is no part of it: $45 859 555 1234 (list 70)".replace(/"/g, "\""), telHref("$45 859 555 1234") === "tel:8595551234");
check("tel: a code before a dashed 7-digit number: Code 1234 555-1234 (list 70)".replace(/"/g, "\""), telHref("Code 1234 555-1234") === "tel:5551234");
check("tel: a gate code before a spaced 7-digit number: Gate code 1234 555 1234 (list 70)".replace(/"/g, "\""), telHref("Gate code 1234 555 1234") === "tel:5551234");
check("tel: a code with # before a 7-digit number: Code #1234 555 1234 (list 70)".replace(/"/g, "\""), telHref("Code #1234 555 1234") === "tel:5551234");
check("tel: fl70 #15 a room before a spaced 7-digit number: no link (it may be 205 555-1234)", telHref("Room 205 555 1234") === "tel:");
check("tel: fl70 #15 a code word before a 3-3-4 number: no link, not 1234567 (review fl70 O2-1)", telHref("Gate 555 123 4567") === "tel:");
check("tel: fl70 #15 ... lockbox", telHref("Lockbox 859 555 1234") === "tel:");
check("tel: fl70 #15 ... suite", telHref("Suite 859 555 1234") === "tel:");
check("tel: fl70 #15 a room before a 7-digit number typed with a dash still links it", telHref("Room 205 555-1234") === "tel:5551234");
check("tel: fl70 #15 a 4-digit code before a spaced 7-digit number still links it", telHref("Gate 1234 555 1234") === "tel:5551234");
// (list 71 O1, review fl70 Left #2-#4; as the app's phone-dial-test)
check("tel: fl71 #3 a \":\" after a code word: the code is a label (review fl70 #2, was 12345551234)", telHref("Code: 1234 555 1234") === "tel:5551234");
check("tel: fl71 #3 ... PIN: before a dashed number", telHref("PIN: 1234 555-1234") === "tel:5551234");
check("tel: fl71 #3 ... gate code: before a whole number", telHref("Gate code: 4567 859-555-1234") === "tel:8595551234");
check("tel: fl71 #3 ... \"=\" and no space", telHref("Code=1234 555 1234") === "tel:5551234");
check("tel: fl71 #3 ... \"#:\"", telHref("Room #: 1234 555 1234") === "tel:5551234");
check("tel: fl71 #3 ... with \":\" O2-1 holds: room, 3 digits and a spaced seven give no link", telHref("Room: 205 555 1234") === "tel:");
check("tel: fl71 #3 ... and a 3-3-4 number", telHref("Gate: 555 123 4567") === "tel:");
check("tel: fl71 #4 seven digits typed as one after a code (review fl70 #3, was 12345551234)", telHref("Code 1234 5551234") === "tel:5551234");
check("tel: fl71 #4 ... a 5-digit code (was 123455551234)", telHref("Code 12345 5551234") === "tel:5551234");
check("tel: fl71 #4 ... a 6-digit code", telHref("Code 123456 5551234") === "tel:5551234");
check("tel: fl71 #4 ... a short group after the seven is a note", telHref("Code 1234 5551234 9 11") === "tel:5551234");
check("tel: fl71 #4 ... with a colon", telHref("Code: 1234 5551234") === "tel:5551234");
check("tel: fl71 #4 ... 3 digits then the seven: no link, as O2-1 (was 2055551234)", telHref("Room 205 5551234") === "tel:");
check("tel: fl71 #4 ... ten digits typed as one still dial", telHref("Code 1234 8595551234") === "tel:8595551234");
check("tel: fl71 #4 ... eight digits unchanged", telHref("Code 1234 55512345") === "tel:123455512345");
check("tel: fl71 #4 ... no code word: unchanged", telHref("Call 1234 5551234") === "tel:12345551234");
check("tel: fl71 #5 a + number after a code (review fl70 #4, was 12344420)", telHref("Code 1234 +44 20 7946 0958") === "tel:+442079460958");
check("tel: fl71 #5 ... +1 (was 45671555)", telHref("Gate 4567 +1 555 123 4567") === "tel:+15551234567");
check("tel: fl71 #5 ... after a room", telHref("Room 205 +44 20 7946 0958") === "tel:+442079460958");
check("tel: fl71 #5 ... with a colon", telHref("Code: 1234 +1 859 555 1234") === "tel:+18595551234");
check("tel: fl71 #5 ... a short + number: no link (was 123444)", telHref("Code 1234 +44") === "tel:");
check("tel: fl71 #5 ... +1 911: no link", telHref("Code 1234 +1 911") === "tel:");
// (list 71 O2, review fl70 Left #5, #6, #8 and O1's leftover)
check("tel: fl71 #6 two digits in brackets before seven typed as one (review fl70 #5, was 125551234)", telHref("Sam (12) 5551234") === "tel:5551234");
check("tel: fl71 #6 ... square brackets", telHref("Sam [12] 5551234") === "tel:5551234");
check("tel: fl71 #6 ... a short group after the seven is a note", telHref("Sam (12) 5551234 9 11") === "tel:5551234");
check("tel: fl71 #6 ... the spaced and dashed forms unchanged", telHref("Sam (12) 555 1234") === "tel:5551234");
check("tel: fl71 #6 ... eight digits after the bracket unchanged", telHref("Sam (12) 55512345") === "tel:1255512345");
check("tel: fl71 #7 a number with its trunk 0 after a room (review fl70 #6, was 20510800123456)", telHref("Room 2051 0800 123 456") === "tel:0800123456");
check("tel: fl71 #7 ... joined, was 20507946095812", telHref("Room 205 07946 095812") === "tel:07946095812");
check("tel: fl71 #7 ... was 2050800123", telHref("Room 205 0800 123 456") === "tel:0800123456");
check("tel: fl71 #7 ... seven with a 0 after three digits stays no link (fl70 O2-1)", telHref("Room 205 0123456") === "tel:");
check("tel: fl71 #7 a month and a year before a number (was 20265551234)", telHref("Jun 2026 555 1234") === "tel:5551234");
check("tel: fl71 #7 ... with a day (was 1220265551234)", telHref("Jun 12 2026 555 1234") === "tel:5551234");
check("tel: fl71 #7 ... a whole number", telHref("June 5 2026 859-555-1234") === "tel:8595551234");
check("tel: fl71 #7 ... a short code typed whole", telHref("Jun 2026 911") === "tel:911");
check("tel: fl71 #7 ... a year joined to a short group: no link (was 2026555)", telHref("Jun 2026 555") === "tel:");
check("tel: fl71 #7 ... with a day too (was 12202612)", telHref("Jun 12 2026 12") === "tel:");
check("tel: fl71 #7 ... a month and a day unchanged", telHref("Dec 25 555 1234") === "tel:5551234");
check("tel: fl71 #7 a word after a room's number (was 205)", telHref("Room 205 call 555-1234") === "tel:5551234");
check("tel: fl71 #7 ... spaced", telHref("Room 205 call 555 1234") === "tel:5551234");
check("tel: fl71 #7 ... a short code after a dial word", telHref("Room 205 call 911") === "tel:911");
check("tel: fl71 #7 ... any other short number: no link since list 71 O3 (was the room)", telHref("Room 205 call 1234") === "tel:");
check("tel: fl71 #7 ... words with no number: no link since list 71 O3", telHref("Room 205 floor 2") === "tel:");
check("tel: fl71 #7 ... not through another code's word (was 1234911 in a draft; no link since list 71 O3)", telHref("Gate code 1234 Gate code 1234 911") === "tel:");
check("tel: fl71 #8 a gate's phone, three and four digits (review fl70 #8, no link since list 70)", telHref("Front gate 555 1234") === "tel:5551234");
check("tel: fl71 #8 ... a cabin's", telHref("Cabin 555 1234") === "tel:5551234");
check("tel: fl71 #8 ... with a label mark", telHref("Gate: 555 1234") === "tel:5551234");
check("tel: fl71 #8 ... a short group after it is a note", telHref("Front gate 555 1234 9 11") === "tel:5551234");
check("tel: fl71 #8 ... after a code's word: still no link", telHref("Gate code 555 1234") === "tel:");
check("tel: fl71 #8 ... after a room's word: still no link", telHref("Room 205 1234") === "tel:");
check("tel: fl71 #8 ... Room 205 911 still no link (fl70)", telHref("Room 205 911") === "tel:");
check("tel: fl71 #8 ... Gate 555 123 4567 still no link (fl70 O2-1)", telHref("Gate 555 123 4567") === "tel:");
check("tel: fl71 #8 ... Room 205 555 1234 still no link (fl70 O2-1)", telHref("Room 205 555 1234") === "tel:");
check("tel: fl71 #8 ... Room 205 5551234 still no link (fl70 O2-1)", telHref("Room 205 5551234") === "tel:");
check("tel: fl71 #8 ... Gate 555 12345: no link, as before", telHref("Gate 555 12345") === "tel:");
check("tel: fl71 O1 leftover: a short group after seven typed as one is a note (was 5551234911)", telHref("5551234 9 11") === "tel:5551234");
check("tel: fl71 ... one digit", telHref("5551234 9") === "tel:5551234");
check("tel: list 75: two digits starting 1 before ten typed whole are a label, not a country code", telHref("Door 12 859-555-1234") === "tel:8595551234");
check("tel: list 75 ... in brackets", telHref("Door 12 (859) 555-1234") === "tel:8595551234");
check("tel: list 75 ... typed as one", telHref("Door 12 8595551234") === "tel:8595551234");
check("tel: list 75 ... a 7 too (Russia's code takes ten after it)", telHref("Door 74 859-555-1234") === "tel:8595551234");
check("tel: list 75 ... an extension after it", telHref("Door 12 859-555-1234 ext 2") === "tel:8595551234");
check("tel: list 75 ... a 1 still a country code", telHref("Phone 1 859 555 1234") === "tel:18595551234");
check("tel: list 75 ... a country code typed without + unchanged", telHref("UK 44 20 7946 0958") === "tel:442079460958");
check("tel: list 75: short digits before a gap and a + number are a label", telHref("Door 12 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 75 ... with no word", telHref("12 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79: two digits that are no two-digit country code before ten typed whole are a label", telHref("Door 24 859-555-1234") === "tel:8595551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Apt #4 859-555-1234)", telHref("Apt #4 859-555-1234") === "tel:8595551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Unit #4 859-555-1234)", telHref("Unit #4 859-555-1234") === "tel:8595551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Apt#4 859-555-1234)", telHref("Apt#4 859-555-1234") === "tel:8595551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Apt: 4 859-555-1234)", telHref("Apt: 4 859-555-1234") === "tel:8595551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Room #12 555-1234)", telHref("Room #12 555-1234") === "tel:5551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Room #20 859-555-1234)", telHref("Room #20 859-555-1234") === "tel:8595551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Apt #4 555 1234)", telHref("Apt #4 555 1234") === "tel:5551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Room #205 859-555-1234)", telHref("Room #205 859-555-1234") === "tel:8595551234");
check("phone: bug hunt fl80 P1: a code word's # or : before its digits (Room #: 205)", !canDial("Room #: 205"));
check("tel: list 79 ... in brackets", telHref("Door 24 (859) 555-1234") === "tel:8595551234");
check("tel: list 79 ... spaced", telHref("Door 99 859 555 1234") === "tel:8595551234");
check("tel: list 79 ... typed as one", telHref("Door 35 8595551234") === "tel:8595551234");
check("tel: list 79 ... a two-digit country code still joins", telHref("Door 44 859-555-1234") === "tel:448595551234");
check("tel: list 81 O1, D34 a: three to six digits and a comma before a whole number are a label (Order 4521, 859-555-1234)", telHref("Order 4521, 859-555-1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: three to six digits and a comma before a whole number are a label (Born 2019, 859-555-1234)", telHref("Born 2019, 859-555-1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: three to six digits and a comma before a whole number are a label (Lives at 1234 Elm, 859-555-1234)", telHref("Lives at 1234 Elm, 859-555-1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: three to six digits and a comma before a whole number are a label (205, 555-1234)", telHref("205, 555-1234") === "tel:5551234");
check("tel: list 81 O1, D34 a: three to six digits and a comma before a whole number are a label (Order 4521, 5551234)", telHref("Order 4521, 5551234") === "tel:5551234");
check("tel: list 81 O1, D34 a: three to six digits and a comma before a whole number are a label (Order 4521, +44 20 7946 0958)", telHref("Order 4521, +44 20 7946 0958") === "tel:+442079460958");
check("tel: list 81 O1, D34 a: ... not a short code or a crisis line (911, 555-1234)", telHref("911, 555-1234") === "tel:911");
check("tel: list 81 O1, D34 a: ... not a short code or a crisis line (988, 859-555-1234)", telHref("988, 859-555-1234") === "tel:988");
check("tel: list 81 O1, D34 a: ... not a short code or a crisis line (110, 555-1234)", telHref("110, 555-1234") === "tel:110");
check("tel: list 81 O1, D34 a: ... nor before no number (Order 4521, call me)", telHref("Order 4521, call me") === "tel:4521");
check("tel: list 81 O1, D34 a: ... nor before a number read as eight digits (Order 4521, 555 1234 9)", telHref("Order 4521, 555 1234 9") === "tel:4521");
check("tel: list 81 O1, D34 a: one or two digits that are no country code before ten typed whole are a label (24 859-555-1234)", telHref("24 859-555-1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: one or two digits that are no country code before ten typed whole are a label (Mom: 24 859-555-1234)", telHref("Mom: 24 859-555-1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: one or two digits that are no country code before ten typed whole are a label (#24 859-555-1234)", telHref("#24 859-555-1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: one or two digits that are no country code before ten typed whole are a label (2 859-555-1234)", telHref("2 859-555-1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: one or two digits that are no country code before ten typed whole are a label (12 859 555 1234)", telHref("12 859 555 1234") === "tel:8595551234");
check("tel: list 81 O1, D34 a: ... a country code still joins (44 859-555-1234)", telHref("44 859-555-1234") === "tel:448595551234");
check("tel: list 81 O1, D34 a: ... a country code still joins (7 859 555 1234)", telHref("7 859 555 1234") === "tel:78595551234");
check("tel: list 81 O1, D34 a: ... a country code still joins (1 859 555 1234)", telHref("1 859 555 1234") === "tel:18595551234");
check("tel: list 81 O1, D34 a: ... not before seven (12 555 1234)", telHref("12 555 1234") === "tel:125551234");
check("tel: list 81 O1, D34 a: three digits after a spaced seven are a note (555 1234 205)", telHref("555 1234 205") === "tel:5551234");
check("tel: list 81 O1, D34 a: three digits after a spaced seven are a note (Vet 555 1234 205)", telHref("Vet 555 1234 205") === "tel:5551234");
check("tel: list 81 O1, D34 a: ... not four (a 3-4-4 number) (138 1234 5678)", telHref("138 1234 5678") === "tel:13812345678");
check("tel: list 81 O1, D34 a: ... not three that go on (555 1234 205-6)", telHref("555 1234 205-6") === "tel:55512342056");
check("tel: list 81 O1, bug hunt fl80 P5: a short code before a + group too short for a number (Door 911 +12 3456)", telHref("Door 911 +12 3456") === "tel:911");
check("tel: list 81 O1, bug hunt fl80 P5: a short code before a + group too short for a number (911 +12 3456)", telHref("911 +12 3456") === "tel:911");
check("tel: list 81 O1, bug hunt fl80 P5: ... a long + group after it is still read as before (911 +12 +1 859-555-1234)", telHref("911 +12 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 81 O1, bug hunt fl80 P6: a trunk (0) after 00 or 011 and a country code (0044 (0)20 7946 0958)", telHref("0044 (0)20 7946 0958") === "tel:00442079460958");
check("tel: list 81 O1, bug hunt fl80 P6: a trunk (0) after 00 or 011 and a country code (011 44 (0)20 7946 0958)", telHref("011 44 (0)20 7946 0958") === "tel:011442079460958");
check("tel: list 85 S2: a spaced seven and three digits (555 1234 205)", telHref("555 1234 205 ") === "tel:5551234");
check("tel: list 85 S2: a spaced seven and three digits (555 1234 205 \n555-9876)", telHref("555 1234 205 \n555-9876") === "tel:5551234");
check("tel: list 85 S2: a spaced seven and three digits (555 1234 205 call first)", telHref("555 1234 205 call first") === "tel:5551234");
check("tel: list 85 S2: a spaced seven and three digits (Vet 555 1234 205 (Mon))", telHref("Vet 555 1234 205 (Mon)") === "tel:5551234");
check("tel: list 85 S2: a spaced seven and three digits (555 1234 205.)", telHref("555 1234 205.") === "tel:5551234");
check("tel: list 85 S2: a spaced seven and three digits (555 1234 205 - 6)", telHref("555 1234 205 - 6") === "tel:5551234205");
check("tel: list 85 S2: a spaced seven and three digits (555 1234 205 678)", telHref("555 1234 205 678") === "tel:5551234205");
check("tel: list 85 S2: a spaced seven and three digits (333 1234 567)", telHref("333 1234 567") === "tel:");
check("tel: list 85 S2: a spaced seven and three digits (Vet 333 1234 567)", telHref("Vet 333 1234 567 ") === "tel:");
check("tel: list 85 S2: a spaced seven and three digits (333 1234 5678)", telHref("333 1234 5678") === "tel:33312345678");
check("tel: list 79 ... a two-digit country code still joins (Egypt)", telHref("Door 20 859 555 1234") === "tel:208595551234");
check("tel: list 79 ... not before another country's number", telHref("24 44 20 7946 0958") === "tel:2444207946");
check("tel: list 79: a short code typed whole before a gap and a + number is the first number", telHref("911 +1 859-555-1234") === "tel:911");
check("tel: list 79 ... another country's + number", telHref("112 +44 20 7946 0958") === "tel:112");
check("tel: list 79 ... 999", telHref("999 +44 20 7946 0958") === "tel:999");
check("tel: list 79 ... after a label", telHref("Door 2 911 +1 859-555-1234") === "tel:911");
check("tel: list 79 ... after a dial word", telHref("Call 911 +1 859-555-1234") === "tel:911");
check("tel: list 79 ... as with a comma", telHref("911, +1 859-555-1234") === "tel:911");
check("tel: list 79 ... a room's 911 is a note: the + number", telHref("Room 205 911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 ... a code's 911 is a note: the + number", telHref("Code 911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 O4: a place's word right before the code makes it a note: the + number", telHref("Door 911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 O4 ... a box", telHref("Box 911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 O4 ... after No.", telHref("No. 911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 O4 ... a code and a dash", telHref("Code - 911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 O4 ... an office's #911", telHref("Office #911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 O4 ... a dial word still dials the code", telHref("Dial 911 then +1 859-555-1234") === "tel:911");
check("tel: list 79 O4 ... a field's name and a colon still dials the code", telHref("Vet: 911 +1 859-555-1234") === "tel:911");
check("tel: list 79 O4: only before a + group of 7 digits or more", telHref("911 +12 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 O4 ... a + short code after it", telHref("911 +911 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 79 ... short digits before still a label", telHref("Door 12 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 75 ... three digits", telHref("555 +1 859-555-1234") === "tel:+18595551234");
check("tel: list 75 ... after a month and day", telHref("Dec 12 12345 +44 20 7946 0958") === "tel:+442079460958");
check("tel: list 75 ... a short + number after them unchanged", telHref("Kids 2 +911") === "tel:+911");
check("tel: list 75 ... a + stuck to digits unchanged", telHref("859+555") === "tel:859555");
check("tel: list 75: a sign between groups, either may be the price: no link", telHref("Paid 45 $ 911") === "tel:");
check("tel: list 75 ... euro", telHref("45 € 911") === "tel:");
check("tel: list 75 ... a short group after it", telHref("Paid 45 $ 11 555") === "tel:");
check("tel: list 75 ... a number typed whole after it", telHref("Paid 45 $ 555 1234") === "tel:5551234");
check("tel: list 75 ... a short code before it unchanged", telHref("911 $ 45") === "tel:911");
check("tel: list 75 ... a dashed number after it unchanged", telHref("45 $ 859-555-1234") === "tel:8595551234");
check("tel: list 75: three digits after seven typed as one are a note (was 5551234205)", telHref("5551234 205") === "tel:5551234");
check("tel: list 75 ... after a label", telHref("Sam 12 5551234 205") === "tel:5551234");
check("tel: list 75 ... four digits", telHref("5551234 2051") === "tel:5551234");
check("tel: fl71 ... a trunk 0's seven unchanged", telHref("0207946 1 2") === "tel:020794612");
check("tel: fl70 O2-1 unchanged: room, 3 digits, spaced seven", telHref("Room 205 555 1234") === "tel:");
check("tel: fl70 O2-1 unchanged: gate and a 3-3-4 number", telHref("Gate 555 123 4567") === "tel:");
check("tel: fl71 #9 a room's number alone (review fl70 #7, was 205)", telHref("Room 205") === "tel:");
check("tel: fl71 #9 ... a gate code alone (was 1234)", telHref("Gate 1234") === "tel:");
check("tel: fl71 #9 ... with a label mark and a stop", telHref("Room: 205.") === "tel:");
check("tel: fl71 #9 ... a short code after a code's word is the code (was 911)", telHref("Code 911") === "tel:");
check("tel: fl71 #9 ... one or two digits after a code's word", telHref("Apt 12") === "tel:");
check("tel: fl71 #9 ... another code's number after it", telHref("Room 205 Bldg 300") === "tel:");
check("tel: fl71 #9 ... a short number after words (was 205)", telHref("Room 205 call 1234") === "tel:");
check("tel: fl71 #9 ... words with no number (was 205)", telHref("Room 205 floor 2") === "tel:");
check("tel: fl71 #9 ... not through another code's word (was 1234)", telHref("Gate code 1234 Gate code 1234 911") === "tel:");
check("tel: fl71 #9 ... a comma and a whole number (was 205)", telHref("Room 205, call 555-1234") === "tel:5551234");
check("tel: fl71 #9 ... a comma and a short code", telHref("Room 205, call 911") === "tel:911");
check("tel: fl71 #9 ... a 3-digit apartment before a whole number (was 204, a fl60 left case)", telHref("Apt 204, 555-1234") === "tel:5551234");
check("tel: fl71 #9 a short number after a price (was 11555)", telHref("Paid $9 11 555") === "tel:");
check("tel: fl71 #9 ... no word before", telHref("$9 11 555") === "tel:");
check("tel: fl71 #9 ... a short code after it", telHref("Paid $9 911") === "tel:911");
check("tel: fl71 #9 ... a whole number after it unchanged", telHref("Paid $9 555 1234") === "tel:5551234");
check("tel: fl71 #9 a month's year alone (was 2026)", telHref("Jun 2026") === "tel:");
check("tel: fl71 O4 a + number after a month's year (review fl71 #1, was 20264420)", telHref("Jun 2026 +44 20 7946 0958") === "tel:+442079460958");
check("tel: fl71 O4 ... +1 too (was 20261555)", telHref("Jun 2026 +1 555 123 4567") === "tel:+15551234567");
check("tel: fl71 O4 ... a short + number: no link (was 202644)", telHref("Jun 2026 +44") === "tel:");
check("tel: fl71 #9 ... with a day (was 2026)", telHref("Jun 12 2026") === "tel:");
check("tel: fl71 #9 ... and a stop", telHref("June 2026.") === "tel:");
check("tel: fl71 #9 one or two digits alone still dial (fl60 #19 kept: 15/17/18 are short codes)", telHref("24/7") === "tel:24");
check("tel: fl71 #9 ... a fraction", telHref("2/3") === "tel:2");
check("tel: fl71 #9 ... a digit before the price: as before", telHref("12 Paid $9 4; 859-555-1234") === "tel:8595551234");
check("tel: fl71 #9 ... a whole number after a price's fraction", telHref("Paid $24/7, +44 20 7946 0958") === "tel:+442079460958");
check("tel: fl71 #9 ... a sign after the digits", telHref("45$ 11 555") === "tel:");
check("tel: fl71 #9 ... a sign before a word is no price", telHref("£et 12/25/2026; 555 1234 $45") === "tel:5551234");
check("tel: fl71 #9 a month's day and year before a whole number", telHref("Dec 12 2026, 555-1234") === "tel:5551234");
check("tel: fl71 #9 a room's code then a split 9 11: no link", telHref("Front gate 0205, 9 11") === "tel:");
check("tel: fl71 #9 ... a short code after a floor's word: no link", telHref("Lot 12345 floor 911") === "tel:");
check("tel: fl71 #9 ... a short code after a mark", telHref("Room 205; 911") === "tel:911");
check("tel: fl71 #9 ... a date after a code's word: no link, as before", telHref("Gate code 12/25/2026 - 350 (12) (") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: room, 3 digits, spaced seven", telHref("Room 205 555 1234") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: ... with \":\"", telHref("Room: 205 555 1234") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: gate and a 3-3-4 number", telHref("Gate 555 123 4567") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: ... with \":\"", telHref("Gate: 555 123 4567") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: lockbox, 3 digits, spaced seven", telHref("Lockbox 859 555 1234") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: ... with \":\"", telHref("Lockbox: 859 555 1234") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: room, 3 digits, seven typed as one", telHref("Room 205 5551234") === "tel:");
check("tel: fl71 #10 O2-1 decided, no link: ... with \":\"", telHref("Room: 205 5551234") === "tel:");
check("tel: a lot before a dashed 7-digit number: Lot 250 555-1234 (list 70)".replace(/"/g, "\""), telHref("Lot 250 555-1234") === "tel:5551234");
check("tel: a room before a short code: no link: Room 205 911 (list 70)".replace(/"/g, "\""), telHref("Room 205 911") === "tel:");
check("tel: a code before a short code: no link: Code 1234 911 (list 70)".replace(/"/g, "\""), telHref("Code 1234 911") === "tel:");
check("tel: a phone word before 3 digits still makes one number: Vet 205 555 1234 (list 70)".replace(/"/g, "\""), telHref("Vet 205 555 1234") === "tel:2055551234");
check("tel: an office's number stays whole: Office 859 555 1234 (list 70)".replace(/"/g, "\""), telHref("Office 859 555 1234") === "tel:8595551234");
check("tel: a dashed date before a number: Vet 12-25-2026 859 555 1234 (list 70)".replace(/"/g, "\""), telHref("Vet 12-25-2026 859 555 1234") === "tel:8595551234");
check("tel: a dotted date before a number: 25.12.26 555-1234 (list 70)".replace(/"/g, "\""), telHref("25.12.26 555-1234") === "tel:5551234");
check("tel: a dashed date alone: no link: 12-25-2026 (list 70)".replace(/"/g, "\""), telHref("12-25-2026") === "tel:");
check("tel: a French number is no date: 01-42-68-53-00 (list 70)".replace(/"/g, "\""), telHref("01-42-68-53-00") === "tel:0142685300");
check("tel: a month and day before a number: Dec 25 859 555 1234 (list 70)".replace(/"/g, "\""), telHref("Dec 25 859 555 1234") === "tel:8595551234");
check("tel: two digits after a country's name stay a country code: UK 44 20 7946 0958 (list 70)".replace(/"/g, "\""), telHref("UK 44 20 7946 0958") === "tel:442079460958");
check("tel: a bracketed age before a spaced 7-digit number: Sam (12) 555 1234 (list 70)".replace(/"/g, "\""), telHref("Sam (12) 555 1234") === "tel:5551234");
check("tel: the listed forms still dial the number: Lot 250 350 Farm Rd 859-555-1234 (list 70)".replace(/"/g, "\""), telHref("Lot 250 350 Farm Rd 859-555-1234") === "tel:8595551234");
check("tel: fl66 ii-3 an international number then two lone digits: they're a note: +44 20 7946 0958 1 2 (list 70 O3)", telHref("+44 20 7946 0958 1 2") === "tel:+442079460958");
check("tel: ... a lone digit after a short last group: +62 21 1234 567 8 (list 70 O3)", telHref("+62 21 1234 567 8") === "tel:+622112345678");
check("tel: ... more lone digits: +62 21 1234 567 8 9 (list 70 O3)", telHref("+62 21 1234 567 8 9") === "tel:+622112345678");
check("tel: fl66 ii-7 a spaced vanity number dials whole (was 1859555): 1 859 555 PETS (list 70 O3)", telHref("1 859 555 PETS") === "tel:18595557387");
check("tel: ... with brackets: 1 (859) 555 PETS (list 70 O3)", telHref("1 (859) 555 PETS") === "tel:18595557387");
check("tel: ... with a word after it: 1 859 555 PETS now (list 70 O3)", telHref("1 859 555 PETS now") === "tel:18595557387");
// Fresh list 74 #9: what review fl71 left (#2 to #7), the same cases as the app's scripts/phone-dial-test.swift
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: Apt 3C, Code 1234, Mom 555-1234", telHref("Apt 3C, Code 1234, Mom 555-1234") === "tel:5551234");
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: Room 2B Gate 1234", telHref("Room 2B Gate 1234") === "tel:");
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: 2 dogs. Room 205", telHref("2 dogs. Room 205") === "tel:");
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: 3 dogs, Jun 2026", telHref("3 dogs, Jun 2026") === "tel:");
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: Apt 3C gate code 1234# then 859-555-1234", telHref("Apt 3C gate code 1234# then 859-555-1234") === "tel:8595551234");
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: Bldg 3 Apt 2B Code 4455 Dad (859) 555-1234", telHref("Bldg 3 Apt 2B Code 4455 Dad (859) 555-1234") === "tel:8595551234");
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: 24/7 Apt 12 - Gate 4321", telHref("24/7 Apt 12 - Gate 4321") === "tel:");
check("tel: fl71 #4 a digit earlier in the text: a code is still never dialed: 12 Rm 911 20", telHref("12 Rm 911 20") === "tel:");
check("tel: fl71 #4 ... a number of its own before the code is still the one dialed: 911, gate 1234", telHref("911, gate 1234") === "tel:911");
check("tel: fl71 #4 ... a number of its own before the code is still the one dialed: Mom 555-1234, gate 1234", telHref("Mom 555-1234, gate 1234") === "tel:5551234");
check("tel: fl71 #4 ... a number of its own before the code is still the one dialed: Line 2: 911, gate 5", telHref("Line 2: 911, gate 5") === "tel:911");
check("tel: fl71 #4 ... a number of its own before the code is still the one dialed: 2 dogs, Gate 555 1234", telHref("2 dogs, Gate 555 1234") === "tel:5551234");
check("tel: fl71 #4 ... a number of its own before the code is still the one dialed: 1-800-PET-CARE gate 5", telHref("1-800-PET-CARE gate 5") === "tel:18007382273");
check("tel: fl71 #4 ... two codes give no link, as before (D-fl71-1, open): Unit 4, Code 1234, Mom 555-1234", telHref("Unit 4, Code 1234, Mom 555-1234") === "tel:");
check("tel: fl71 #4 ... two codes give no link, as before (D-fl71-1, open): Gate 1234 / Room 205 / Mom 555-1234", telHref("Gate 1234\nRoom 205\nMom 555-1234") === "tel:");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Gate 1234:", telHref("Gate 1234:") === "tel:");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Apt 12:", telHref("Apt 12:") === "tel:");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Room 205: Gate 1234", telHref("Room 205: Gate 1234") === "tel:");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Room 205: 911", telHref("Room 205: 911") === "tel:911");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Room 205: 9 11", telHref("Room 205: 9 11") === "tel:");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Jun 2026: call 911", telHref("Jun 2026: call 911") === "tel:911");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Room 205: 555 1234", telHref("Room 205: 555 1234") === "tel:5551234");
check("tel: fl71 #3 a \":\" after the code's or the year's number: Gate 4: 555-1234", telHref("Gate 4: 555-1234") === "tel:5551234");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Room 205, 12 555 1234", telHref("Room 205, 12 555 1234") === "tel:");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Room 205 11 555 1234", telHref("Room 205 11 555 1234") === "tel:");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Jun 2026, 12 555 1234", telHref("Jun 2026, 12 555 1234") === "tel:");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Code 1234, 2 859-555-1234", telHref("Code 1234, 2 859-555-1234") === "tel:8595551234");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Room 205, 7 859 555 1234", telHref("Room 205, 7 859 555 1234") === "tel:");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Room 205, 44 859 555 1234", telHref("Room 205, 44 859 555 1234") === "tel:");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Room 205, 44 20 7946 0958", telHref("Room 205, 44 20 7946 0958") === "tel:442079460958");
check("tel: fl71 #2 one or two digits between a code or a year and the phone: Room 205, 1 859 555 1234", telHref("Room 205, 1 859 555 1234") === "tel:18595551234");
check("tel: fl71 #5 a month, a day and a year are a date: Dec 12, 2026 911", telHref("Dec 12, 2026 911") === "tel:911");
check("tel: fl71 #5 a month, a day and a year are a date: Dec 12th, 2026 911", telHref("Dec 12th, 2026 911") === "tel:911");
check("tel: fl71 #5 a month, a day and a year are a date: Dec 12, 2026", telHref("Dec 12, 2026") === "tel:");
check("tel: fl71 #5 a month, a day and a year are a date: 12 Dec 2026", telHref("12 Dec 2026") === "tel:");
check("tel: fl71 #5 a month, a day and a year are a date: Jun 12 2026 12 555 1234", telHref("Jun 12 2026 12 555 1234") === "tel:");
check("tel: fl71 #5 a month, a day and a year are a date: Dec 12 2026 +44 20 7946 0958", telHref("Dec 12 2026 +44 20 7946 0958") === "tel:+442079460958");
check("tel: fl71 #5 a month, a day and a year are a date: Dec 12, 2026 555-1234", telHref("Dec 12, 2026 555-1234") === "tel:5551234");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 → 555 1234", telHref("Room 205 → 555 1234") === "tel:5551234");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 • 555-1234", telHref("Room 205 • 555-1234") === "tel:5551234");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 👍 911", telHref("Room 205 👍 911") === "tel:911");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 * 911", telHref("Room 205 * 911") === "tel:911");
check("tel: fl71 #6 a sign or a dash after the code or the year: Jun 2026 → 555 1234", telHref("Jun 2026 → 555 1234") === "tel:5551234");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 - 555-1234", telHref("Room 205 - 555-1234") === "tel:5551234");
check("tel: fl71 #6 a sign or a dash after the code or the year: Code 1234 - 555-1234", telHref("Code 1234 - 555-1234") === "tel:5551234");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 - 859-555-1234", telHref("Room 205 - 859-555-1234") === "tel:8595551234");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 - 555 1234", telHref("Room 205 - 555 1234") === "tel:");
check("tel: fl71 #6 a sign or a dash after the code or the year: Room 205 - 207 555-1234", telHref("Room 205 - 207 555-1234") === "tel:");
check("tel: fl71 #6 a sign or a dash after the code or the year: Code 1234 - 5678", telHref("Code 1234 - 5678") === "tel:");
check("tel: fl71 #6 a sign or a dash after the code or the year: Code 1234 *67 555-1234", telHref("Code 1234 *67 555-1234") === "tel:");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Gate code 1234. 859-555-1234", telHref("Gate code 1234. 859-555-1234") === "tel:8595551234");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Gate code 1234. (859) 555-1234", telHref("Gate code 1234. (859) 555-1234") === "tel:8595551234");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Room 205. 555 1234", telHref("Room 205. 555 1234") === "tel:5551234");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Room 205. 911", telHref("Room 205. 911") === "tel:911");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Jun 2026. +44 20 7946 0958", telHref("Jun 2026. +44 20 7946 0958") === "tel:+442079460958");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Lockbox 0912 (859) 555-1234", telHref("Lockbox 0912 (859) 555-1234") === "tel:8595551234");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Code #1234 (859) 555-1234", telHref("Code #1234 (859) 555-1234") === "tel:8595551234");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Unit 12 +44 20 7946 0958", telHref("Unit 12 +44 20 7946 0958") === "tel:+442079460958");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Room 205 1-800-PET-HELP", telHref("Room 205 1-800-PET-HELP") === "tel:18007384357");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Room 205 - 1-800-PET-HELP", telHref("Room 205 - 1-800-PET-HELP") === "tel:18007384357");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Apt 4 - 1 859 555 1234", telHref("Apt 4 - 1 859 555 1234") === "tel:18595551234");
check("tel: fl74 #14 a period after a note, or a +, a bracket or a 1 that starts a whole number: Room 205 - 207 555-1234", telHref("Room 205 - 207 555-1234") === "tel:");
check("tel: fl71 #7 a short code after a price only typed whole: Paid $9 9 11", telHref("Paid $9 9 11") === "tel:");
check("tel: fl71 #7 a short code after a price only typed whole: Paid $9 911", telHref("Paid $9 911") === "tel:911");
{ // label chains with the list 69 forms stay quick (the app's check: under 20 ms)
  let worst = 0;
  for (const unit of ["1 . ) ", "1 ] ", "Call 911 Main St ", "(800) GO-PETS-", "Code 1234 ", "Kids 2/3 ", "12-25-26 ", "Dec 25 ", "Dec 12, 2026 ", "1) gate 1 → ", "Code 1234 - "]) for (let n = 10; n <= 60; n += 10) {
    const t = performance.now(); telHref(unit.repeat(n) + "911"); worst = Math.max(worst, performance.now() - t);
  }
  check(`tel: list 69 label chains read in under 20 ms (slowest ${worst.toFixed(1)} ms)`, worst < 20);
}
{ // D15 (list 83): home info asked per pet, one ask per pet owner, a live pet with home access first
  const now = new Date("2026-12-15T12:00:00Z");
  const mk = (petId: string, petName: string, perms: Record<string, boolean>, start = "2026-12-14T00:00:00Z"): Sit => ({
    shareId: `${petId}_s`, petId, ownerId: "co", petName, ownerName: "Sam", ownerPhone: "", ownerNotes: "",
    start: new Date(start), end: new Date("2026-12-20T00:00:00Z"), status: "active", permissions: perms });
  const rex = mk("rex", "Rex", { canViewEmergencyContacts: true });
  const fido = mk("fido", "Fido", { canViewEmergencyContacts: true, canViewHouseholdAccess: true });
  const luna = mk("luna", "Luna", { canViewEmergencyContacts: true });
  const soon = mk("max", "Max", { canViewHouseholdAccess: true }, "2026-12-17T00:00:00Z");
  const views = { rex: { name: "Rex", ownerId: "owner" }, fido: { name: "Fido", ownerId: "owner" }, luna: { name: "Luna", ownerId: "co" }, max: { name: "Max", ownerId: "co" } };
  const asks = homeInfoAsks([rex, luna, fido, soon], views, now);
  check("D15 asks: one per pet owner", asks.length === 2);
  const a = asks.find((x) => x.ownerId === "owner"), b = asks.find((x) => x.ownerId === "co");
  check("D15 asks: the pet with home access asked for its owner", a?.petId === "fido" && a.names.join() === "Fido,Rex");
  check("D15 asks: a live pet before one whose sit hasn't started", b?.petId === "luna" && b.names.join() === "Luna,Max");
  check("D15 asks: one owner, one ask", homeInfoAsks([rex, fido], views, now).length === 1);
  check("D15 asks: no pet copy yet, the sender counts as the owner", homeInfoAsks([rex], {}, now)[0].ownerId === "co");
  // review fl83 c-1: home on one pet, contacts on another (same owner): both asked
  const homeOnlyPet = mk("hop", "Hop", { canViewHouseholdAccess: true, canViewEmergencyContacts: false });
  const v2 = { ...views, hop: { name: "Hop", ownerId: "owner" } };
  const split = homeInfoAsks([homeOnlyPet, rex], v2, now);
  check("c-1: contacts asked by the pet that gives them", split.some((x) => x.petId === "rex" && !x.homeOnly && x.names.join() === "Rex"));
  check("c-1: home codes asked by the pet that gives them, not as contacts", split.some((x) => x.petId === "hop" && x.homeOnly === true) && split.length === 2);
  const none = mk("nil", "Nil", { canViewHouseholdAccess: false, canViewEmergencyContacts: false });
  const v3 = { ...views, nil: { name: "Nil", ownerId: "owner" } };
  const n = homeInfoAsks([none, rex], v3, now);
  check("c-1: a share that gives neither is never asked about", n.length === 1 && n[0].petId === "rex");
  check("c-1: no extra home ask when a contacts pet gives home too", homeInfoAsks([rex, fido], views, now).every((x) => !x.homeOnly));
}
{
  const mochi = toSit(share({ petId: "mochi", petName: "Mochi" }))!, biscuit = toSit(share({ petId: "biscuit", petName: "Biscuit" }))!;
  const left = livingSits([mochi, biscuit], { mochi: { isDeceased: true } });
  check("memorial pet left out of My Clients", left.length === 1 && left[0].petId === "biscuit");
  check("copy not arrived: kept", livingSits([mochi], {}).length === 1);
  check("a client with only memorial pets is gone", clientsFrom(livingSits([mochi], { mochi: { isDeceased: true } }), now).length === 0);
}
{
  // fl85 c-3: one Show tap asks for the home info once, so the owner's log gets one view
  const flags: boolean[] = [];
  const got = await askOneView(["no", "rex", "fido"], async (pet, contactsOnly) => {
    flags.push(contactsOnly);
    if (pet === "no") throw { code: "permission-denied" };
    return { household: {}, contactsOnly };
  });
  check("c-3: only the first answer with home info asks for it", flags.join() === "false,false,true");
  check("c-3: a refused pet doesn't stop the others", got.length === 3 && "error" in got[0] && "data" in got[2]);
  flags.length = 0;
  await askOneView(["a", "b"], async (_p, c) => { flags.push(c); return { household: {}, contactsOnly: true }; });
  check("c-3: an answer without home info doesn't stop the next asking for it", flags.join() === "false,false");
}
{
  // fl85 c-5: a refused listener starts again, until it holds or is stopped
  const tick = () => new Promise((r) => setTimeout(r, 20));
  let starts = 0, stops = 0;
  const stop = keepListening((refused) => { if (++starts < 3) refused(); return () => { stops++; }; }, 1);
  await tick();
  check("c-5: refused twice, listening on the third", starts === 3);
  stop();
  check("c-5: stop stops the live one", stops === 1);
  starts = 0;
  keepListening((refused) => { starts++; refused(); return () => {}; }, 5)();
  await tick();
  check("c-5: no restart after stop", starts === 1);
  // fl86 c-3: each refusal waits twice as long, up to the cap
  const waits: number[] = [];
  const realSet = globalThis.setTimeout;
  let pending: (() => void) | null = null;
  (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void, ms: number) => { waits.push(ms); pending = fn; return 0; };
  const stopB = keepListening((refused) => { refused(); return () => {}; }, 10, 50);
  for (let i = 0; i < 5; i++) { const f = pending as (() => void) | null; pending = null; f?.(); }
  (globalThis as { setTimeout: unknown }).setTimeout = realSet;
  stopB();
  check("fl86 c-3: waits back off to the cap", waits.join(",") === "10,20,40,50,50,50");
}
// fl86 c-2: a refused or deleted copy takes its view with it
{
  const v = { rex: { name: "Rex" }, mia: { name: "Mia" } };
  const w = withoutView(v, "rex");
  check("c-2: the refused pet's view goes, the other stays", !("rex" in w) && w.mia?.name === "Mia" && "rex" in v);
  check("c-2: a pet not there leaves the same object", withoutView(v, "zed") === v);
}
{
  const sam = { name: "Sam", phoneNumber: "555-0100" };
  const groups = [{ names: ["Rex"], contacts: [sam] }, { names: ["Mia"], contacts: [{ ...sam }] }];
  const one = mergeContactGroups(groups);
  check("fl85 c-4: the same list under two pets shows once, with both names", one.length === 1 && one[0].names.join() === "Rex,Mia" && groups[0].names.length === 1);
  check("fl85 c-4: different lists stay apart", mergeContactGroups([groups[0], { names: ["Mia"], contacts: [{ ...sam, phoneNumber: "555-0199" }] }]).length === 2);
}
console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
