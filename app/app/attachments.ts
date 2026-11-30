// Opening stored files on petbindr.com without letting them run (review
// 2026-12-01 #1). A `blob:` URL has the site's own origin, so a file opened
// from one runs as a petbindr.com page if the browser treats it as HTML or SVG,
// and its script can read the viewer's Firebase sign-in. The type saved with a
// file in Storage is whatever the uploader said (and older files were
// accepted with any type), so it isn't trusted: the type comes from the file's
// first bytes, and only formats that can't run script are opened in the tab.
// Everything else is downloaded instead (a download never runs on this origin).

export type SafeKind = { open: true; type: string } | { open: false };

const startsWith = (b: Uint8Array, sig: number[], at = 0) =>
  b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** The safe type to open `head` (the file's first bytes) with, or a download */
export function safeKind(head: Uint8Array): SafeKind {
  if (startsWith(head, ascii("%PDF-"))) return { open: true, type: "application/pdf" };
  if (startsWith(head, [0xff, 0xd8, 0xff])) return { open: true, type: "image/jpeg" };
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { open: true, type: "image/png" };
  if (startsWith(head, ascii("GIF87a")) || startsWith(head, ascii("GIF89a"))) return { open: true, type: "image/gif" };
  if (startsWith(head, ascii("RIFF")) && startsWith(head, ascii("WEBP"), 8)) return { open: true, type: "image/webp" };
  // HEIC/HEIF (iPhone photos): "ftyp" box with a HEIF brand
  if (startsWith(head, ascii("ftyp"), 4)) {
    const brand = String.fromCharCode(...head.slice(8, 12));
    if (["heic", "heix", "hevc", "heif", "mif1", "msf1"].includes(brand)) return { open: true, type: "image/heic" };
  }
  return { open: false };
}

/** A download name with nothing that could make it a different kind of file
 *  on the person's computer beyond what it says */
export function downloadName(name: string | undefined): string {
  const clean = (name || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  return clean || "file";
}

/** Raster images shown in an <img> on this site (pet photo, visit report
 *  photos): wrapped with a fixed image type so "Open image in new tab" on the
 *  blob can't show it as a page either */
export function asImage(blob: Blob): Blob {
  return new Blob([blob], { type: "image/jpeg" });
}
