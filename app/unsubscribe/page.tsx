import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Unsubscribe — PetBindr",
  robots: { index: false },
};

type Props = { searchParams: Promise<{ e?: string; t?: string; a?: string; status?: string }> };

export default async function UnsubscribePage({ searchParams }: Props) {
  const { e = "", t = "", a = "", status } = await searchParams;

  let heading = "Unsubscribe from PetBindr emails";
  let message: React.ReactNode = (
    <>
      Stop launch and product update emails{e ? <> to <strong>{e}</strong></> : null}? You&rsquo;ll still get
      emails you need for your account, like password resets and pet sharing invites.
    </>
  );
  // The token alone is enough (newer links leave the email out)
  let showButton = Boolean(t);
  // Alert emails for people without the iPhone app (list 75 #12): `a`
  if (a) {
    message = (
      <>
        Stop these alert emails? You can turn them back on any time in Alerts on{" "}
        <Link href="/app" className="text-(--bindr-navy) underline">petbindr.com/app</Link>.
      </>
    );
    showButton = true;
  }

  if (status === "alerts" || status === "sitter") {
    heading = "You're unsubscribed";
    message = (
      <>
        {status === "sitter"
          ? "You won't get emails about sitter updates and visit reports anymore."
          : "You won't get emails about missed doses and feedings, sitter updates or visit reports anymore."}
        {" "}To turn them back on, open Alerts on{" "}
        <Link href="/app" className="text-(--bindr-navy) underline">petbindr.com/app</Link>.
      </>
    );
    showButton = false;
  } else if (status === "done") {
    heading = "You're unsubscribed";
    message = "You won't get launch or product update emails from us anymore. Sorry to see you go.";
    showButton = false;
  } else if (status === "invalid" || (!status && !showButton)) {
    heading = "That link didn't work";
    message = (
      <>
        The link may be incomplete. Email{" "}
        <a href="mailto:hello@petbindr.com?subject=unsubscribe" className="text-(--bindr-navy) underline">
          hello@petbindr.com
        </a>{" "}
        and we&rsquo;ll take you off the list.
      </>
    );
    showButton = false;
  }

  return (
    <main style={{ background: "var(--warm-cream)", minHeight: "100vh" }} className="theme-auto px-6 md:px-12 py-16">
      <div className="max-w-xl mx-auto">
        <Link
          href="/"
          className="font-inter text-(--slate-gray) hover:text-(--bindr-navy) transition-colors mb-10 inline-block"
          style={{ fontSize: "14px" }}
        >
          ← Back to PetBindr
        </Link>

        <h1
          className="font-fraunces font-semibold text-(--bindr-navy) mb-4"
          style={{ fontSize: "clamp(26px, 4vw, 36px)" }}
        >
          {heading}
        </h1>

        <p className="font-inter text-(--charcoal) leading-relaxed mb-8" style={{ fontSize: "16px" }}>
          {message}
        </p>

        {showButton && (
          <form method="POST" action="/api/unsubscribe">
            <input type="hidden" name="e" value={e} />
            <input type="hidden" name="t" value={t} />
            {a && <input type="hidden" name="a" value={a} />}
            <input type="hidden" name="source" value="page" />
            <button type="submit" className="btn-coral">
              Unsubscribe
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
