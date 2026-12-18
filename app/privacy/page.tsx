import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — PetBindr",
  description: "What PetBindr collects, why, who it's shared with, and your choices.",
  // Its own link preview and address (shared links showed the homepage's;
  // 2026-11-18 review, item 21)
  alternates: { canonical: "/privacy" },
  openGraph: { title: "Privacy Policy — PetBindr", description: "What PetBindr collects, why, who it's shared with, and your choices.", url: "/privacy", siteName: "PetBindr", type: "article", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: "Privacy Policy — PetBindr", description: "What PetBindr collects, why, who it's shared with, and your choices." , images: ["/opengraph-image"] },
};

// Keep in sync with PetBindr/APP_PRIVACY.md (App Store answers) and
// PetBindr/PetBindr/PrivacyInfo.xcprivacy. Every statement must be true of the
// app and website as they ship. Not legal advice: have it reviewed before launch.

const LAST_UPDATED = "December 18, 2026";

const link = "text-(--bindr-navy) underline";

const sections: { title: string; body: React.ReactNode }[] = [
  {
    title: "The short version",
    body: (
      <ul className="list-disc pl-5 space-y-2">
        <li>We collect what you put into PetBindr so we can show it to you and the people you choose to share with.</li>
        <li>We don&rsquo;t sell your information, and we don&rsquo;t use it to track you for advertising.</li>
        <li>You control who sees your pets&rsquo; information and your home access details, and you can turn sharing off at any time.</li>
        <li>You can ask us to delete your information by emailing <a href="mailto:hello@petbindr.com" className={link}>hello@petbindr.com</a>.</li>
      </ul>
    ),
  },
  {
    title: "Who we are",
    body: (
      <p>
        PetBindr is run by PetBindr LLC, a Kentucky company (&ldquo;PetBindr&rdquo;, &ldquo;we&rdquo;,
        &ldquo;us&rdquo;). This policy covers the PetBindr iOS app, PetBindr in a web browser at petbindr.com/app,
        the pages that PetBindr links open, and the rest of the petbindr.com website.
      </p>
    ),
  },
  {
    title: "What we collect",
    body: (
      <>
        <p><strong>Your account.</strong> Your name, email address, and password (stored by our sign-in provider; we never see it). Optionally, a profile photo, and your phone number if you add it so a sitter can reach you. Your name and photo are shown to people you share pets with. The same account works in the app and at petbindr.com/app.</p>
        <p>
          <strong>&ldquo;Try it first&rdquo; trials.</strong> If you try PetBindr without signing up,
          we create an anonymous account with no name or email. If you don&rsquo;t save it by
          signing up, it and everything in it are deleted after 30 days without use.
        </p>
        <p>
          <strong>What you add about your pets and home.</strong> Pet profiles and photos, feeding
          and medication schedules, health records, vet and groomer details, notes, diary entries,
          routines, and, if you choose to add them, home access details such as alarm and lockbox
          codes and Wi-Fi. If you add emergency contacts or vet details, or type in a sitter for a
          sit, that includes other people&rsquo;s names, phone numbers, and (for a sitter) email; please only add people who&rsquo;d expect it.
        </p>
        <p>
          <strong>Sharing and sits.</strong> Who you&rsquo;ve invited (their email address), what
          you&rsquo;ve allowed them to see, dates, check-offs (&ldquo;fed&rdquo;, &ldquo;medication
          given&rdquo;), and updates, photos, and visit reports sitters post. If you invite someone to
          co-own a pet or hand a pet to a new owner, their email address and any note you add. We
          email people you invite, including people who don&rsquo;t have a PetBindr account yet.
        </p>
        <p>
          <strong>Links.</strong> When you make a sitter or helper link: the name you give it, its
          dates, which pets it covers, and your phone number if you choose to show it. When someone
          opens a link, we record when it was opened and the kind of device (for example
          &ldquo;iPhone&rdquo; or &ldquo;Android phone&rdquo;) so you can see it&rsquo;s been used,
          plus the check-offs made on it, any note or photos a sitter sends you from it, and each time
          someone views your home access on a link you turned it on for. We don&rsquo;t ask people using a link for an account,
          name, or email, and we don&rsquo;t store anything else about them. Like any website, our
          hosting providers keep short-lived technical request logs.
        </p>
        <p>
          <strong>Technical information.</strong> An account ID; app and device identifiers used for
          analytics, crash reports, and notifications; a notification token if you allow
          notifications; if you turn on notifications in a browser at petbindr.com/app, that
          browser&rsquo;s notification address (at most five per account); and your time zone, so missed-dose and missed-feeding alerts arrive at the
          right time. Reminders when a feeding or dose is due are scheduled on your phone itself.
        </p>
        <p>
          <strong>How the app is used.</strong> A small set of events, such as &ldquo;signed
          up&rdquo;, &ldquo;added a pet&rdquo;, &ldquo;sent an invite&rdquo;, or &ldquo;checked off a
          task&rdquo;, and the last day you used PetBindr, so we can see which features help. These events don&rsquo;t include your
          pets&rsquo; names, notes, or contact details. Google Analytics also works out your approximate location (such as your
          city, region, and country) from your internet address. We see it in our usage reports. It doesn&rsquo;t use your phone&rsquo;s GPS.
        </p>
        <p>
          <strong>Product links.</strong> If you add a web link to a product, your phone opens that store&rsquo;s page to find a
          picture, and loads the picture from the store when you view your products. The store can see your internet address and
          which page was opened, as with any visit to its website. We don&rsquo;t send it your name, account, or pet&rsquo;s
          information. The store&rsquo;s own privacy policy applies.
        </p>
        <p><strong>Crash and error reports.</strong> If the app crashes, or something in it fails (such as a save), technical details about what went wrong, with your account ID.</p>
        <p>
          <strong>Website and waitlist.</strong> If you join the waitlist, your email address, and
          where your visit came from if we can tell (a campaign tag in the link you followed, or
          the name of the site that linked to us). Each signup gets a personal share link; if
          you joined through a friend&rsquo;s link, we note whose link it was and add one to that
          person&rsquo;s private count of signups (it isn&rsquo;t shown to anyone). To stop automated signups, we also keep a
          scrambled version of the internet address a signup came from, and when. We use it only to limit how many signups one
          connection can make, and it&rsquo;s deleted about 30 days after the last signup from that connection. We count visits to petbindr.com with Vercel Web
          Analytics, which uses no cookies and doesn&rsquo;t identify you: which pages were viewed,
          the referring site, the country, and the kind of device and browser. It also counts a few
          actions by name only, with no email address or other details: joining the waitlist
          (<code>waitlist_signup</code>), copying or sharing your waitlist link
          (<code>referral_link_copied</code>, <code>referral_link_shared</code>), creating an account at
          petbindr.com/app (<code>app_signup</code>), and tapping &ldquo;Make a free binder for your pet&rdquo; on a
          sitter page (<code>sitter_page_cta</code>, with where on the page it was).
        </p>
        <p>
          <strong>What we don&rsquo;t collect.</strong> The vet clinic search can use your location, if you
          allow it, to look near you. Your search and the area it covers go from your phone to Apple
          Maps; we don&rsquo;t receive or store your phone&rsquo;s location. We don&rsquo;t collect payment information.
        </p>
      </>
    ),
  },
  {
    title: "How we use it",
    body: (
      <ul className="list-disc pl-5 space-y-2">
        <li>To run PetBindr: store your information, show it to you, and show the parts you choose to the people you share with.</li>
        <li>To send the emails and notifications you&rsquo;d expect: invites, account verification and password resets, reminders, check-off updates, and missed-dose alerts. If you don&rsquo;t use the iPhone app, missed doses and feedings, sitter updates, and visit reports can come by email or as browser notifications instead. You can turn notifications off in the app, in iPhone Settings, or under Alerts at petbindr.com/app. Every alert email has an Unsubscribe link that works without signing in; for it, we keep a random code linked to your account, deleted with your account.</li>
        <li>To keep PetBindr working and secure: fix crashes, prevent abuse, and enforce who can see what.</li>
        <li>To improve PetBindr, using the usage events and crash reports described above.</li>
        <li>For the waitlist: to email you about the launch and occasional product updates. Every one has an unsubscribe link, or you can write to <a href="mailto:hello@petbindr.com" className={link}>hello@petbindr.com</a>.</li>
      </ul>
    ),
  },
  {
    title: "Who we share it with",
    body: (
      <>
        <p>
          <strong>People you choose.</strong> When you share a pet, the person you invite sees only
          what you allowed, with one exception: a pet&rsquo;s emergency notes are shown to everyone
          looking after it (co-owners, sitters, and sitter links, but not helper links), whatever
          else you turned off. Your home access details are shown only to people you turn on
          &ldquo;Home access&rdquo; for, including a sitter link you turn it on for. See{" "}
          <Link href="/security" className={link}>How we protect your info</Link>.
        </p>
        <p>
          <strong>Service providers</strong> who run parts of PetBindr for us and may only use your
          information to provide that service:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>Google Firebase</strong> (Google LLC): sign-in, database, photo storage, notifications, analytics, and crash reporting.</li>
          <li><strong>Resend</strong>: sending our emails.</li>
          <li><strong>Vercel</strong>: hosting the petbindr.com website, and counting visits to it.</li>
          <li><strong>Apple</strong>: delivering notifications to your iPhone, and finding vet clinics in Apple Maps when you search for one.</li>
          <li><strong>Your browser&rsquo;s notification service</strong> (Google, Mozilla, Apple, or Microsoft, depending on your browser): delivering notifications you turn on at petbindr.com/app. Each notification is encrypted, so that service can&rsquo;t read it.</li>
        </ul>
        <p>
          <strong>Legal reasons.</strong> If required by law, or to protect someone&rsquo;s safety.
        </p>
        <p>
          <strong>If PetBindr changes hands.</strong> If PetBindr is sold or merged, your
          information may transfer to the new owner, who must keep this policy&rsquo;s promises or
          tell you first.
        </p>
        <p>We don&rsquo;t sell your information or share it for advertising.</p>
      </>
    ),
  },
  {
    title: "How long we keep it",
    body: (
      <>
      <p>
        We keep your information while you have an account. When people you shared with lose
        access, because you turned it off or the end date passed, they can no longer see your
        information. If their phone is offline when access ends, copies already saved on it stay
        until PetBindr next connects. Deleting your account yourself removes your information right away, except for
        what stays with other people (see Your choices below); if you ask us by email instead, we&rsquo;ll delete it within 30 days. Our database is backed up
        daily and each backup is kept for 14 days, so deleted information is fully gone from backups
        within 14 days. We keep something longer only where the law requires it. If you unsubscribe from waitlist
        emails, we stop sending them, but we keep your email address on a &ldquo;don&rsquo;t email&rdquo; list so we
        don&rsquo;t write to you by mistake. If you were a Founding Member, it also lets us give you your badge if you
        create an account later. Ask us at <a href="mailto:hello@petbindr.com" className={link}>hello@petbindr.com</a> and
        we&rsquo;ll delete your waitlist entry completely. Unsaved &ldquo;Try it first&rdquo;
        trials are deleted after 30 days without use. A link stops working when it ends or you turn
        it off; its record of opens and check-offs stays with your pets until you delete them or
        your account. Firebase Analytics and Crashlytics events tied to your account aren&rsquo;t
        deleted with it; Google keeps them for its standard retention period.
      </p>
      <p>
        <strong>On your phone and in your browser.</strong> PetBindr keeps copies of information and photos
        you&rsquo;ve viewed, so they open quickly and work without a connection. When you sign out, the iPhone app
        removes saved photos right away and the rest of its saved copy the next time it opens. The website clears its
        saved copy when you sign out, or on your next visit if another PetBindr tab was still open. If something you
        changed hasn&rsquo;t been sent yet and you choose Sign Out Anyway, the saved copy stays so it can still be sent.
        Deleting your account clears the saved copy too (in the iPhone app, the next time it opens). Signing out in a
        browser also stops notifications to that browser. The website also keeps a copy of its pages themselves (the
        PetBindr page and the sitter link page), never your pets&rsquo; information, so they can open without a signal.
        A sitter link also keeps its emergency info (the pets&rsquo; names and kinds, their vets with addresses and phone
        numbers, the emergency contacts and the emergency notes it shows) in the sitter&rsquo;s browser, so that card opens without a signal; it&rsquo;s deleted when the link
        answers that it no longer works, two days after the link&rsquo;s end date, or 30 days after it was saved (checked each time a sitter link is opened in that browser). On a shared computer, clear your
        browser&rsquo;s data for petbindr.com when you&rsquo;re done.
      </p>
      </>
    ),
  },
  {
    title: "Your choices",
    body: (
      <ul className="list-disc pl-5 space-y-2">
        <li><strong>Sharing:</strong> change or remove anyone&rsquo;s access at any time in Sharing &amp; Sits, and turn home access off for anyone on the pet&rsquo;s Home Access screen.</li>
        <li><strong>Notifications:</strong> turn them off in the app&rsquo;s Notification Settings or in iPhone Settings, under Alerts at petbindr.com/app or in your browser&rsquo;s settings, and stop alert emails with the Unsubscribe link in any of them.</li>
        <li><strong>Your information:</strong> view and edit it in the app. To get a copy, use Account &rarr; Export My Data in the app, or Download My Data at petbindr.com/app. To delete everything, use Account &rarr; Delete Account in the app, or Delete Account at petbindr.com/app: it deletes your account, pets, records, photos, home information, and your own reminders, and ends access for everyone you shared with, except on a pet a co-owner takes over: the shares and sitter links you made for it pass to them, so sitters keep access (a sitter link for pets that go to different people ends), but access to your home details ends because those are deleted. Shares on pets nobody else owns end. Check-offs, updates, and records you added to pets that stay with someone else are kept as part of the pet&rsquo;s history, with &ldquo;Former member&rdquo; in place of your name and your photo removed. Reminders about those pets that you didn&rsquo;t mark private go to the pet&rsquo;s owner. If you cared for someone&rsquo;s pet, they also keep what they typed about you for a sit (such as your name, phone number, and email) and their record of when you viewed their home details. You can also email <a href="mailto:hello@petbindr.com" className={link}>hello@petbindr.com</a> for either.</li>
        <li>Depending on where you live, you may have additional rights to access, correct, or delete your information, or to object to how it&rsquo;s used. Email us and we&rsquo;ll help.</li>
      </ul>
    ),
  },
  {
    title: "Security",
    body: (
      <p>
        Your information is encrypted in transit and when stored, and our database checks
        permissions on every request. No system is perfect, but we take this seriously. Details
        are on <Link href="/security" className={link}>How we protect your info</Link>. If you think
        something&rsquo;s wrong, email us right away.
      </p>
    ),
  },
  {
    title: "Children",
    body: (
      <p>
        You must be 13 or older to create a PetBindr account, and we don&rsquo;t knowingly create
        accounts for children under 13. A helper link is different: it&rsquo;s meant for people in
        your household, including children, to check off feedings in a web browser with no account.
        It&rsquo;s made and controlled by the account holder, and shows only feedings and allergies.
        We don&rsquo;t ask the person using a link for a name, email, photo, or anything else, and
        we collect no personal information from them. The only things kept are the label the account
        holder typed when making the link (which appears next to its check-offs), the check-offs
        themselves, and when and on what kind of device (for example &ldquo;iPhone&rdquo;) the link
        was opened. If you think a child under 13 has signed up for an account, email us and
        we&rsquo;ll delete it.
      </p>
    ),
  },
  {
    title: "Where your information is stored",
    body: (
      <p>
        PetBindr is based in the United States, and your information is stored on servers in the
        United States.
      </p>
    ),
  },
  {
    title: "Changes to this policy",
    body: (
      <p>
        If we make a significant change, we&rsquo;ll tell you in the app or by email before it takes
        effect. The date at the top shows when this policy last changed.
      </p>
    ),
  },
  {
    title: "Contact",
    body: (
      <p>
        PetBindr LLC &middot;{" "}
        <a href="mailto:hello@petbindr.com" className={link}>hello@petbindr.com</a>
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <main
      style={{ background: "var(--warm-cream)", minHeight: "100vh" }}
      className="theme-auto px-6 md:px-12 py-16"
    >
      <div className="max-w-2xl mx-auto">
        <Link
          href="/"
          className="font-inter text-(--slate-gray) hover:text-(--bindr-navy) transition-colors mb-10 inline-block"
          style={{ fontSize: "14px" }}
        >
          ← Back to PetBindr
        </Link>

        <h1
          className="font-fraunces font-semibold text-(--bindr-navy) mb-3"
          style={{ fontSize: "clamp(28px, 4vw, 40px)" }}
        >
          Privacy Policy
        </h1>

        <p className="font-inter text-(--slate-gray) text-sm mb-12">
          Last updated: {LAST_UPDATED}
        </p>

        <div className="space-y-10">
          {sections.map((section) => (
            <section key={section.title}>
              <h2
                className="font-fraunces font-semibold text-(--bindr-navy) mb-3"
                style={{ fontSize: "22px" }}
              >
                {section.title}
              </h2>
              <div
                className="font-inter text-(--charcoal) leading-relaxed space-y-4"
                style={{ fontSize: "16px" }}
              >
                {section.body}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
