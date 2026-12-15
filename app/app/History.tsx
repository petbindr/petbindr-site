"use client";

// Dose and feeding history on a pet's page (list 75 #8): read only, a day at a time,
// for owners and co-owners. Reads the last 8 days first (the app's recent window), then
// a week more each time "Show Earlier Days" is tapped, up to 90 days (the app's Medication
// History). Each page is one read of dose logs and one of meal logs, from the server: a
// copy kept in this browser may be missing days, and a missing log would read "Missed".
// What it shows is decided in history.ts.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusOnOpen } from "./focusOnOpen";
import {
  collection, deleteField, doc, getDoc, getDocsFromServer, limit, orderBy, query, Timestamp, updateDoc, where,
  type QueryConstraint,
} from "firebase/firestore";
import { firebase } from "./firebase";
import * as T from "./today";
import { type FeedingLog, type FeedingSchedule, type MedicationLog, type MedicationSchedule } from "./today";
import {
  buildHistory, coveredFrom, noteKeepingLinkCredit, oldestDay, pageStart, PAGE_LIMIT,
  type HistoryRow,
} from "./logHistory";
import { glucoseText, glucoseUnitFor, parseGlucose, unitLabel, type GlucoseUnit } from "../s/glucose";
import { NOT_SENT_YET, notSaved, sendOrQueue } from "./saving";

type Props = {
  petId: string; petName: string; timeZone?: string;
  medications: MedicationSchedule[]; feeding: FeedingSchedule;
  /** Owners and co-owners: add or change a dose's note and glucose reading (the app's Medication History) */
  canEdit: boolean;
};

export default function History({ petId, petName, timeZone, medications, feeding, canEdit }: Props) {
  const { db } = firebase();
  const tz = T.validZone(timeZone);
  const [medLogs, setMedLogs] = useState<Map<string, MedicationLog>>(new Map());
  const [mealLogs, setMealLogs] = useState<Map<string, FeedingLog>>(new Map());
  const [loadedFrom, setLoadedFrom] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [show, setShow] = useState<"all" | "medication" | "feeding">("all");
  // When it was read: rows are judged at this moment (a tab left open doesn't turn a dose missed later)
  const [readAt, setReadAt] = useState(() => new Date());
  const unit = useMemo<GlucoseUnit>(() => glucoseUnitFor(null, typeof navigator === "undefined" ? undefined : navigator.language), []);

  const loadPage = useCallback(async (before: Date | null) => {
    setLoading(true);
    setFailed(false);
    const now = before ? readAt : new Date();
    if (!before) setReadAt(now);
    const from = pageStart(T, now, before, tz);
    // A day before it too: a dose due just after midnight may have been given the evening before
    const buffer = Timestamp.fromDate(new Date(from.getTime() - 86400000));
    const page = (field: "actualTime" | "date", path: string) => {
      const range: QueryConstraint[] = [where(field, ">=", buffer)];
      if (before) range.push(where(field, "<", Timestamp.fromDate(before)));
      return getDocsFromServer(query(collection(db, `pets/${petId}/${path}`), ...range, orderBy(field, "desc"), limit(PAGE_LIMIT)));
    };
    try {
      const [meds, meals] = await Promise.all([page("actualTime", "medicationLogs"), page("date", "feedingLogs")]);
      const oldestOf = (docs: { data(): Record<string, unknown> }[], field: string) =>
        docs.length ? T.toDate(docs[docs.length - 1].data()[field] as T.Stamp) : null;
      // A full answer may stop partway through a day: only the days after its oldest log count as read
      const covered = [coveredFrom(T, from, meds.size, oldestOf(meds.docs, "actualTime"), tz), coveredFrom(T, from, meals.size, oldestOf(meals.docs, "date"), tz)]
        .reduce((a, b) => (a.getTime() > b.getTime() ? a : b));
      setMedLogs((m) => {
        const next = before ? new Map(m) : new Map<string, MedicationLog>();
        meds.docs.forEach((d) => next.set(d.id, { ...(d.data() as MedicationLog), id: d.id }));
        return next;
      });
      setMealLogs((m) => {
        const next = before ? new Map(m) : new Map<string, FeedingLog>();
        meals.docs.forEach((d) => next.set(d.id, { ...(d.data() as FeedingLog), id: d.id }));
        return next;
      });
      setLoadedFrom(covered);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [db, petId, tz, readAt]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadPage(null); }, [db, petId]);

  // Names for who gave a dose (the log keeps only the user's ID; publicProfiles has the name)
  const uids = [...new Set([...medLogs.values()].flatMap((l) => [l.ownerId || "", l.changedBy || ""])
    .filter((u) => u && !u.startsWith("link:")))];
  useEffect(() => {
    for (const uid of uids) {
      if (names[uid]) continue;
      getDoc(doc(db, "publicProfiles", uid))
        .then((d) => setNames((n) => ({ ...n, [uid]: (d.exists() && (d.data().displayName as string)) || "Someone" })))
        .catch(() => setNames((n) => ({ ...n, [uid]: "Someone" })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uids.join(",")]);

  const days = useMemo(() => loadedFrom ? buildHistory(T, {
    petId, petName, timeZone: tz, feeding, medications, names, loadedFrom, now: readAt,
    feedingLogs: [...mealLogs.values()], medicationLogs: [...medLogs.values()],
  }) : [], [petId, petName, tz, feeding, medications, names, loadedFrom, readAt, mealLogs, medLogs]);

  const readings = [...medLogs.values()].filter((l) => typeof l.glucose === "number")
    .map((l) => ({ at: T.toDate(l.actualTime), mg: l.glucose as number })).filter((r): r is { at: Date; mg: number } => !!r.at)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const atOldest = !!loadedFrom && loadedFrom.getTime() <= oldestDay(T, readAt, tz).getTime();

  function patchLog(id: string, patch: Partial<MedicationLog>) {
    setMedLogs((m) => { const next = new Map(m); const l = next.get(id); if (l) next.set(id, { ...l, ...patch }); return next; });
  }

  return (
    <div className="space-y-3 font-inter">
      <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>
        Every meal and dose that was due, and who did it when. Times are {petName}&apos;s home time.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {(["all", "medication", "feeding"] as const).map((k) => (
          <button key={k} className="btn-ghost" aria-pressed={show === k}
            style={{ padding: "6px 14px", fontSize: "15px", ...(show === k ? { background: "var(--navy-fill)", color: "white" } : {}) }}
            onClick={() => setShow(k)}>
            {k === "all" ? "All" : k === "medication" ? "Doses" : "Meals"}
          </button>
        ))}
      </div>
      {readings.length > 0 && show !== "feeding" && (
        <p className="text-(--charcoal)" style={{ fontSize: "15px" }}>
          🩸 Blood glucose: {readings.length} {readings.length === 1 ? "reading" : "readings"}
          {readings.length > 1 && <>, from {glucoseText(Math.min(...readings.map((r) => r.mg)), unit)} to {glucoseText(Math.max(...readings.map((r) => r.mg)), unit)}</>}
          , latest {glucoseText(readings[readings.length - 1].mg, unit)} ({T.fmtDayTime(readings[readings.length - 1].at, tz)})
        </p>
      )}
      {failed && (
        <p role="alert" style={{ fontSize: "15px", color: "var(--error-red)" }}>
          Couldn&apos;t load the history. It needs a connection.{" "}
          <button className="underline" onClick={() => loadPage(days.length ? loadedFrom : null)}>Try Again</button>
        </p>
      )}
      {!loadedFrom && loading && <p className="text-(--slate-gray)">Loading…</p>}
      {days.map(({ day, rows }) => {
        const shown = rows.filter((r) => show === "all" || r.kind === show);
        return (
          <section key={day.getTime()} aria-label={dayLabel(day, readAt, tz)}>
            <h3 className="font-semibold text-(--charcoal)" style={{ fontSize: "15px" }}>{dayLabel(day, readAt, tz)}</h3>
            {shown.length === 0 ? (
              <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>{show === "feeding" ? "No meals" : show === "medication" ? "No doses" : "Nothing"} due or logged.</p>
            ) : (
              <ul className="divide-y divide-(--mist-gray)">
                {shown.map((r) => <Row key={r.key} row={r} tz={tz} unit={unit} canEdit={canEdit} petId={petId} onSaved={patchLog} />)}
              </ul>
            )}
          </section>
        );
      })}
      {loadedFrom && !atOldest && (
        <button className="btn-ghost w-full" style={{ padding: "8px 14px", fontSize: "15px" }} disabled={loading} onClick={() => loadPage(loadedFrom)}>
          {loading ? "Loading…" : "Show Earlier Days"}
        </button>
      )}
      {atOldest && (
        <p className="text-(--slate-gray)" style={{ fontSize: "14px" }}>That&apos;s the last 90 days, as in the app.</p>
      )}
    </div>
  );
}

function dayLabel(day: Date, now: Date, tz?: string): string {
  if (T.sameDay(day, now, tz)) return "Today";
  const p = T.partsIn(now, tz);
  if (T.sameDay(day, T.dateIn(p.y, p.m, p.d - 1, 12, 0, tz), tz)) return "Yesterday";
  return day.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric", ...(tz ? { timeZone: tz } : {}) });
}

function fmtTime(d: Date, tz?: string) {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) });
}

/** The time, with the day when it isn't the row's (given the next morning) */
function whenText(at: Date, row: Date, tz?: string) {
  return T.sameDay(at, row, tz) ? fmtTime(at, tz) : T.fmtDayTime(at, tz);
}

function lateText(minutes: number): string {
  if (minutes < 120) return `${minutes} min late`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return m ? `${h} h ${m} min late` : `${h} h late`;
}

const GREEN = "var(--success-green)", AMBER = "var(--amber-text, #9C5F0E)", RED = "var(--error-red)", GRAY = "var(--slate-gray)";

function Row({ row, tz, unit, canEdit, petId, onSaved }: {
  row: HistoryRow; tz?: string; unit: GlucoseUnit; canEdit: boolean; petId: string; onSaved: (id: string, patch: Partial<MedicationLog>) => void;
}) {
  const s = row.status;
  const isDose = row.kind === "medication";
  let line: React.ReactNode;
  let color = GRAY;
  if (s.kind === "done") {
    const amount = s.amount || "all";
    color = !isDose && amount !== "all" ? AMBER : GREEN;
    const what = isDose ? "Given" : amount === "some" ? "◐ Ate some, fed" : amount === "none" ? "✕ Didn't eat, fed" : "Fed";
    line = <>{isDose || amount === "all" ? "✓ " : ""}{what} at {whenText(s.at, row.time, tz)} by {s.by}
      {s.lateMinutes !== null && <span style={{ color: AMBER }}> · {lateText(s.lateMinutes)}</span>}</>;
  } else if (s.kind === "skipped") {
    line = <>Skipped by {s.by} at {whenText(s.at, row.time, tz)} (not given)</>;
  } else if (s.kind === "missed") {
    color = RED;
    line = <>✕ Missed: nothing logged</>;
  } else if (s.kind === "overdue") {
    color = AMBER;
    line = <>Overdue: nothing logged yet</>;
  } else if (s.kind === "notLogged") {
    line = <>Nothing logged (from before logging started)</>;
  } else {
    line = <>Not due yet</>;
  }
  const [editing, setEditing] = useState(false);
  const mayEdit = canEdit && isDose && !!row.logId && (s.kind === "done" || s.kind === "skipped");
  return (
    <li className="py-2">
      <div className="flex gap-3">
        <span className="w-16 shrink-0 text-(--slate-gray)" style={{ fontSize: "14px" }}>{fmtTime(row.time, tz)}</span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-(--charcoal)" style={{ fontSize: "15px" }}>
            {isDose ? "💊 " : "🍽️ "}{row.title}{row.detail ? <span className="font-normal text-(--slate-gray)"> · {row.detail}</span> : null}
          </p>
          <p style={{ fontSize: "14px", color }}>{line}{row.unscheduled ? <span style={{ color: GRAY }}> (not at a listed time)</span> : null}</p>
          {typeof row.glucose === "number" && <p className="text-(--charcoal)" style={{ fontSize: "14px" }}>🩸 Glucose {glucoseText(row.glucose, unit)}</p>}
          {row.note && <p className="text-(--slate-gray) whitespace-pre-line" style={{ fontSize: "14px" }}>{row.note}</p>}
          {mayEdit && !editing && (
            <button className="underline text-(--bindr-navy)" style={{ fontSize: "14px", padding: "4px 0" }} onClick={() => setEditing(true)}
              data-focus-key={`note-${row.key}`}>
              {row.note || typeof row.glucose === "number" ? "Change Note or Reading" : "Add Note or Reading"}
            </button>
          )}
          {editing && <NoteEditor row={row} unit={unit} petId={petId} onDone={() => setEditing(false)} onSaved={onSaved} />}
        </div>
      </div>
    </li>
  );
}

/** The app's DoseNoteEditor: a note ("Gave 2 units, ate well") and the blood glucose taken with
 *  the dose. Owners and co-owners, any dose (firestore.rules: notes and glucose only) */
function NoteEditor({ row, unit, petId, onDone, onSaved }: {
  row: HistoryRow; unit: GlucoseUnit; petId: string; onDone: () => void; onSaved: (id: string, patch: Partial<MedicationLog>) => void;
}) {
  const { db } = firebase();
  const [note, setNote] = useState(row.note || "");
  const [reading, setReading] = useState(typeof row.glucose === "number"
    ? (unit === "mgdL" ? String(Math.round(row.glucose)) : (row.glucose / 18).toFixed(1)) : "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const parsed = parseGlucose(reading, unit);

  async function save() {
    if (!row.logId || parsed.kind === "invalid") return;
    setBusy(true);
    setMessage(null);
    const notes = noteKeepingLinkCredit(row.rawNote || "", note).slice(0, 500);
    const glucose = parsed.kind === "valid" ? parsed.mgdL : null;
    try {
      const how = await sendOrQueue(updateDoc(doc(db, `pets/${petId}/medicationLogs/${row.logId}`), { notes, glucose: glucose ?? deleteField() }));
      onSaved(row.logId, { notes, glucose });
      if (how === "queued") setMessage(NOT_SENT_YET);
      else onDone();
    } catch (e) {
      setMessage(notSaved(e));
    } finally {
      setBusy(false);
    }
  }

  const focusRef = useFocusOnOpen<HTMLDivElement>();
  return (
    <div ref={focusRef} className="mt-2 space-y-2" style={{ fontSize: "14px" }}>
      <label className="block">
        <span className="text-(--charcoal)">Note</span>
        <textarea className="w-full rounded-lg px-2 py-1 mt-1" rows={2} maxLength={500} value={note} placeholder="e.g. Gave 2 units, ate well"
          style={{ border: "1px solid var(--mist-gray)", fontSize: "16px" }} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="flex flex-wrap items-center gap-2">
        <span className="text-(--charcoal)">Blood glucose</span>
        <input className="rounded-lg px-2 py-1" style={{ width: 96, border: "1px solid var(--mist-gray)", fontSize: "16px" }}
          inputMode="decimal" autoComplete="off" maxLength={12} value={reading} onChange={(e) => setReading(e.target.value)}
          aria-label={`Blood glucose in ${unitLabel(unit)} (optional)`} aria-invalid={parsed.kind === "invalid"} />
        <span className="text-(--slate-gray)">{unitLabel(unit)}</span>
      </label>
      <p style={{ color: parsed.kind === "invalid" ? RED : GRAY }} role={parsed.kind === "invalid" ? "alert" : undefined}>
        {parsed.kind === "invalid" ? "That doesn't look like a reading. Check the number and the unit." : "Optional. For pets on insulin."}
      </p>
      <div className="flex gap-4">
        <button className="btn-ghost" style={{ padding: "6px 14px", fontSize: "15px" }} disabled={busy || parsed.kind === "invalid"} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button className="underline text-(--slate-gray)" onClick={onDone}>Cancel</button>
      </div>
      {message && <p role="status" style={{ color: message === NOT_SENT_YET ? AMBER : RED }}>{message}</p>}
    </div>
  );
}
