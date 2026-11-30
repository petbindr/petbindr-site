// Checks for app/app/attachments.ts (health-record files open on petbindr.com
// only as images or PDFs, never as a page; review 2026-12-01 #1).
// Run: node scripts/attachments-test.mts
import { safeKind, downloadName, asImage } from "../app/app/attachments.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const bytes = (s: string | number[]) => typeof s === "string" ? new TextEncoder().encode(s) : new Uint8Array(s);
const opensAs = (b: Uint8Array) => { const k = safeKind(b); return k.open ? k.type : "download"; };

check("PDF opens as a PDF", opensAs(bytes("%PDF-1.7\n%...")) === "application/pdf");
check("JPEG opens as an image", opensAs(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])) === "image/jpeg");
check("PNG opens as an image", opensAs(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])) === "image/png");
check("GIF opens as an image", opensAs(bytes("GIF89a....")) === "image/gif");
check("WebP opens as an image", opensAs(bytes("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ")) === "image/webp");
check("HEIC opens as an image", opensAs(bytes("\u0000\u0000\u0000\u0018ftypheic\u0000\u0000")) === "image/heic");
check("HTML is downloaded", opensAs(bytes("<!doctype html><script>alert(1)</script>")) === "download");
check("SVG is downloaded", opensAs(bytes('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">')) === "download");
check("SVG with an XML header is downloaded", opensAs(bytes('<?xml version="1.0"?><svg>')) === "download");
check("HTML with a PDF-ish name but HTML bytes is downloaded", opensAs(bytes(" %PDF-<html>")) === "download");
check("an MP4 (ftyp, not HEIF) is downloaded", opensAs(bytes("\u0000\u0000\u0000\u0018ftypisom")) === "download");
check("an empty file is downloaded", opensAs(new Uint8Array(0)) === "download");
check("a 3-byte file can't read past its end", opensAs(bytes("%PD")) === "download");
check("download name keeps a plain name", downloadName("lab results.pdf") === "lab results.pdf");
check("download name drops path parts", !downloadName("../../x/y.html").includes("/"));
check("download name for nothing", downloadName(undefined) === "file" && downloadName("  ") === "file");
check("asImage gives a fixed image type", asImage(new Blob(["<svg/>"], { type: "image/svg+xml" })).type === "image/jpeg");

console.log(`${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
