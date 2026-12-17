// The website's species list (app/app/species.ts) matches the iPhone app's
// (Species in PetBindr Models/Pet.swift, list 75 #17), and the spay/neuter check.
// Run: node scripts/species-test.mts
import { SPECIES, SPECIES_GROUPS, supportsFixedStatus, fixedWord, ageCountedTo, wholeYears } from "../app/app/species.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

const app = ["Dog", "Cat", "Rabbit", "Guinea Pig", "Hamster", "Rat", "Mouse", "Ferret", "Small Animal",
  "Snake", "Lizard", "Turtle or Tortoise", "Frog or Amphibian", "Reptile", "Bird", "Fish",
  "Horse", "Goat", "Pig", "Chicken", "Other"];
check("same species, same order as the app", JSON.stringify(SPECIES) === JSON.stringify(app));
check("no species twice", new Set(SPECIES).size === SPECIES.length);
check("Dog first, Other last", SPECIES[0] === "Dog" && SPECIES[SPECIES.length - 1] === "Other");
check("group labels", JSON.stringify(SPECIES_GROUPS.map((g) => g.label)) ===
  JSON.stringify(["Common", "Small pets", "Reptiles and amphibians", "Birds and fish", "Farm", null]));
for (const old of ["Dog", "Cat", "Rabbit", "Guinea Pig", "Hamster", "Ferret", "Bird", "Reptile", "Fish", "Small Animal", "Other"])
  check(`${old} still offered`, SPECIES.includes(old));
check("farm sex words: horse, goat, pig; others keep spayed/neutered", fixedWord("Horse", "Male", true) === "gelding" && fixedWord("Horse", "Male", false) === "stallion"
  && fixedWord("Horse", "Female", false) === "mare" && fixedWord("Goat", "Male", true) === "wether" && fixedWord("Goat", "Female", false) === "doe" && fixedWord("Goat", "Male", false) === "buck"
  && fixedWord("Pig", "Male", true) === "barrow" && fixedWord("Pig", "Female", false) === "sow" && fixedWord("Horse", "Unknown", true) === "fixed"
  && fixedWord("Dog", "Female", true) === "spayed" && fixedWord("Dog", "Male", false) === "not neutered" && fixedWord("Cat", undefined, true) === "fixed");
{
  const now = new Date(2026, 11, 17), ago = (y: number, m = 0) => new Date(2026 - y, 11 - m, 17);
  check("young words: foal colt/filly under 4, adult at 4+", fixedWord("Horse", "Male", false, ago(2), now) === "colt" && fixedWord("Horse", "Female", false, ago(3, 11), now) === "filly"
    && fixedWord("Horse", "Male", false, ago(4), now) === "stallion" && fixedWord("Horse", "Female", false, ago(10), now) === "mare");
  check("young words: goat buckling/doeling under 1, adult at 1+", fixedWord("Goat", "Male", false, ago(0, 6), now) === "buckling" && fixedWord("Goat", "Female", false, ago(0, 6), now) === "doeling"
    && fixedWord("Goat", "Male", false, ago(1), now) === "buck" && fixedWord("Goat", "Female", false, ago(1), now) === "doe");
  check("young words: pig gilt under 1; boar stays; adult sow", fixedWord("Pig", "Female", false, ago(0, 5), now) === "gilt" && fixedWord("Pig", "Male", false, ago(0, 5), now) === "boar"
    && fixedWord("Pig", "Female", false, ago(2), now) === "sow");
  check("neutered words stay at any age", fixedWord("Horse", "Male", true, ago(1), now) === "gelding" && fixedWord("Goat", "Male", true, ago(0, 3), now) === "wether"
    && fixedWord("Pig", "Male", true, ago(0, 3), now) === "barrow" && fixedWord("Horse", "Female", true, ago(1), now) === "spayed mare");
  check("unknown birth date = adult words; other species unchanged", fixedWord("Horse", "Male", false, null, now) === "stallion" && fixedWord("Pig", "Female", false, undefined, now) === "sow"
    && fixedWord("Dog", "Male", false, ago(0, 2), now) === "not neutered");
  check("4th birthday saved late in the day: stallion; Feb 29 goat: doeling on Feb 28, doe on Mar 1 (review fl90 B2, B3)",
    fixedWord("Horse", "Male", false, new Date(2022, 11, 17, 23, 30), new Date(2026, 11, 17, 9)) === "stallion"
    && fixedWord("Goat", "Female", false, new Date(2024, 1, 29, 9), new Date(2025, 1, 28, 20)) === "doeling"
    && fixedWord("Goat", "Female", false, new Date(2024, 1, 29, 9), new Date(2025, 2, 1, 8)) === "doe");
}
check("horse, goat, pig: spayed/neutered asked", ["Horse", "Goat", "Pig"].every(supportsFixedStatus));
check("chicken, reptiles, amphibians, birds, fish: not asked",
  ["Chicken", "Snake", "Lizard", "Turtle or Tortoise", "Frog or Amphibian", "Reptile", "Bird", "Fish"].every((s) => !supportsFixedStatus(s)));
check("unknown or missing species: asked (as the app's Other)", supportsFixedStatus("Alpaca") && supportsFixedStatus(undefined));

{
  // A memorial pet counts to the date of death (review fl90 B4; the app's PetAgeTests use the same dates)
  const today = new Date(2026, 11, 17, 12), died = new Date(2023, 3, 1, 12), born = new Date(2020, 4, 1, 12);
  check("memorial: counted to the date of death", ageCountedTo(true, died, today) === died);
  check("memorial with no date, or living: today", ageCountedTo(true, null, today) === today && ageCountedTo(false, died, today) === today
    && ageCountedTo(undefined, undefined, today) === today);
  check("a filly who died at 2 stays a filly (6 today: mare)", fixedWord("Horse", "Female", false, born, ageCountedTo(true, died, today)) === "filly"
    && fixedWord("Horse", "Female", false, born, ageCountedTo(false, died, today)) === "mare");
  check("a gilt who died young stays a gilt", fixedWord("Pig", "Female", false, new Date(2022, 0, 10, 12), ageCountedTo(true, new Date(2022, 6, 1, 12), today)) === "gilt");
  check("age to the death date: 2 years, not 6", wholeYears(born, ageCountedTo(true, died, today)) === 2 && wholeYears(born, today) === 6);
  check("4 years to the death date, not 8", wholeYears(new Date(2018, 2, 10, 12), ageCountedTo(true, new Date(2022, 5, 1, 12), today)) === 4);
  check("death on the birthday counts the year", wholeYears(new Date(2022, 5, 1, 12), new Date(2023, 5, 1, 12)) === 1
    && wholeYears(new Date(2022, 5, 1, 12), new Date(2023, 4, 31, 12)) === 0);
}

console.log(`${ok} ok, ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
