// "Not done yet" on a dose or meal this person checked off, sent like the app's
// Undo (MedicationStore.deleteLog, Fresh list 8 O1; FeedingStore.removeLog,
// Fresh list 9 O1). One dose (or one meal a day) has one log ID, so a tab that
// was offline when it checked it off and then undid it could, on reconnect,
// have its check-off refused (someone else's got there first) and then delete
// theirs. With the doseUndos / mealUndos marker in the same batch the rules let
// this delete remove only a log this person made; theirs stays.
// "Ate some" / "Didn't eat" on one's own meal is sent with the same marker
// (Fresh list 10 O1): offline, after someone else's check-off of the meal won,
// it changed their log's amount.
import { doc, getDocFromServer, serverTimestamp, writeBatch, type FieldValue, type Firestore } from "firebase/firestore";

export const DOSE_KEPT = "dose-kept";
export const MEAL_KEPT = "meal-kept";

/** Who a log names as its maker: a meal's completedBy, a dose's givenBy or ownerId. The app's
 *  LogOwner.loggedBy reads a dose's ownerId only: PetBindr tests/undo-rule-cases.json, which
 *  scripts/rule-cases-test.mts runs, lists that difference (list 76 #11, finding fl76 O2-3). */
export function loggedBy(data: Record<string, unknown> | null | undefined, isMeal: boolean): unknown {
  return data ? (isMeal ? data.completedBy : (data.givenBy || data.ownerId)) ?? null : null;
}

/** A refused Undo or amount change on a log someone else made: theirs stays ("kept") */
export function keptBySomeoneElse(data: Record<string, unknown> | null | undefined, isMeal: boolean, uid: string): boolean {
  const by = loggedBy(data, isMeal);
  return !!by && by !== uid;
}

async function undoOwn(db: Firestore, petId: string, logId: string, uid: string, isMeal: boolean, amount?: string | FieldValue) {
  const ref = doc(db, `pets/${petId}/${isMeal ? "feedingLogs" : "medicationLogs"}/${logId}`);
  const batch = writeBatch(db);
  batch.set(doc(db, `pets/${petId}/${isMeal ? "mealUndos" : "doseUndos"}/${uid}`), { logId, at: serverTimestamp() });
  if (amount !== undefined) batch.update(ref, { amount });
  else batch.delete(ref);
  try {
    await batch.commit();
  } catch (err) {
    // Refused because the log is now someone else's: say so instead of an error
    const code = (err as { code?: string }).code || "";
    if (code.includes("permission-denied")) {
      const snap = await getDocFromServer(ref).catch(() => null);
      if (keptBySomeoneElse(snap?.exists() ? snap.data() : null, isMeal, uid)) {
        throw Object.assign(new Error(`Someone else logged this ${isMeal ? "meal" : "dose"}`), { code: isMeal ? MEAL_KEPT : DOSE_KEPT });
      }
    }
    throw err;
  }
}

export const undoOwnDose = (db: Firestore, petId: string, logId: string, uid: string) => undoOwn(db, petId, logId, uid, false);
export const undoOwnMeal = (db: Firestore, petId: string, logId: string, uid: string) => undoOwn(db, petId, logId, uid, true);
export const setOwnMealAmount = (db: Firestore, petId: string, logId: string, uid: string, amount: string | FieldValue) => undoOwn(db, petId, logId, uid, true, amount);
