// The iPhone app's species (Species raw values and SpeciesGroup in
// PetBindr Models/Pet.swift; keep the two lists the same). The raw value is
// what's saved and shown. Grouped as the app's picker, common choices first
// (list 75 #17). An app build that doesn't know a species shows it as Other
// and keeps the saved word, so a newer value never hides a pet there.

export const SPECIES_GROUPS: readonly { label: string | null; species: readonly string[] }[] = [
  { label: "Common", species: ["Dog", "Cat"] },
  { label: "Small pets", species: ["Rabbit", "Guinea Pig", "Hamster", "Rat", "Mouse", "Ferret", "Small Animal"] },
  { label: "Reptiles and amphibians", species: ["Snake", "Lizard", "Turtle or Tortoise", "Frog or Amphibian", "Reptile"] },
  { label: "Birds and fish", species: ["Bird", "Fish"] },
  { label: "Farm", species: ["Horse", "Goat", "Pig", "Chicken"] },
  { label: null, species: ["Other"] },
];

export const SPECIES: readonly string[] = SPECIES_GROUPS.flatMap((g) => g.species);

/** As Species.supportsFixedStatus: no spayed/neutered for birds, fish, reptiles, amphibians or chickens */
const NOT_FIXABLE = new Set(["Reptile", "Snake", "Lizard", "Turtle or Tortoise", "Frog or Amphibian", "Fish", "Bird", "Chicken"]);
export function supportsFixedStatus(species: string | undefined | null): boolean {
  return !NOT_FIXABLE.has(species || "");
}

/** As Species.fixedStatusText (the app's wording; the stored gender and isFixed never change):
 *  farm animals have their own words (gelding, wether, barrow); others are spayed / neutered / fixed.
 *  Lower case: "spayed", "not neutered", "gelding", "stallion". */
const FARM_TERMS: Record<string, { intactMale: string; fixedMale: string; intactFemale: string; fixedFemale: string }> = {
  Horse: { intactMale: "stallion", fixedMale: "gelding", intactFemale: "mare", fixedFemale: "spayed mare" },
  Goat: { intactMale: "buck", fixedMale: "wether", intactFemale: "doe", fixedFemale: "spayed doe" },
  Pig: { intactMale: "boar", fixedMale: "barrow", intactFemale: "sow", fixedFemale: "spayed sow" },
};
export function fixedWord(species: string | undefined | null, gender: string | undefined | null, isFixed: boolean): string {
  const t = FARM_TERMS[species || ""];
  if (t && gender === "Male") return isFixed ? t.fixedMale : t.intactMale;
  if (t && gender === "Female") return isFixed ? t.fixedFemale : t.intactFemale;
  const word = gender === "Female" ? "spayed" : gender === "Male" ? "neutered" : "fixed";
  return isFixed ? word : `not ${word}`;
}
