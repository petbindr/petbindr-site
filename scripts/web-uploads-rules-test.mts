// Emulator test for pet photos and health-record files from petbindr.com/app
// (Fresh list 22 #9), with the real Firestore and Storage rules from the app
// repo: the site's own upload helpers (app/app/uploads.ts) as an owner and a
// co-owner (allowed), a sitter and a stranger (refused), a trial account with
// room (allowed, slot claimed) and one over its 50 (refused). Run from the
// PetBindr repo: tests/run-all.sh web-uploads
import { createRequire } from "node:module";
import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInAnonymously } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, doc, getDoc } from "firebase/firestore";
import { getStorage, connectStorageEmulator, ref, uploadBytes, getMetadata, deleteObject } from "firebase/storage";
import {
  setPetPhoto, uploadRecordFiles, addToRecord, attachToRecord, removeFromRecord, deleteRecordWithFiles, newId,
  attachmentPath, petPhotoPath, UploadRefused, TRIAL_FILE_LIMIT, type PendingFile,
} from "../app/app/uploads.ts";

const fns = process.argv[2];
const require = createRequire(fns + "/index.js");
const { initializeApp: adminInit } = require("firebase-admin/app");
const { getFirestore: adminDb, Timestamp: AdminTs } = require("firebase-admin/firestore");

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
const PROJECT = "demo-petbindr";
const BUCKET = `${PROJECT}.appspot.com`;
const admin = adminDb(adminInit({ projectId: PROJECT }, "admin"));

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const refused = async (label: string, p: Promise<unknown>) => {
  try { await p; check(`${label} (was allowed)`, false); } catch (e) {
    const code = String((e as { code?: string }).code);
    check(label, code.includes("unauthorized") || code.includes("permission-denied"));
  }
};
const allowed = async (label: string, p: Promise<unknown>) => {
  try { await p; check(label, true); } catch (e) { check(`${label} (${(e as { code?: string }).code || (e as Error).message})`, false); }
};
const exists = async (storage: ReturnType<typeof getStorage>, path: string) => getMetadata(ref(storage, path)).then(() => true, () => false);

let n = 0;
async function client(kind: "email" | "anonymous") {
  const app = initializeApp({ apiKey: "demo-key", projectId: PROJECT, storageBucket: BUCKET }, `c${n++}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  const storage = getStorage(app);
  connectStorageEmulator(storage, "127.0.0.1", 9199);
  const { user } = kind === "anonymous" ? await signInAnonymously(auth)
    : await createUserWithEmailAndPassword(auth, `u${Date.now()}${n}@example.test`, "secret-123");
  return { auth, db, storage, user, uid: user.uid };
}

const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9])], { type: "image/jpeg" });
const pdf = () => new Blob([new TextEncoder().encode("%PDF-1.4\n%%EOF\n")], { type: "application/pdf" });
const photoFile = (): PendingFile => ({ id: newId(), fileName: `photo_${Date.now()}.jpg`, fileType: "image", data: jpeg() });
const pdfFile = (): PendingFile => ({ id: newId(), fileName: "lab results.pdf", fileType: "pdf", data: pdf() });

const owner = await client("email");
const co = await client("email");
const sitter = await client("email");
const editingSitter = await client("email");
const stranger = await client("email");

const now = Date.now();
await admin.doc("pets/rex").set({ id: "rex", ownerId: owner.uid, coOwnerIds: [co.uid], name: "Rex", species: "Dog", isDeceased: false, photoData: "old-embedded-photo" });
const record = (id: string) => admin.doc(`pets/rex/healthRecords/${id}`).set({
  id, petId: "rex", type: "Vaccination", date: AdminTs.now(), title: "Rabies", notes: "", source: "owner",
  createdAt: AdminTs.now(), createdBy: owner.uid, attachments: [], vaccinationData: { vaccineName: "Rabies" },
});
await record("r1"); await record("r2"); await record("r3");
const share = (uid: string, canEdit: boolean) => admin.doc(`petShares/rex_${uid}`).set({
  petId: "rex", ownerId: owner.uid, sitterId: uid, status: "active",
  startDate: AdminTs.fromMillis(now - 86400000), endDate: AdminTs.fromMillis(now + 86400000),
  permissions: { canEdit, canViewHealthRecords: true, canViewMedications: true, canViewFeeding: true },
});
await share(sitter.uid, false);
await share(editingSitter.uid, true);

// ---- Owner ----
await allowed("owner: sets the pet's photo", setPetPhoto(owner.storage, owner.db, "rex", jpeg()));
{
  const pet = (await admin.doc("pets/rex").get()).data();
  check("owner: photoURL is the app's gs:// profile.jpg", pet.photoURL === `gs://${BUCKET}/pet-photos/rex/profile.jpg`);
  check("owner: the old embedded photo is removed", pet.photoData === undefined);
  const meta = await getMetadata(ref(owner.storage, petPhotoPath("rex")));
  check("owner: pet photo saved as image/jpeg", meta.contentType === "image/jpeg");
}
let r1Files: Awaited<ReturnType<typeof uploadRecordFiles>> = [];
await allowed("owner: uploads a photo and a PDF to a record", (async () => {
  r1Files = await uploadRecordFiles(owner.storage, owner.db, owner.user, "rex", "r1", [photoFile(), pdfFile()]);
  await addToRecord(owner.db, "rex", "r1", r1Files);
})());
{
  const att = (await admin.doc("pets/rex/healthRecords/r1").get()).data().attachments;
  check("owner: the record lists both files", att.length === 2);
  check("owner: path as the app's (spaces as _)", att[1].storagePath === attachmentPath("rex", "r1", att[1].id, "lab results.pdf") && att[1].storagePath.endsWith("_lab_results.pdf"));
  check("owner: name and type kept", att[1].fileName === "lab results.pdf" && att[1].fileType === "pdf" && att[0].fileType === "image");
  check("owner: downloadURL is gs://", att[0].downloadURL === `gs://${BUCKET}/${att[0].storagePath}`);
  const types = await Promise.all(att.map((a: { storagePath: string }) => getMetadata(ref(owner.storage, a.storagePath)).then((m) => m.contentType)));
  check("owner: content types image/jpeg and application/pdf", types.join() === "image/jpeg,application/pdf");
}
await allowed("owner: deletes the record with its files", deleteRecordWithFiles(owner.storage, owner.db, "rex", "r1", r1Files));
check("owner: record gone", !(await admin.doc("pets/rex/healthRecords/r1").get()).exists);
check("owner: its files gone", !(await exists(owner.storage, r1Files[0].storagePath)) && !(await exists(owner.storage, r1Files[1].storagePath)));
await refused("owner: an HTML file is refused", uploadBytes(ref(owner.storage, attachmentPath("rex", "r2", newId(), "x.html")), new Blob(["<script>"]), { contentType: "text/html" }));
await refused("owner: an SVG pet photo is refused", uploadBytes(ref(owner.storage, petPhotoPath("rex")), new Blob(["<svg/>"]), { contentType: "image/svg+xml" }));

// ---- Co-owner ----
await allowed("co-owner: sets the pet's photo", setPetPhoto(co.storage, co.db, "rex", jpeg()));
await allowed("co-owner: adds a file to a saved record", attachToRecord(co.storage, co.db, co.user, "rex", "r2", [pdfFile()]));
const r2 = (await admin.doc("pets/rex/healthRecords/r2").get()).data().attachments;
check("co-owner: the record lists it", r2.length === 1 && await exists(co.storage, r2[0].storagePath));
await allowed("co-owner: removes it", removeFromRecord(co.storage, co.db, "rex", "r2", r2[0].id));
check("co-owner: off the record and out of Storage",
  (await admin.doc("pets/rex/healthRecords/r2").get()).data().attachments.length === 0 && !(await exists(co.storage, r2[0].storagePath)));

// A file for the sitters to try to remove
await attachToRecord(owner.storage, owner.db, owner.user, "rex", "r3", [pdfFile()]);
const r3 = (await admin.doc("pets/rex/healthRecords/r3").get()).data().attachments;

// ---- Sitters and strangers ----
await refused("sitter: can't set the pet's photo", setPetPhoto(sitter.storage, sitter.db, "rex", jpeg()));
await refused("sitter with Can Add Health Records: still can't set the pet's photo", setPetPhoto(editingSitter.storage, editingSitter.db, "rex", jpeg()));
await refused("sitter: can't upload a record file", uploadRecordFiles(sitter.storage, sitter.db, sitter.user, "rex", "r3", [pdfFile()]));
await refused("sitter: can't take a file off a record", removeFromRecord(sitter.storage, sitter.db, "rex", "r3", r3[0].id));
await refused("sitter: can't delete a record's file", deleteObject(ref(sitter.storage, r3[0].storagePath)));
await refused("sitter: can't delete a record with files", deleteRecordWithFiles(sitter.storage, sitter.db, "rex", "r3", r3));
check("sitter: the file is still there", await exists(owner.storage, r3[0].storagePath));
await refused("stranger: can't set the pet's photo", setPetPhoto(stranger.storage, stranger.db, "rex", jpeg()));
await refused("stranger: can't upload a record file", uploadRecordFiles(stranger.storage, stranger.db, stranger.user, "rex", "r3", [photoFile()]));
check("nobody refused changed the pet's photo field", (await admin.doc("pets/rex").get()).data().photoURL === `gs://${BUCKET}/pet-photos/rex/profile.jpg`);

// ---- Trial accounts ("Try it first", anonymous) ----
const trial = await client("anonymous");
await admin.doc("pets/tp").set({ id: "tp", ownerId: trial.uid, coOwnerIds: [], name: "Tiny", species: "Cat", isDeceased: false });
await admin.doc("pets/tp/healthRecords/t1").set({ id: "t1", petId: "tp", type: "Document", date: AdminTs.now(), title: "Doc", notes: "",
  source: "owner", createdAt: AdminTs.now(), createdBy: trial.uid, attachments: [] });
await allowed("trial with room: uploads a record file", attachToRecord(trial.storage, trial.db, trial.user, "tp", "t1", [pdfFile()]));
{
  const att = (await admin.doc("pets/tp/healthRecords/t1").get()).data().attachments;
  const slots = await admin.collection("trialPhotoSlots").where("uid", "==", trial.uid).get();
  check("trial: the file uses one slot naming it", slots.size === 1 && slots.docs[0].data().path === att[0].storagePath);
  const meta = await getMetadata(ref(trial.storage, att[0].storagePath));
  check("trial: the file names its slot", meta.customMetadata?.trialSlot === slots.docs[0].id.split("_").pop());
}
await allowed("trial: pet photo (profile.jpg) needs no slot", setPetPhoto(trial.storage, trial.db, "tp", jpeg()));

const full = await client("anonymous");
await admin.doc("pets/fp").set({ id: "fp", ownerId: full.uid, coOwnerIds: [], name: "Full", species: "Dog", isDeceased: false });
await admin.doc("pets/fp/healthRecords/f1").set({ id: "f1", petId: "fp", type: "Document", date: AdminTs.now(), title: "Doc", notes: "",
  source: "owner", createdAt: AdminTs.now(), createdBy: full.uid, attachments: [] });
const batch = admin.batch();
for (let i = 0; i < TRIAL_FILE_LIMIT; i++) batch.set(admin.doc(`trialPhotoSlots/${full.uid}_${i}`), { uid: full.uid, path: `diary-photos/fp/e/${i}.jpg`, createdAt: AdminTs.now() });
await batch.commit();
try {
  await uploadRecordFiles(full.storage, full.db, full.user, "fp", "f1", [photoFile()]);
  check("trial over 50: refused (was allowed)", false);
} catch (e) {
  check("trial over 50: refused before uploading, with the limit message", e instanceof UploadRefused && e.message.includes("used them all"));
}
const p = attachmentPath("fp", "f1", newId(), "x.pdf");
await refused("trial over 50: a straight upload with no slot is refused by the rules", uploadBytes(ref(full.storage, p), pdf(), { contentType: "application/pdf" }));
await refused("trial over 50: naming a slot that names another file is refused", uploadBytes(ref(full.storage, p), pdf(), { contentType: "application/pdf", customMetadata: { trialSlot: "49" } }));
check("trial over 50: the record still has no files", (await getDoc(doc(full.db, "pets/fp/healthRecords/f1"))).data()?.attachments.length === 0);

console.log(`${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
