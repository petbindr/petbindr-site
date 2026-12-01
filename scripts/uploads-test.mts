// Checks for app/app/uploads.ts (pet photos and health-record files from
// petbindr.com/app, written as the iPhone app writes them; Fresh list 22 #9).
// Run: node scripts/uploads-test.mts
import {
  fitWithin, compressPetPhoto, attachmentPath, attachmentDoc, attachmentsAfter, pickedKind, pdfProblem,
  petPhotoPath, petPhotoFields, storedLocation, photoFileName, contentTypeFor, requireOnline, uploadAll,
  deleteRecordThenFiles, recordOwnsFile, ownedRecordPaths, uploadErrorMessage, trialLimitMessage, UploadRefused, newId,
  RECORD_PHOTO, PET_PHOTO_MAX_BYTES, RECORD_FILE_MAX_BYTES, MAX_ATTACHMENTS, OFFLINE_MESSAGE, NOT_A_FILE_WE_TAKE, PDF_TOO_BIG, UPLOAD_FAILED,
} from "../app/app/uploads.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const throws = (fn: () => unknown, msg?: string) => { try { fn(); return false; } catch (e) { return !msg || (e as Error).message === msg; } };

// Record photos: ImageUpload.jpegData (2048, 0.8)
check("record photos: longest side 2048 at JPEG 0.8", RECORD_PHOTO.maxSide === 2048 && RECORD_PHOTO.quality === 0.8);
check("a small photo keeps its size", JSON.stringify(fitWithin(1200, 900, 2048)) === JSON.stringify({ width: 1200, height: 900 }));
check("a 4032x3024 photo becomes 2048x1536", JSON.stringify(fitWithin(4032, 3024, 2048)) === JSON.stringify({ width: 2048, height: 1536 }));
check("a tall photo fits by its height", JSON.stringify(fitWithin(3024, 4032, 2048)) === JSON.stringify({ width: 1536, height: 2048 }));
check("exactly 2048 isn't resized", fitWithin(2048, 100, 2048).width === 2048);

// Pet photo: EditPetView.compressImage(maxSizeKB: 200)
{
  const tries: string[] = [];
  // Size falls with quality: under 200 KB at 0.6
  const enc = async (w: number, h: number, q: number) => { tries.push(`${w}x${h}@${q}`); return new Blob([new Uint8Array(q > 0.6 ? 300_000 : 150_000)]); };
  const out = await compressPetPhoto(4000, 3000, enc);
  check("pet photo: 1.0, then 0.1 lower each try until under 200 KB",
    tries.join(",") === "4000x3000@1,4000x3000@0.9,4000x3000@0.8,4000x3000@0.7,4000x3000@0.6");
  check("pet photo: the first one under the cap is kept", out.size === 150_000);
}
{
  const tries: string[] = [];
  const enc = async (w: number, h: number, q: number) => { tries.push(`${w}x${h}@${q}`); return new Blob([new Uint8Array(w > 2000 ? 819_200 : 100_000)]); };
  const out = await compressPetPhoto(4000, 3000, enc);
  check("pet photo: tries down to 0.1 (10 tries)", tries.length === 11 && tries[9] === "4000x3000@0.1");
  // still 800 KB at 0.1 → scale √(200/800) = 0.5 at 0.7
  check("pet photo: still too big → shrunk by √(200 KB / size) at 0.7", tries[10] === "2000x1500@0.7" && out.size === 100_000);
}
check("pet photo cap is 200 KB", PET_PHOTO_MAX_BYTES === 204_800);

// Paths and documents
check("pet photo path is the app's", petPhotoPath("rex") === "pet-photos/rex/profile.jpg");
check("stored location is gs://bucket/path", storedLocation("b.appspot.com", "pet-photos/rex/profile.jpg") === "gs://b.appspot.com/pet-photos/rex/profile.jpg");
{
  const f = petPhotoFields("bkt", "rex") as Record<string, unknown>;
  check("pet photo fields: photoURL set, old photoData removed",
    f.photoURL === "gs://bkt/pet-photos/rex/profile.jpg" && !!f.photoData && (f.photoData as { constructor: { name: string } }).constructor.name.includes("Delete"));
}
check("attachment path as HealthStore.attachmentPath (spaces as _)",
  attachmentPath("rex", "R1", "A1", "lab results 2026.pdf") === "health-records/rex/R1/A1_lab_results_2026.pdf");
check("a slash in a name can't make another folder", attachmentPath("rex", "R1", "A1", "a/b.pdf") === "health-records/rex/R1/A1_a_b.pdf");
check("photo names as the app's", photoFileName(new Date(1764547200123)) === "photo_1764547200123.jpg");
check("ids are uppercase UUIDs like Swift's", /^[0-9A-F-]{36}$/.test(newId()));
check("content types: photos JPEG, PDFs PDF", contentTypeFor("image") === "image/jpeg" && contentTypeFor("pdf") === "application/pdf");
{
  const now = new Date(2026, 11, 1, 9);
  const a = attachmentDoc({ id: "A1", fileName: "x.pdf", fileType: "pdf", storagePath: "health-records/rex/R1/A1_x.pdf", bucket: "bkt", size: 1234 }, now);
  check("attachment has the app's fields", Object.keys(a).sort().join(",") === "downloadURL,fileName,fileSizeBytes,fileType,id,storagePath,uploadedAt");
  check("attachment downloadURL is the gs:// location", a.downloadURL === "gs://bkt/health-records/rex/R1/A1_x.pdf");
  check("attachment uploadedAt is a Timestamp", a.uploadedAt.toDate().getTime() === now.getTime() && a.fileSizeBytes === 1234);
}

// The record's list
{
  const cur = [{ id: "a" }, { id: "b" }];
  check("adding keeps the others (one added elsewhere stays)", attachmentsAfter(cur, [{ id: "c" }]).map((x) => x.id).join() === "a,b,c");
  check("removing one leaves the rest", attachmentsAfter(cur, [], ["a"]).map((x) => x.id).join() === "b");
  check("an add tried again isn't listed twice", attachmentsAfter(cur, [{ id: "b" }]).length === 2);
  check("no list yet", attachmentsAfter(undefined, [{ id: "x" }]).length === 1);
  const full = Array.from({ length: MAX_ATTACHMENTS }, (_, i) => ({ id: `f${i}` }));
  check("over 50 on a record is refused (the rules' cap)", throws(() => attachmentsAfter(full, [{ id: "z" }])));
}

// What can be picked
check("a JPEG is a photo", pickedKind({ type: "image/jpeg", name: "a.jpg" }) === "image");
check("a HEIC is a photo", pickedKind({ type: "image/heic", name: "a.heic" }) === "image");
check("a PDF is a PDF", pickedKind({ type: "application/pdf", name: "a.pdf" }) === "pdf");
check("a PDF with no type, by its name", pickedKind({ type: "", name: "Scan.PDF" }) === "pdf");
check("SVG is refused", pickedKind({ type: "image/svg+xml", name: "a.svg" }) === null);
check("HTML is refused", pickedKind({ type: "text/html", name: "a.html" }) === null);
check("a Word file is refused", pickedKind({ type: "application/msword", name: "a.doc" }) === null);
const pdfHead = new TextEncoder().encode("%PDF-1.7\n");
check("a real PDF under 25 MB passes", pdfProblem(pdfHead, 1000) === null);
check("a PDF of 25 MB is refused (rules: under 25 MB)", pdfProblem(pdfHead, RECORD_FILE_MAX_BYTES) === PDF_TOO_BIG);
check("HTML named .pdf is refused", pdfProblem(new TextEncoder().encode("<html><script>"), 10) === NOT_A_FILE_WE_TAKE);

// Offline: refused, not queued
check("offline is refused with the message", throws(() => requireOnline(false), OFFLINE_MESSAGE));
check("online passes", !throws(() => requireOnline(true)));
check("the offline message is shown as is", uploadErrorMessage(new UploadRefused(OFFLINE_MESSAGE)) === OFFLINE_MESSAGE);
check("other errors: the general message", uploadErrorMessage(new Error("storage/unknown")) === UPLOAD_FAILED);
check("trial limit message says how many are left", trialLimitMessage(3).includes("3 left") && trialLimitMessage(0).includes("used them all"));

// Upload all or none
{
  const removed: string[] = [];
  let threw = false;
  try {
    await uploadAll(["a", "b", "c"], async (p) => { if (p === "c") throw new Error("x"); return p; }, async (a) => { removed.push(a); });
  } catch { threw = true; }
  check("a failed upload removes the ones already up", threw && removed.join() === "a,b");
  const all = await uploadAll(["a", "b"], async (p) => p.toUpperCase(), async () => {});
  check("all up: each one returned", all.join() === "A,B");
}

// Delete a record with files (HealthStore.deleteRecord)
{
  const own = (n: string) => ({ storagePath: `health-records/pet1/rec1/${n}` });
  const order: string[] = [];
  const left = await deleteRecordThenFiles("pet1", "rec1", [own("f1"), own("f2")], async () => { order.push("record"); },
    async (p) => { order.push(p.split("/").pop()!); if (p.endsWith("f2")) throw new Error("gone"); });
  check("record first, then each file", order.join() === "record,f1,f2");
  check("a file that can't be removed is counted, not an error", left === 1);
  const order2: string[] = [];
  let threw = false;
  try { await deleteRecordThenFiles("pet1", "rec1", [own("f1")], async () => { throw new Error("denied"); }, async (p) => { order2.push(p); }); } catch { threw = true; }
  check("a failed record delete keeps its files", threw && order2.length === 0);
}

// Only the record's own folder is deleted (review fl22 #1: a sitter-made record
// can name any path; deleting it must not delete the pet's photo or other files)
{
  const planted = [
    "pet-photos/pet1/profile.jpg",
    "health-records/pet1/other-rec/a_x.pdf",
    "health-records/pet1/rec1",
    "health-records/pet1/rec1/",
    "health-records/pet1/rec1/../other-rec/a_x.pdf",
    "health-records/pet1/rec1//a.jpg",
    "health-records/pet2/rec1/a.jpg",
    "diary-photos/pet1/e1/photo_0.jpg",
    "profile-photos/owner1/profile.jpg",
    "health-records/pet1/rec10/a.jpg",
  ];
  for (const p of planted) check(`not the record's file: ${p}`, !recordOwnsFile("pet1", "rec1", p));
  check("the record's own file", recordOwnsFile("pet1", "rec1", "health-records/pet1/rec1/abc_shot.jpg"));
  check("no path, no file", !recordOwnsFile("pet1", "rec1", undefined) && !recordOwnsFile("pet1", "rec1", ""));
  check("no IDs, no file", !recordOwnsFile("", "", "health-records///a.jpg"));
  const deleted: string[] = [];
  let recordGone = false;
  const left = await deleteRecordThenFiles("pet1", "rec1",
    [{ storagePath: "pet-photos/pet1/profile.jpg" }, { storagePath: "health-records/pet1/rec1/abc_x.pdf" }, { storagePath: "health-records/pet1/other/def_y.jpg" }, {}],
    async () => { recordGone = true; }, async (p) => { deleted.push(p); });
  check("a planted pet-photos path isn't deleted; the record's own file is", recordGone && left === 0 && deleted.join() === "health-records/pet1/rec1/abc_x.pdf");
  check("ownedRecordPaths keeps only the folder's files",
    ownedRecordPaths("pet1", "rec1", [{ storagePath: "pet-photos/pet1/profile.jpg" }, { storagePath: "health-records/pet1/rec1/z" }]).join() === "health-records/pet1/rec1/z");
}

console.log(`${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
