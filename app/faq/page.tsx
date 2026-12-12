import Link from "next/link";
import type { Metadata } from "next";
import { JsonLd, textOf } from "@/lib/jsonld";

const description = "Answers to common questions about PetBindr: sharing with a sitter, sitter links, reminders, widgets, Android, your account and getting help.";

export const metadata: Metadata = {
  title: "Help and FAQ — PetBindr",
  description,
  alternates: { canonical: "/faq" },
  openGraph: { title: "Help and FAQ — PetBindr", description, url: "/faq", siteName: "PetBindr", type: "article", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: "Help and FAQ — PetBindr", description, images: ["/opengraph-image"] },
};

// Keep every answer true of the app as it ships today (same rule as /security).
// Don't add claims until the feature exists.

// id: an address for that answer (/faq#reminders), used by /support
const faqs: { id?: string; q: string; a: React.ReactNode }[] = [
  {
    q: "What is PetBindr?",
    a: (
      <p>
        A place for everything someone needs to care for your pet: feeding times and amounts, medications,
        allergies, vet and emergency contacts, and your pet&rsquo;s routine. It replaces the printed binder
        or long text message you leave when you hand your pet off. It works for dogs, cats, rabbits, birds,
        fish, and other pets.
      </p>
    ),
  },
  {
    q: "Is it free?",
    a: <p>Yes. Making a binder for your pet is free.</p>,
  },
  {
    q: "Where can I use it?",
    a: (
      <p>
        On iPhone, and on the web at{" "}
        <Link href="/app" className="underline text-(--bindr-navy)">petbindr.com/app</Link>, which works on Android and
        computers too. The iPhone app isn&rsquo;t out yet;{" "}
        <Link href="/#get-notified" className="underline text-(--bindr-navy)">join the waitlist</Link> and we&rsquo;ll email you when it is.
      </p>
    ),
  },
  {
    q: "Is there an Android app?",
    a: (
      <p>
        Not a separate one. On Android, open{" "}
        <Link href="/app" className="underline text-(--bindr-navy)">petbindr.com/app</Link> in your browser: you can sign in,
        add your pets, and check off feedings and medications there. Sitters with a sitter link don&rsquo;t need an app or an
        account at all.
      </p>
    ),
  },
  {
    q: "I joined the waitlist. Can I invite a friend?",
    a: (
      <p>
        Yes. After you join, you get your own share link, on the thank-you screen and in your confirmation email.
        When a friend joins through it, we note that they came from your link. It&rsquo;s never shown publicly.
      </p>
    ),
  },
  {
    id: "share-with-sitter",
    q: "How do I share my pet with a sitter?",
    a: (
      <>
        <p>
          Open your pet, tap the <strong>Share</strong> button at the top (a person with a plus sign), and choose what the sitter can see (for example feeding and
          medications, but not your home access codes). You can set a start and end date. <strong>Preview as sitter</strong>{" "}
          shows you their screen before you send anything.
        </p>
        <p>
          If your sitter already uses PetBindr, they get the invite in the app. If not, we email them an invite.
        </p>
      </>
    ),
  },
  {
    id: "sitter-link",
    q: "My sitter doesn't want to install anything. What now?",
    a: (
      <p>
        Make a <strong>sitter link</strong>. It&rsquo;s a web page they open in any browser, with no account.
        They can see what you shared, check off feedings and medications, and send you a note and photos
        during the visit. The link stops working when the visit ends, and you can turn it off at any time.
      </p>
    ),
  },
  {
    q: "What happens when the sit ends?",
    a: (
      <p>
        Access ends on the end date you chose. The sitter no longer sees your pet. You can also stop sharing
        yourself at any moment from your pet&rsquo;s sharing list.
      </p>
    ),
  },
  {
    q: "Who can see my alarm code?",
    a: (
      <>
        <p>
          You, and the people you switch <strong>Home Access</strong> on for. It&rsquo;s off unless you turn it on, and
          it covers your alarm code, lockbox, gate code and Wi-Fi. Someone you share with sees them only while that
          share is active. A sitter link shows them only if you turn that on for the link.
        </p>
        <p>
          On the iPhone app&rsquo;s Home Access screen, <strong>Who Can See This</strong> lists who you&rsquo;ve given
          them to, including invites not yet accepted. You can tap <strong>Turn Off</strong> for one person or{" "}
          <strong>Turn Off for Everyone</strong>. More in{" "}
          <Link href="/security" className="underline text-(--bindr-navy)">how we protect your info</Link>.
        </p>
      </>
    ),
  },
  {
    q: "Who else can I add?",
    a: (
      <p>
        A partner or family member can be a <strong>co-owner</strong>, so you both keep the same binder up to date. Use{" "}
        <strong>Co-owners</strong> on your pet and enter their email. They accept in the app or at petbindr.com/app,
        signed in with that email.
      </p>
    ),
  },
  {
    q: "Do co-owners share emergency contacts?",
    a: (
      <p>
        Yes. A pet has one emergency-contacts list, the main owner&rsquo;s. Co-owners see that same list and can edit
        it, and sitters get it when a share includes contacts. Each person doesn&rsquo;t need to set up their own.
      </p>
    ),
  },
  {
    q: "I just got a puppy or kitten: what should I track?",
    a: (
      <p>
        When you add a puppy or kitten with a birthday in the iOS app, you can build a Starter Care Plan: the usual
        puppy or kitten shots, deworming, and a reminder to ask your vet about spay or neuter, dated from the birthday.
        You can edit or untick any of them first, and nothing is saved until you tap Add. It&rsquo;s a general guide,
        so your vet confirms the actual schedule. After that, you can log vaccines and health records as they happen.
        Rabbits, guinea pigs, birds and reptiles get a plan too: repeating reminders for a yearly exotics vet exam,
        nail trims (and a beak check for birds), habitat cleaning and, for reptiles, UVB bulb changes, each marked
        to confirm with an exotics vet.
      </p>
    ),
  },
  {
    q: "Caring for an older pet",
    a: (
      <>
        <p>
          For a dog or cat aged 7 or older, it helps to keep track of yearly bloodwork, dental checks, a checkup every
          6 months, their weight, and any medications. Your vet can tell you what your pet needs and how often, so
          confirm the schedule with them.
        </p>
        <p>
          In the iOS app, a dog or cat aged 7 or older with a birthday gets a Senior Care Plan card on their page:
          reminders for a checkup every 6 months, yearly bloodwork and a dental check. You can edit or untick any of
          them first, and nothing is saved until you tap Add. It&rsquo;s a general guide, so confirm it with your vet.
        </p>
      </>
    ),
  },
  {
    q: "What if I delete something while offline?",
    a: (
      <p>
        It&rsquo;s removed on your phone right away and deleted for everyone once you&rsquo;re back online. If PetBindr
        can&rsquo;t delete it (for example, your access to that pet changed in the meantime), the app tells you the next
        time you open it with a &ldquo;Couldn&rsquo;t delete&rdquo; message, so you know it&rsquo;s still there. A delete
        that&rsquo;s only waiting for a connection doesn&rsquo;t show any alert. Saves work the same way.
      </p>
    ),
  },
  {
    id: "reminders",
    q: "Will it remind me about feedings and medications?",
    a: (
      <p>
        Yes. On iPhone you get a reminder when a feeding or dose is due. If a medication or meal hasn&rsquo;t been
        checked off, the owners are alerted so nothing is missed. Check-offs also show who gave it and when.
      </p>
    ),
  },
  {
    id: "missed-dose",
    q: "Can I set when a missed dose counts as missed?",
    a: (
      <p>
        Yes, for each medication. Edit the medication and pick <strong>Missed after</strong>: 30 minutes is the
        standard. Choose a short time for something like insulin, or a longer one for a pill that can be given any
        time that morning. If the dose isn&rsquo;t checked off by then, you and your co-owners get an alert.
      </p>
    ),
  },
  {
    q: "Can I check things off without opening the app?",
    a: (
      <p>
        Yes, on iPhone. When a dose is due, a <strong>Live Activity</strong> on the lock screen (and the Dynamic Island)
        shows it with a <strong>Given</strong> button. The <strong>Today</strong> home screen widget lists the day&rsquo;s
        feedings and medications, and you can check them off right there. If two people check off the same dose,
        it&rsquo;s only recorded once.
      </p>
    ),
  },
  {
    q: "Can I find my pet from iPhone search?",
    a: (
      <p>
        Yes. Your pets and their vets show up in iPhone search (Spotlight). Tap a pet to open it, or a vet to see their
        details and call. Only names and vet contact details go into search, not medications or notes.
      </p>
    ),
  },
  {
    q: "Can I print it?",
    a: (
      <p>
        Yes. The <strong>Quick Reference</strong> is a one-page sheet for the fridge or a sitter, with a QR code
        that opens the live version. You can also make a <strong>Lost Pet poster</strong>, a vet authorization
        letter, a health summary, and a full record as PDFs. The printed copy shows the date it was made, so
        check the app for the latest.
      </p>
    ),
  },
  {
    q: "My pet passed away. Can I keep their record?",
    a: <p>Yes. You can mark a pet as passed, and their record is kept in a memorial section on your Home screen.</p>,
  },
  {
    id: "forgot-password",
    q: "I forgot my password.",
    a: (
      <p>
        On the sign-in screen, tap <strong>Forgot password</strong>. We email you a link to choose a new one. Nothing
        arriving? Check your spam folder, then write to us.
      </p>
    ),
  },
  {
    id: "delete-account",
    q: "How do I delete my account and data?",
    a: (
      <p>
        In the app, go to your account menu and choose <strong>Delete Account</strong>. It deletes your pets, records,
        photos and sign-in. A pet that has a co-owner goes to them instead. If you&rsquo;d rather we do it, email{" "}
        <a href="mailto:hello@petbindr.com" className="underline text-(--bindr-navy)">hello@petbindr.com</a>. More in the{" "}
        <Link href="/privacy" className="underline text-(--bindr-navy)">privacy policy</Link> and{" "}
        <Link href="/security" className="underline text-(--bindr-navy)">how we protect your info</Link>.
      </p>
    ),
  },
  {
    q: "Something isn't working, or I have an idea.",
    a: (
      <p>
        Email{" "}
        <a href="mailto:hello@petbindr.com?subject=PetBindr%20help" className="underline text-(--bindr-navy)">hello@petbindr.com</a>.
        A real person reads it. Tell us what you tapped and what you expected; a screenshot helps.
      </p>
    ),
  },
];

export default function FaqPage() {
  return (
    <main style={{ background: "var(--warm-cream)", minHeight: "100vh" }} className="theme-auto px-6 md:px-12 py-16">
      <JsonLd data={{
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: textOf(f.a).replace(/\s+/g, " ").trim() },
        })),
      }} />
      <div className="max-w-2xl mx-auto">
        <Link
          href="/"
          className="font-inter text-(--slate-gray) hover:text-(--bindr-navy) transition-colors mb-10 inline-block"
          style={{ fontSize: "14px" }}
        >
          ← Back to PetBindr
        </Link>

        <h1 className="font-fraunces font-semibold text-(--bindr-navy) mb-4" style={{ fontSize: "clamp(28px, 4vw, 40px)" }}>
          Help and FAQ
        </h1>
        <p className="font-inter text-(--charcoal) leading-relaxed mb-12" style={{ fontSize: "18px" }}>
          Quick answers, in plain words. Can&rsquo;t find yours? See{" "}
          <Link href="/support" className="underline text-(--bindr-navy)">Support</Link> or email{" "}
          <a href="mailto:hello@petbindr.com?subject=PetBindr%20help" className="underline text-(--bindr-navy)">hello@petbindr.com</a>.
        </p>

        <div className="space-y-10">
          {faqs.map((f) => (
            <section key={f.q} id={f.id} className="scroll-mt-6">
              <h2 className="font-fraunces font-semibold text-(--bindr-navy) mb-3" style={{ fontSize: "22px" }}>
                {f.q}
              </h2>
              <div className="font-inter text-(--charcoal) leading-relaxed space-y-4" style={{ fontSize: "16px" }}>
                {f.a}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
