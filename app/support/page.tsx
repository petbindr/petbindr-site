import Link from "next/link";
import type { Metadata } from "next";

const description = "Get help with PetBindr: signing in, reminders, sharing with a sitter, deleting your account, and how to reach us.";

export const metadata: Metadata = {
  title: "Support — PetBindr",
  description,
  alternates: { canonical: "/support" },
  openGraph: { title: "Support — PetBindr", description, url: "/support", siteName: "PetBindr", type: "article", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: "Support — PetBindr", description, images: ["/opengraph-image"] },
};

// The App Store listing's Support URL: it has to load without signing in and
// show how to reach us. Keep every answer true of the app as it ships (same
// rule as /faq), and don't promise how fast we reply.

const link = "underline text-(--bindr-navy)";

const topics: { id: string; title: string; body: React.ReactNode }[] = [
  {
    id: "sign-in",
    title: "I can’t sign in",
    body: (
      <>
        <p>
          On the sign-in screen, tap <strong>Forgot password</strong> and we&rsquo;ll email you a link to choose a new
          one. If it doesn&rsquo;t arrive, check your spam folder and that you typed the address you signed up with.
        </p>
        <p>
          The same email and password work in the iPhone app and at{" "}
          <Link href="/app" className={link}>petbindr.com/app</Link>. Still stuck? Email us from the address on your
          account. Never send us your password. More: <Link href="/faq#forgot-password" className={link}>I forgot my password</Link>.
        </p>
      </>
    ),
  },
  {
    id: "reminders",
    title: "My reminders aren’t arriving",
    body: (
      <>
        <ul className="list-disc pl-5 space-y-2">
          <li>In the app, open <strong>Account &rarr; Notification Settings</strong>. If notifications are off for PetBindr, it says so at the top, with a button to turn them on.</li>
          <li>On the same screen, check that the kind of reminder you expect is switched on.</li>
          <li>Check that a Focus or Do Not Disturb isn&rsquo;t silencing your iPhone.</li>
          <li>Reminders come from the iPhone app. The website doesn&rsquo;t send them.</li>
        </ul>
        <p>
          Reminders can arrive late or not at all, so keep your own plan for important medications.
          More: <Link href="/faq#reminders" className={link}>feeding and medication reminders</Link> and{" "}
          <Link href="/faq#missed-dose" className={link}>when a dose counts as missed</Link>.
        </p>
      </>
    ),
  },
  {
    id: "sharing",
    title: "Sharing with a sitter",
    body: (
      <>
        <p>
          Open your pet, tap the <strong>Share</strong> button at the top (a person with a plus sign), and choose what the sitter can see. If your sitter doesn&rsquo;t
          want an app or an account, make a <strong>sitter link</strong> they can open in any browser.
        </p>
        <p>
          If a sitter can&rsquo;t see an invite, check that you used the email they sign in with, and ask them to
          confirm that email. If a link has stopped working, it has ended or been turned off, and you can make a new one.
          More: <Link href="/faq#share-with-sitter" className={link}>how to share your pet</Link> and{" "}
          <Link href="/faq#sitter-link" className={link}>sitter links</Link>.
        </p>
      </>
    ),
  },
  {
    id: "delete-account",
    title: "Deleting your account",
    body: (
      <p>
        In the app, go to <strong>Account &rarr; Delete Account</strong>. On the web, sign in at{" "}
        <Link href="/app" className={link}>petbindr.com/app</Link> and look under <strong>Your account</strong>. To
        keep a copy first, use <strong>Export My Data</strong> in the app or <strong>Download My Data</strong> on the
        web. Can&rsquo;t sign in? Email us from the address on your account.
        More: <Link href="/faq#delete-account" className={link}>what gets deleted</Link>.
      </p>
    ),
  },
  {
    id: "report-a-problem",
    title: "Reporting a problem",
    body: (
      <p>
        In the app, <strong>Account &rarr; Contact Support</strong> starts an email with your app version and iPhone
        model filled in. You can also write to{" "}
        <a href="mailto:hello@petbindr.com?subject=PetBindr%20problem" className={link}>hello@petbindr.com</a>. Tell us
        what you tapped, what you expected and what happened instead. A screenshot helps, but leave out alarm codes and
        other home details.
      </p>
    ),
  },
];

export default function SupportPage() {
  return (
    <main style={{ background: "var(--warm-cream)", minHeight: "100vh" }} className="theme-auto px-6 md:px-12 py-16">
      <div className="max-w-2xl mx-auto">
        <Link
          href="/"
          className="font-inter text-(--slate-gray) hover:text-(--bindr-navy) transition-colors mb-10 inline-block"
          style={{ fontSize: "14px" }}
        >
          ← Back to PetBindr
        </Link>

        <h1 className="font-fraunces font-semibold text-(--bindr-navy) mb-4" style={{ fontSize: "clamp(28px, 4vw, 40px)" }}>
          Support
        </h1>
        <p className="font-inter text-(--charcoal) leading-relaxed mb-4" style={{ fontSize: "18px" }}>
          Need help with PetBindr? Email{" "}
          <a href="mailto:hello@petbindr.com?subject=PetBindr%20help" className={link}>hello@petbindr.com</a>. A real
          person reads every message.
        </p>
        <p className="font-inter text-(--charcoal) leading-relaxed mb-12" style={{ fontSize: "16px" }}>
          If your pet is sick or hurt, call your vet or an emergency clinic. We can&rsquo;t give medical advice.
        </p>

        <div className="space-y-10">
          {topics.map((t) => (
            <section key={t.id} id={t.id} className="scroll-mt-6">
              <h2 className="font-fraunces font-semibold text-(--bindr-navy) mb-3" style={{ fontSize: "22px" }}>
                {t.title}
              </h2>
              <div className="font-inter text-(--charcoal) leading-relaxed space-y-4" style={{ fontSize: "16px" }}>
                {t.body}
              </div>
            </section>
          ))}
        </div>

        <p className="font-inter text-(--charcoal) leading-relaxed mt-12" style={{ fontSize: "16px" }}>
          More answers are in <Link href="/faq" className={link}>Help and FAQ</Link>. See also our{" "}
          <Link href="/privacy" className={link}>Privacy Policy</Link> and{" "}
          <Link href="/security" className={link}>how we protect your info</Link>.
        </p>
      </div>
    </main>
  );
}
