// Its own file so VisitReports can use it without loading the pet page (list 75 #5)
/** The file path inside the bucket from what the app saved: gs://bucket/path,
 *  or an older download link https://firebasestorage.googleapis.com[:443]/v0/b/bucket/o/<path>.
 *  (The Storage SDK refuses links with :443, so the path is read here.) */
export function storagePath(saved?: string): string | null {
  if (!saved) return null;
  try {
    const u = new URL(saved);
    if (u.protocol === "gs:") return decodeURIComponent(u.pathname.replace(/^\//, "")) || null;
    if (u.protocol !== "https:" || u.hostname !== "firebasestorage.googleapis.com") return null;
    const m = u.pathname.match(/^\/v0\/b\/[^/]+\/o\/(.+)$/);
    return m ? decodeURIComponent(m[1]) : null;
  } catch { return null; }
}
