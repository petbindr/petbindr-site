// Small pieces shared by the signed-out and signed-in screens of /app
export function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-5 md:p-6" style={{ background: "var(--pure-white)", border: "1px solid var(--mist-gray)" }}>
      {title && <h2 className="font-fraunces font-semibold mb-3" style={{ fontSize: "20px", color: "var(--bindr-navy)" }}>{title}</h2>}
      {children}
    </section>
  );
}

export function Field({ label, value, onChange, type = "text", autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; autoComplete?: string;
}) {
  return (
    <label className="block font-inter">
      <span className="block mb-1 text-(--charcoal) font-semibold" style={{ fontSize: "15px" }}>{label}</span>
      <input
        className="w-full rounded-xl px-4 py-3 text-(--charcoal)"
        style={{ border: "1px solid var(--field-border)", background: "var(--warm-cream)", fontSize: "16px" }}
        type={type} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} required
      />
    </label>
  );
}

export function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button className="block mx-auto underline text-(--bindr-navy)" onClick={onClick}>{children}</button>;
}
