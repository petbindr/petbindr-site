// Pet photos and health-record files from petbindr.com/app (Fresh list 22 #9),
// written exactly as the iPhone app writes them, so each side shows the other's:
//   - pet photo: pet-photos/{petId}/profile.jpg, image/jpeg, compressed to
//     200 KB the way EditPetView.compressImage does; the pet's photoURL is set
//     to "gs://bucket/path" and an older photo kept inside the record is
//     removed (PetStore.uploadPetPhoto, EditPetView.savePet)
//   - record files: health-records/{petId}/{recordId}/{attachmentId}_{name}
//     (spaces as "_"), image/jpeg (photos: longest side 2048, quality 0.8, as
//     ImageUpload.jpegData) or application/pdf; the record's `attachments` list
//     holds the app's Attachment (HealthRecord.swift); deleting a record deletes
//     the record first, then its files (HealthStore.deleteRecord)
//   - trial ("Try it first") accounts: each record file uses one of their 50
//     slots (TrialPhotoSlots.swift); the pet's profile.jpg doesn't
// storage.rules decide who may: owners and co-owners. Sitters never get these
// controls on the website. Uploads need a connection: with none, they're
// refused up front (OFFLINE_MESSAGE) rather than queued.
// The pure parts are tested by scripts/uploads-test.mts; the Firebase parts by
// scripts/web-uploads-rules-test.mts against the emulators.
import {
  Timestamp, deleteField, doc, collection, query, where, limit, getDocs, getCountFromServer,
  runTransaction, deleteDoc, updateDoc, serverTimestamp, type Firestore,
} from "firebase/firestore";
import { ref, uploadBytes, deleteObject, type FirebaseStorage } from "firebase/storage";

// ---------------- Sizes (the app's and storage.rules') ----------------

/** Record photos: ImageUpload.jpegData (longest side 2048 px, JPEG 0.8) */
export const RECORD_PHOTO = { maxSide: 2048, quality: 0.8 } as const;
/** Pet photo: EditPetView.compressImage(maxSizeKB: 200) */
export const PET_PHOTO_MAX_BYTES = 200 * 1024;
/** storage.rules: record files under 25 MB, pet photos under 10 MB */
export const RECORD_FILE_MAX_BYTES = 25 * 1024 * 1024;
export const PET_PHOTO_RULE_MAX_BYTES = 10 * 1024 * 1024;
/** firestore.rules validHealthRecord: at most 50 attachments on a record */
export const MAX_ATTACHMENTS = 50;
/** TrialPhotoSlots.limit */
export const TRIAL_FILE_LIMIT = 50;

export const OFFLINE_MESSAGE = "You're offline. Photos and files need a connection to upload, so nothing was sent. Try again when you're back online.";
export const NOT_A_FILE_WE_TAKE = "Only photos and PDFs can be attached.";
export const NOT_A_PHOTO = "That isn't a photo PetBindr can read. Try a JPEG or PNG.";
export const PDF_TOO_BIG = "That PDF is 25 MB or more, too big to attach.";
export const TOO_MANY_FILES = `A record can have at most ${MAX_ATTACHMENTS} files.`;
export const UPLOAD_FAILED = "Couldn't upload that. Check your connection and try again.";

/** An error whose message is shown as is */
export class UploadRefused extends Error {}

export function trialLimitMessage(left: number): string {
  return left <= 0
    ? `Trial accounts can add up to ${TRIAL_FILE_LIMIT} photos and files, and this one has used them all. Create an account in the iPhone app to add more.`
    : `Trial accounts can add up to ${TRIAL_FILE_LIMIT} photos and files: ${left} left. Pick fewer, or create an account in the iPhone app.`;
}

/** The message for an upload error */
export function uploadErrorMessage(e: unknown): string {
  return e instanceof UploadRefused ? e.message : UPLOAD_FAILED;
}

/** Refuses up front with no connection (navigator.onLine false) */
export function requireOnline(online: boolean = typeof navigator === "undefined" || navigator.onLine !== false): void {
  if (!online) throw new UploadRefused(OFFLINE_MESSAGE);
}

// ---------------- Paths and documents ----------------

export const petPhotoPath = (petId: string) => `pet-photos/${petId}/profile.jpg`;

/** What the app saves in Firestore for a file (StorageReference.storedLocation) */
export const storedLocation = (bucket: string, path: string) => `gs://${bucket}/${path}`;

/** The pet's fields after a new photo (EditPetView.savePet) */
export function petPhotoFields(bucket: string, petId: string) {
  return { photoURL: storedLocation(bucket, petPhotoPath(petId)), photoData: deleteField() };
}

/** HealthStore.attachmentPath (spaces as "_"; a "/" can't make another folder) */
export function attachmentPath(petId: string, recordId: string, attachmentId: string, fileName: string): string {
  return `health-records/${petId}/${recordId}/${attachmentId}_${fileName.replace(/ /g, "_").replace(/\//g, "_")}`;
}

/** A Swift UUID().uuidString */
export const newId = () => crypto.randomUUID().toUpperCase();

/** A record photo's name, as AddHealthRecordView.loadPhotos names one */
export const photoFileName = (now = new Date()) => `photo_${now.getTime()}.jpg`;

export type FileType = "image" | "pdf";

/** The app's Attachment (HealthRecord.swift), as Firestore.Encoder writes it */
export type AttachmentDoc = {
  id: string; fileName: string; fileType: FileType | "document"; storagePath: string;
  downloadURL?: string; fileSizeBytes: number; uploadedAt: Timestamp;
};

export function attachmentDoc(a: { id: string; fileName: string; fileType: FileType; storagePath: string; bucket: string; size: number }, now = new Date()): AttachmentDoc {
  return {
    id: a.id, fileName: a.fileName, fileType: a.fileType, storagePath: a.storagePath,
    downloadURL: storedLocation(a.bucket, a.storagePath), fileSizeBytes: a.size, uploadedAt: Timestamp.fromDate(now),
  };
}

export const contentTypeFor = (t: FileType) => (t === "pdf" ? "application/pdf" : "image/jpeg");

/** The record's list with `add` added and `removeIds` left out (from the latest
 *  copy, so a file added elsewhere meanwhile stays, as EditHealthRecordView) */
export function attachmentsAfter<T extends { id?: string }>(current: T[] | undefined, add: T[], removeIds: string[] = []): T[] {
  const kept = (current || []).filter((a) => !a.id || !removeIds.includes(a.id));
  const next = [...kept, ...add.filter((a) => !kept.some((k) => k.id && k.id === a.id))];
  if (next.length > MAX_ATTACHMENTS) throw new UploadRefused(TOO_MANY_FILES);
  return next;
}

/** What a picked file is: a photo (re-encoded as JPEG), a PDF, or neither.
 *  SVG is refused (it can carry script; storage.rules refuse it too). */
export function pickedKind(f: { type: string; name: string }): FileType | null {
  const type = (f.type || "").toLowerCase();
  const name = (f.name || "").toLowerCase();
  if (type === "application/pdf" || (!type && name.endsWith(".pdf"))) return "pdf";
  if (type === "image/svg+xml" || name.endsWith(".svg")) return null;
  if (type.startsWith("image/") || (!type && /\.(jpe?g|png|gif|webp|heic|heif)$/.test(name))) return "image";
  return null;
}

/** A PDF's checks before upload: really a PDF (its first bytes), under the cap */
export function pdfProblem(head: Uint8Array, size: number): string | null {
  // "%PDF-" first, as attachments.ts safeKind reads it (not imported: plain
  // node runs the tests, and it can't find "./attachments" without ".ts")
  if (!(head.length >= 5 && String.fromCharCode(...head.slice(0, 5)) === "%PDF-")) return NOT_A_FILE_WE_TAKE;
  if (size >= RECORD_FILE_MAX_BYTES) return PDF_TOO_BIG;
  return null;
}

// ---------------- Image sizes ----------------

/** Longest side at most `maxSide`, rounded (ImageUpload.jpegData) */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export type Encode = (width: number, height: number, quality: number) => Promise<Blob>;

/** EditPetView.compressImage(maxSizeKB: 200): JPEG at 1.0, then 0.1 lower each
 *  try down to 0.1 while over 200 KB; still over, shrink by √(200 KB / size) and
 *  save at 0.7 */
export async function compressPetPhoto(width: number, height: number, encode: Encode, maxBytes = PET_PHOTO_MAX_BYTES): Promise<Blob> {
  let quality = 10; // tenths
  let blob = await encode(width, height, 1);
  while (blob.size > maxBytes && quality > 1) {
    quality -= 1;
    blob = await encode(width, height, quality / 10);
  }
  if (blob.size > maxBytes) {
    const scale = Math.sqrt(maxBytes / blob.size);
    blob = await encode(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)), 0.7);
  }
  return blob;
}

// ---------------- Steps in order (tested with fakes) ----------------

/** Uploads each file; if one fails, removes the ones already up (nothing
 *  points to them) and throws (AddHealthRecordView.saveRecord) */
export async function uploadAll<P, A>(pending: P[], upload: (p: P) => Promise<A>, remove: (a: A) => Promise<unknown>): Promise<A[]> {
  const done: A[] = [];
  for (const p of pending) {
    try {
      done.push(await upload(p));
    } catch (e) {
      for (const a of done) await remove(a).catch(() => {});
      throw e;
    }
  }
  return done;
}

/** Whether a record may delete the file at `path`: only its own folder,
 *  health-records/{petId}/{recordId}/. A record's storagePath is free text
 *  (a sitter who can add records writes it), so a path naming the pet's photo
 *  or another record's file is dropped from the record and left in Storage
 *  (review fl22 #1; HealthStore.recordOwnsFile in the app). */
export function recordOwnsFile(petId: string, recordId: string, path: string | undefined | null): path is string {
  if (!path || !petId || !recordId) return false;
  const folder = `health-records/${petId}/${recordId}/`;
  if (!path.startsWith(folder)) return false;
  const rest = path.slice(folder.length);
  return rest.length > 0 && !rest.split("/").some((seg) => seg === "" || seg === "." || seg === "..");
}

/** HealthStore.deleteRecord: the record first (a failed delete keeps its
 *  files), then each file in the record's own folder; a file that can't be
 *  removed is left behind, and a path outside the folder is never deleted */
export async function deleteRecordThenFiles(petId: string, recordId: string, files: { storagePath?: string }[], deleteRecord: () => Promise<unknown>, deleteFile: (path: string) => Promise<unknown>): Promise<number> {
  const paths = ownedRecordPaths(petId, recordId, files);
  await deleteRecord();
  let left = 0;
  for (const p of paths) {
    try { await deleteFile(p); } catch { left++; }
  }
  return left;
}

// ---------------- Firebase ----------------

type Who = { uid: string; isAnonymous: boolean };

/** Throws when a trial account can't add `paths` (ones that already hold a
 *  slot from a failed try aren't counted again; TrialPhotoSlots.checkRoom) */
export async function checkTrialRoom(db: Firestore, who: Who, paths: string[]): Promise<void> {
  if (!who.isAnonymous || !paths.length) return;
  const slots = collection(db, "trialPhotoSlots");
  const used = (await getCountFromServer(query(slots, where("uid", "==", who.uid)))).data().count;
  let held = 0;
  for (let i = 0; i < paths.length; i += 30) {
    held += (await getCountFromServer(query(slots, where("uid", "==", who.uid), where("path", "in", paths.slice(i, i + 30))))).data().count;
  }
  const adding = paths.length - held;
  if (adding > 0 && used + adding > TRIAL_FILE_LIMIT) throw new UploadRefused(trialLimitMessage(Math.max(TRIAL_FILE_LIMIT - used, 0)));
}

/** The trial slot for this file (TrialPhotoSlots.slot): the one naming it
 *  already, or the next free one; storage metadata naming it */
export async function trialMetadata(db: Firestore, who: Who, path: string): Promise<Record<string, string>> {
  if (!who.isAnonymous) return {};
  const slots = collection(db, "trialPhotoSlots");
  const mine = await getDocs(query(slots, where("uid", "==", who.uid), where("path", "==", path), limit(1)));
  const n = Number(mine.docs[0]?.id.split("_").pop());
  if (mine.docs.length && Number.isInteger(n)) return { trialSlot: String(n) };
  let slot = (await getCountFromServer(query(slots, where("uid", "==", who.uid)))).data().count;
  while (slot < TRIAL_FILE_LIMIT) {
    const slotRef = doc(db, "trialPhotoSlots", `${who.uid}_${slot}`);
    const claimed = await runTransaction(db, async (tx) => {
      if ((await tx.get(slotRef)).exists()) return false;
      tx.set(slotRef, { uid: who.uid, path, createdAt: serverTimestamp() });
      return true;
    });
    if (claimed) return { trialSlot: String(slot) };
    slot++;
  }
  throw new UploadRefused(trialLimitMessage(0));
}

export type PendingFile = { id: string; fileName: string; fileType: FileType; data: Blob };

/** One record file up to Storage, as HealthStore.uploadAttachment */
export async function uploadRecordFile(storage: FirebaseStorage, db: Firestore, who: Who, petId: string, recordId: string, f: PendingFile, now = new Date()): Promise<AttachmentDoc> {
  const path = attachmentPath(petId, recordId, f.id, f.fileName);
  const customMetadata = await trialMetadata(db, who, path);
  const fileRef = ref(storage, path);
  await uploadBytes(fileRef, f.data, { contentType: contentTypeFor(f.fileType), ...(Object.keys(customMetadata).length ? { customMetadata } : {}) });
  return attachmentDoc({ id: f.id, fileName: f.fileName, fileType: f.fileType, storagePath: path, bucket: fileRef.bucket, size: f.data.size }, now);
}

/** Every picked file up (or none: the ones that went up are removed again) */
export async function uploadRecordFiles(storage: FirebaseStorage, db: Firestore, who: Who, petId: string, recordId: string, files: PendingFile[]): Promise<AttachmentDoc[]> {
  if (!files.length) return [];
  requireOnline();
  await checkTrialRoom(db, who, files.map((f) => attachmentPath(petId, recordId, f.id, f.fileName)));
  return uploadAll(files, (f) => uploadRecordFile(storage, db, who, petId, recordId, f),
    (a) => deleteObject(ref(storage, a.storagePath)));
}

/** Adds uploaded files to a saved record's list (from its latest copy) */
export async function addToRecord(db: Firestore, petId: string, recordId: string, add: AttachmentDoc[]): Promise<void> {
  const recordRef = doc(db, `pets/${petId}/healthRecords/${recordId}`);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(recordRef);
    if (!snap.exists()) throw new UploadRefused("This record was deleted.");
    tx.update(recordRef, { attachments: attachmentsAfter(snap.data().attachments as AttachmentDoc[] | undefined, add) });
  });
}

/** Files added to a saved record: up, then on the record; if the record can't
 *  take them, they're removed again */
export async function attachToRecord(storage: FirebaseStorage, db: Firestore, who: Who, petId: string, recordId: string, files: PendingFile[]): Promise<void> {
  const added = await uploadRecordFiles(storage, db, who, petId, recordId, files);
  try {
    await addToRecord(db, petId, recordId, added);
  } catch (e) {
    for (const a of added) await deleteObject(ref(storage, a.storagePath)).catch(() => {});
    throw e;
  }
}

/** Takes one file off a record, then deletes it (as EditHealthRecordView: the
 *  record first, so it never points at a missing file) */
export async function removeFromRecord(storage: FirebaseStorage, db: Firestore, petId: string, recordId: string, attachmentId: string): Promise<void> {
  requireOnline();
  const recordRef = doc(db, `pets/${petId}/healthRecords/${recordId}`);
  const removed = await runTransaction(db, async (tx) => {
    const snap = await tx.get(recordRef);
    if (!snap.exists()) return null;
    const list = (snap.data().attachments || []) as AttachmentDoc[];
    const gone = list.find((a) => a.id === attachmentId) || null;
    if (gone) tx.update(recordRef, { attachments: attachmentsAfter(list, [], [attachmentId]) });
    return gone;
  });
  if (removed && recordOwnsFile(petId, recordId, removed.storagePath)) await deleteObject(ref(storage, removed.storagePath)).catch(() => {});
}

/** The files a record may delete when it goes: paths in its own folder only
 *  (recordOwnsFile); any other path is left in Storage */
export function ownedRecordPaths(petId: string, recordId: string, files: { storagePath?: string }[]): string[] {
  return files.map((f) => f.storagePath).filter((p): p is string => recordOwnsFile(petId, recordId, p));
}

/** Deletes a record and its files (HealthStore.deleteRecord). Returns how many
 *  files couldn't be removed. Only files in the record's own folder are deleted. */
export async function deleteRecordWithFiles(storage: FirebaseStorage, db: Firestore, petId: string, recordId: string, files: { storagePath?: string }[]): Promise<number> {
  if (ownedRecordPaths(petId, recordId, files).length) requireOnline();
  return deleteRecordThenFiles(petId, recordId, files, () => deleteDoc(doc(db, `pets/${petId}/healthRecords/${recordId}`)),
    (p) => deleteObject(ref(storage, p)));
}

/** The pet's photo: profile.jpg up, then the pet points at it */
export async function setPetPhoto(storage: FirebaseStorage, db: Firestore, petId: string, jpeg: Blob): Promise<void> {
  requireOnline();
  if (jpeg.size >= PET_PHOTO_RULE_MAX_BYTES) throw new UploadRefused(NOT_A_PHOTO);
  const photoRef = ref(storage, petPhotoPath(petId));
  await uploadBytes(photoRef, jpeg, { contentType: "image/jpeg" });
  await updateDoc(doc(db, "pets", petId), petPhotoFields(photoRef.bucket, petId));
}

// ---------------- In the browser ----------------

async function decode(file: Blob): Promise<ImageBitmap> {
  try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* older browsers: no options */ }
  try { return await createImageBitmap(file); } catch { /* Safari reads more formats (HEIC) through <img> */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await createImageBitmap(img);
  } catch {
    throw new UploadRefused(NOT_A_PHOTO);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function encoder(image: ImageBitmap): Encode {
  return (width, height, quality) => new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const g = canvas.getContext("2d");
    if (!g) return reject(new UploadRefused(NOT_A_PHOTO));
    g.fillStyle = "#fff"; // a see-through PNG would turn black as a JPEG
    g.fillRect(0, 0, width, height);
    g.drawImage(image, 0, 0, width, height);
    canvas.toBlob((b) => (b ? resolve(b) : reject(new UploadRefused(NOT_A_PHOTO))), "image/jpeg", quality);
  });
}

/** A record photo as the app saves one: longest side 2048, JPEG 0.8 */
export async function recordPhotoJpeg(file: Blob): Promise<Blob> {
  const image = await decode(file);
  try {
    const size = fitWithin(image.width, image.height, RECORD_PHOTO.maxSide);
    return await encoder(image)(size.width, size.height, RECORD_PHOTO.quality);
  } finally { image.close(); }
}

/** The pet's photo as the app saves one: JPEG of 200 KB at most */
export async function petPhotoJpeg(file: Blob): Promise<Blob> {
  const image = await decode(file);
  try {
    return await compressPetPhoto(image.width, image.height, encoder(image));
  } finally { image.close(); }
}

/** A picked file, checked and ready to upload (photos re-encoded as JPEG) */
export async function prepareFile(file: File, now = new Date()): Promise<PendingFile> {
  const kind = pickedKind(file);
  if (!kind) throw new UploadRefused(NOT_A_FILE_WE_TAKE);
  if (kind === "pdf") {
    const problem = pdfProblem(new Uint8Array(await file.slice(0, 16).arrayBuffer()), file.size);
    if (problem) throw new UploadRefused(problem);
    return { id: newId(), fileName: file.name || "Document.pdf", fileType: "pdf", data: file };
  }
  return { id: newId(), fileName: photoFileName(now), fileType: "image", data: await recordPhotoJpeg(file) };
}
