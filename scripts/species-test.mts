// The website's species list (app/app/species.ts) matches the iPhone app's
// (Species in PetBindr Models/Pet.swift, list 75 #17), and the spay/neuter check.
// Run: node scripts/species-test.mts
import { SPECIES, SPECIES_GROUPS, supportsFixedStatus } from "../app/app/species.ts";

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
check("horse, goat, pig: spayed/neutered asked", ["Horse", "Goat", "Pig"].every(supportsFixedStatus));
check("chicken, reptiles, amphibians, birds, fish: not asked",
  ["Chicken", "Snake", "Lizard", "Turtle or Tortoise", "Frog or Amphibian", "Reptile", "Bird", "Fish"].every((s) => !supportsFixedStatus(s)));
check("unknown or missing species: asked (as the app's Other)", supportsFixedStatus("Alpaca") && supportsFixedStatus(undefined));

console.log(`${ok} ok, ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
