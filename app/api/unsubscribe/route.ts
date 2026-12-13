import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getFirebaseAdmin } from "@/lib/firebase-admin";
import { logError } from "@/lib/logSafe";

// POST only: from the button on /unsubscribe (form post) or from a mail app's
// one-click unsubscribe (RFC 8058, email + token in the query string).
// GET is deliberately not supported, so link scanners can't unsubscribe people.

async function unsubscribe(email: string, token: string): Promise<boolean> {
  if (!token || token.length < 20) return false;
  const { db } = getFirebaseAdmin();
  let ref;
  if (email) {
    // Links sent before 2026-11-18 carry the email too
    ref = db.collection("waitlist").doc(email.toLowerCase().trim());
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.unsubscribeToken !== token) return false;
  } else {
    const found = await db.collection("waitlist").where("unsubscribeToken", "==", token).limit(1).get();
    if (found.empty) return false;
    ref = found.docs[0].ref;
  }
  await ref.update({ unsubscribed: true, unsubscribedAt: FieldValue.serverTimestamp() });
  return true;
}

// Alert emails to people without the iPhone app (list 75 #12, functions/src/alerts.js):
// `a` is a random token the server saved in emailUnsubscribes/{token} with the account
// and which switch it turns off. Only these two switches, whatever the document says.
const ALERT_SWITCHES = new Set(["alertEmails", "sitterUpdateEmails"]);

async function unsubscribeAlerts(token: string): Promise<"alertEmails" | "sitterUpdateEmails" | null> {
  if (!token || token.length < 20 || token.length > 100 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const { db } = getFirebaseAdmin();
  const snap = await db.collection("emailUnsubscribes").doc(token).get();
  const uid = snap.get("uid"), field = snap.get("field");
  if (!snap.exists || typeof uid !== "string" || !uid || uid.includes("/") || !ALERT_SWITCHES.has(field)) return null;
  const user = db.collection("users").doc(uid);
  // Not for an account that's gone (set would make a new profile)
  if (!(await user.get()).exists) return null;
  await user.update({ [field]: false });
  return field;
}

export async function POST(req: NextRequest) {
  let email = req.nextUrl.searchParams.get("e") ?? "";
  let token = req.nextUrl.searchParams.get("t") ?? "";
  let alertToken = req.nextUrl.searchParams.get("a") ?? "";
  let fromOurPage = false;

  if ((req.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded")) {
    const form = await req.formData();
    fromOurPage = form.get("source") === "page";
    email = String(form.get("e") ?? email);
    token = String(form.get("t") ?? token);
    alertToken = String(form.get("a") ?? alertToken);
  }

  if (alertToken) {
    let field: string | null = null;
    try {
      field = await unsubscribeAlerts(alertToken);
    } catch (err) {
      logError("Alert unsubscribe error", err);
    }
    if (fromOurPage) {
      const status = field === "sitterUpdateEmails" ? "sitter" : field ? "alerts" : "invalid";
      return NextResponse.redirect(new URL(`/unsubscribe?status=${status}`, req.url), 303);
    }
    return NextResponse.json({ ok: !!field }, { status: field ? 200 : 400 });
  }

  let ok = false;
  try {
    ok = await unsubscribe(email, token);
  } catch (err) {
    logError("Unsubscribe error", err);
  }

  // Button on /unsubscribe → show the result page. Mail-app one-click → plain status.
  if (fromOurPage) {
    return NextResponse.redirect(new URL(`/unsubscribe?status=${ok ? "done" : "invalid"}`, req.url), 303);
  }
  return NextResponse.json({ ok }, { status: ok ? 200 : 400 });
}
