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
/** Young animals' words (a foal is a colt or filly). THE CUTOFFS, in years, one table, as the app's
 *  Species.youngTerms: horse under 4 (colt/filly), goat under 1 (buckling/doeling), pig under 1 (gilt; boar stays).
 *  Neutered words (gelding, wether, barrow) stay at any age. Unknown birth date = the adult word. */
const YOUNG_TERMS: Record<string, { maxYears: number; intactMale?: string; intactFemale?: string }> = {
  Horse: { maxYears: 4, intactMale: "colt", intactFemale: "filly" },
  Goat: { maxYears: 1, intactMale: "buckling", intactFemale: "doeling" },
  Pig: { maxYears: 1, intactFemale: "gilt" },
};
/** As the app's PetAge.countedTo: a memorial pet's age line and young/adult word count to the
 *  date of death; every other pet, and a memorial pet with no date, to today (review fl90 B4). */
export function ageCountedTo(isDeceased: boolean | undefined | null, deceasedDate: Date | null | undefined, now: Date = new Date()): Date {
  return isDeceased && deceasedDate ? deceasedDate : now;
}
/** As the app's PetAge.wholeYears: whole years by calendar date (the birthday itself counts, a Feb 29 birthday
 *  comes round on Mar 1), whatever time of day either date was saved at. */
export function wholeYears(born: Date, now: Date): number {
  let years = now.getFullYear() - born.getFullYear();
  if (now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) years--;
  return years;
}
/** As the app's PetAge.wholeMonths: a month is reached on the birth day-of-month (a Jan 31 birthday reaches 1 month
 *  on Mar 1). 12 months = 1 year, so the age line and wholeYears never disagree on the birthday (list 92 f). */
export function wholeMonths(born: Date, now: Date): number {
  return (now.getFullYear() - born.getFullYear()) * 12 + (now.getMonth() - born.getMonth()) - (now.getDate() < born.getDate() ? 1 : 0);
}
/** As the app's PetAge.parts: never negative (a future birthday reads as under a month) */
export function ageParts(born: Date, now: Date): { years: number; months: number } {
  return { years: Math.max(0, wholeYears(born, now)), months: Math.max(0, wholeMonths(born, now)) };
}
/** As the app's LocalizedText.age: "3 years old", "8 months old", "1 month old", "Under 1 month old" */
export function ageLine(born: Date, now: Date): string {
  const { years, months } = ageParts(born, now);
  if (years > 0) return `${years} year${years === 1 ? "" : "s"} old`;
  if (months > 0) return `${months} month${months === 1 ? "" : "s"} old`;
  return "Under 1 month old";
}
export function fixedWord(species: string | undefined | null, gender: string | undefined | null, isFixed: boolean, born?: Date | null, now: Date = new Date()): string {
  const t = FARM_TERMS[species || ""];
  if (t && (gender === "Male" || gender === "Female")) {
    const y = YOUNG_TERMS[species || ""];
    if (!isFixed && y && born && wholeYears(born, now) < y.maxYears) {
      const young = gender === "Male" ? y.intactMale : y.intactFemale;
      if (young) return young;
    }
  }
  if (t && gender === "Male") return isFixed ? t.fixedMale : t.intactMale;
  if (t && gender === "Female") return isFixed ? t.fixedFemale : t.intactFemale;
  const word = gender === "Female" ? "spayed" : gender === "Male" ? "neutered" : "fixed";
  return isFixed ? word : `not ${word}`;
}
