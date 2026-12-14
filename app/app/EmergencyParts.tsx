"use client";

// The Emergency card's pieces shared by /app (EmergencyCard.tsx) and the sitter
// link page /s. No Firebase here: /s doesn't load it.

import { useEffect, useState } from "react";
import { canDial, telHref } from "./sitter";
import { DISCLAIMER, POISON_LINES, POISON_LINE_DETAIL, kitItems, kitChecked, toggleKit, kitStore, type ExpertLink } from "./emergency";

export function Disclaimer() {
  return (
    <p className="font-inter text-(--charcoal)" style={{ fontSize: "15px" }} data-testid="emergency-disclaimer">{DISCLAIMER}</p>
  );
}

function PhoneIcon() {
  return (
    <span aria-hidden="true" className="shrink-0 rounded-full flex items-center justify-center"
      style={{ width: 36, height: 36, background: "var(--error-red)" }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="#fff">
        <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.6a1 1 0 0 1-.25 1z" />
      </svg>
    </span>
  );
}

/** One number to call: the whole row dials. Nothing to dial: no row (as the app). */
export function CallRow({ title, number, detail }: { title: string; number: string; detail?: string | null }) {
  if (!canDial(number)) return null;
  // In the order shown (name, number, detail), and spaces between the lines below, so the words seen are
  // in the spoken name (axe label-content-name-mismatch; Voice Control users say what they see)
  const label = ["Call " + title, number, detail || null].filter(Boolean).join(", ");
  return (
    <li>
      <a href={telHref(number)} aria-label={label} className="flex items-center gap-3 font-inter rounded-xl"
        style={{ textDecoration: "none", padding: "6px 0", minHeight: 44 }}>
        <PhoneIcon />
        <span className="min-w-0">
          <span className="block font-semibold text-(--charcoal)">{title}</span>{" "}
          <span className="block text-(--bindr-navy) underline" style={{ fontSize: "15px" }}>{number}</span>
          {detail && <>{" "}<span className="block text-(--slate-gray)" style={{ fontSize: "13px" }}>{detail}</span></>}
        </span>
      </a>
    </li>
  );
}

export function PoisonLineRows() {
  return <>{POISON_LINES.map((l) => <CallRow key={l.number} title={l.name} number={l.number} detail={POISON_LINE_DETAIL} />)}</>;
}

export function SubHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="font-inter font-semibold mb-2" style={{ fontSize: "15px", color: "var(--slate-gray)" }}>{children}</h3>;
}

export function Footnote({ children }: { children: React.ReactNode }) {
  return <p className="font-inter text-(--slate-gray) mt-2" style={{ fontSize: "13px" }}>{children}</p>;
}

export function ExpertLinks({ links }: { links: ExpertLink[] }) {
  return (
    <div>
      <SubHeading>First Aid from the Experts</SubHeading>
      <ul className="space-y-1">
        {links.map((l) => (
          <li key={l.url}>
            <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 font-inter"
              style={{ textDecoration: "none", minHeight: 44, padding: "4px 0" }}>
              {/* The words shown are the link's name (no aria-label: Voice Control users say what they see; axe
                  label-content-name-mismatch), the spaces keep the lines apart, the rest is for screen readers */}
              <span className="min-w-0 flex-1">
                <span className="block text-(--charcoal)">{l.organization}</span>{" "}
                <span className="block text-(--slate-gray)" style={{ fontSize: "13px" }}>{l.page}</span>
                <span className="sr-only">. Opens their website; needs a connection.</span>
              </span>
                            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-(--bindr-navy)">
                <path d="M7 17 17 7M9 7h8v8" />
              </svg>
            </a>
          </li>
        ))}
      </ul>
      <Footnote>These open each organization&apos;s own website.</Footnote>
    </div>
  );
}

export function KitChecklist({ species }: { species: string | null | undefined | (string | null | undefined)[] }) {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  useEffect(() => { setChecked(kitChecked(kitStore())); }, []);
  return (
    <div>
      <SubHeading>First Aid Kit</SubHeading>
      <ul className="space-y-1">
        {kitItems(species).map((item) => {
          const on = checked.has(item.id);
          return (
            <li key={item.id}>
              <label className="flex items-start gap-3 font-inter text-(--charcoal) cursor-pointer" style={{ minHeight: 44, padding: "8px 0" }}>
                <input type="checkbox" checked={on} onChange={() => setChecked(toggleKit(kitStore(), item.id))}
                  className="shrink-0" style={{ width: 20, height: 20, marginTop: 2, accentColor: "var(--success-green)" }} />
                <span>{item.name}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <Footnote>Ticks stay in this browser.</Footnote>
    </div>
  );
}

