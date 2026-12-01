"use client";

// Health-record files on petbindr.com/app: opening them (everyone who can see
// the record), and for owners and co-owners adding photos and PDFs and taking
// one off (Fresh list 22 #9; written as the app writes them, uploads.ts).
import { useRef, useState } from "react";
import { getBlob, ref } from "firebase/storage";
import { downloadName, safeKind } from "./attachments";
import { firebase } from "./firebase";
import type { Attachment } from "./health";
import { attachToRecord, prepareFile, removeFromRecord, requireOnline, uploadErrorMessage, type PendingFile } from "./uploads";

const ACCEPT = "image/*,application/pdf,.pdf";

/** Attached files (vaccine certificates, invoices, lab PDFs): opened through
 *  Storage, so the storage rules decide who can see them. With `edit` (owners
 *  and co-owners), files can be added and taken off. `noAdd`: taken off only,
 *  in a form whose own PickFiles adds them on Save (it showed two add buttons). */
export function Files({ files, edit, noAdd }: { files?: Attachment[]; edit?: { petId: string; recordId: string; label: string }; noAdd?: boolean }) {
  const [opening, setOpening] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const list = (files || []).filter((f) => f.storagePath);
  if (!list.length && !edit) return null;

  async function open(f: Attachment) {
    // Open the tab now (pop-up blockers allow it only straight from the tap), then fill it
    const win = window.open("", "_blank");
    setOpening(f.storagePath!);
    setError(null);
    try {
      const { storage } = firebase();
      const stored = await getBlob(ref(storage, f.storagePath!));
      // Never opened with the type it was stored with: a blob: URL is a
      // petbindr.com page, so an HTML or SVG file would run here and could
      // read the sign-in (review 2026-12-01 #1). Images and PDFs open with a
      // type taken from their first bytes; anything else is downloaded.
      const kind = safeKind(new Uint8Array(await stored.slice(0, 16).arrayBuffer()));
      const url = URL.createObjectURL(new Blob([stored], { type: kind.open ? kind.type : "application/octet-stream" }));
      if (kind.open) {
        if (win) win.location.href = url; else window.location.href = url;
      } else {
        win?.close();
        const a = document.createElement("a");
        a.href = url;
        a.download = downloadName(f.fileName);
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      // Let it go once the new tab has it (each opened file stayed in memory)
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      win?.close();
      setError("Couldn't open it. Try again.");
    } finally {
      setOpening(null);
    }
  }

  async function add(picked: FileList | null) {
    if (!edit || !picked?.length) return;
    const user = firebase().auth.currentUser;
    if (!user) return;
    setBusy("add"); setError(null);
    try {
      requireOnline();
      const ready: PendingFile[] = [];
      for (const f of Array.from(picked)) ready.push(await prepareFile(f));
      const { storage, db } = firebase();
      await attachToRecord(storage, db, user, edit.petId, edit.recordId, ready);
    } catch (e) {
      setError(uploadErrorMessage(e));
    } finally {
      setBusy(null);
      if (picker.current) picker.current.value = "";
    }
  }

  async function remove(f: Attachment) {
    if (!edit || !f.id) return;
    if (!window.confirm(`Remove ${f.fileName || "this file"} from ${edit.label}? This can't be undone.`)) return;
    setBusy(f.id); setError(null);
    try {
      const { storage, db } = firebase();
      await removeFromRecord(storage, db, edit.petId, edit.recordId, f.id);
    } catch (e) {
      setError(uploadErrorMessage(e).replace("upload", "remove"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1" style={{ fontSize: "14px" }}>
      {/* Spoken: the button's own words change to "Uploading…" / "Removing…", which a screen reader doesn't announce */}
      <span className="sr-only" role="status">{busy === "add" ? "Uploading" : busy ? "Removing" : opening ? "Opening" : ""}</span>
      {list.map((f) => (
        <span key={f.storagePath} className="inline-flex items-center gap-2">
          <button className="underline text-(--bindr-navy)" onClick={() => open(f)} disabled={!!opening}>
            {opening === f.storagePath ? "Opening…" : <><span aria-hidden="true">📎 </span>{f.fileName || "File"}</>}
          </button>
          {edit && f.id && (
            <button className="underline text-(--slate-gray)" onClick={() => remove(f)} disabled={!!busy}
              aria-label={`Remove ${f.fileName || "file"}`}>
              {busy === f.id ? "Removing…" : "Remove"}
            </button>
          )}
        </span>
      ))}
      {edit && !noAdd && (
        <>
          <input ref={picker} type="file" accept={ACCEPT} multiple hidden onChange={(e) => add(e.target.files)}
            aria-label={`Add photos or PDFs to ${edit.label}`} />
          <button className="underline text-(--bindr-navy)" onClick={() => picker.current?.click()} disabled={!!busy}>
            {busy === "add" ? "Uploading…" : "+ Add a photo or PDF"}
          </button>
        </>
      )}
      {error && <span role="alert" style={{ color: "var(--error-red)" }}>{error}</span>}
    </div>
  );
}

/** Photos and PDFs picked in a form before its record is saved (new or
 *  existing): checked and photos made into JPEGs on pick, uploaded on Save */
export function PickFiles({ files, onChange, disabled }: { files: PendingFile[]; onChange: (f: PendingFile[]) => void; disabled?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  async function pick(list: FileList | null) {
    if (!list?.length) return;
    setError(null); setReading(true);
    const ready: PendingFile[] = [];
    for (const f of Array.from(list)) {
      try { ready.push(await prepareFile(f)); } catch (e) { setError(uploadErrorMessage(e)); }
    }
    onChange([...files, ...ready]);
    setReading(false);
    if (picker.current) picker.current.value = "";
  }
  return (
    <div className="font-inter" style={{ fontSize: "15px" }}>
      <input ref={picker} type="file" accept={ACCEPT} multiple hidden onChange={(e) => pick(e.target.files)} aria-label="Attach photos or PDFs" />
      {files.length > 0 && (
        <ul className="mb-1">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-3">
              <span className="text-(--charcoal)"><span aria-hidden="true">📎 </span>{f.fileName}</span>
              <button type="button" className="underline text-(--slate-gray)" disabled={disabled}
                onClick={() => onChange(files.filter((x) => x.id !== f.id))} aria-label={`Don't attach ${f.fileName}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="underline text-(--bindr-navy)" onClick={() => picker.current?.click()} disabled={disabled || reading}>
        {reading ? "Getting it ready…" : "+ Attach photos or PDFs"}
      </button>
      {error && <p role="alert" style={{ fontSize: "14px", color: "var(--error-red)" }}>{error}</p>}
    </div>
  );
}
