import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import HomeApp from "./HomeApp";
import { SIGNED_IN_HINT } from "./signedInHint";

// petbindr.com/app: PetBindr in the browser for co-owners without an iPhone
// (Android, or a computer). See HomeApp.tsx. Branded like the rest of the
// site: the logo (back to the homepage) at the top, the site's links below.
// Its own link preview (the homepage's talked about a waitlist)
const description = "Your pets' care from any phone or computer: today's feedings and medications, their records, and invites from family.";
export const metadata: Metadata = {
  title: "PetBindr",
  description,
  openGraph: { title: "PetBindr in your browser", description, siteName: "PetBindr", type: "website", images: [{ url: "/opengraph-image", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title: "PetBindr in your browser", description, images: ["/opengraph-image"] },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  // Add to Home Screen, opening full screen. Linked here only, not in the root
  // layout: a sitter saving their "/s#..." link would get an icon that opens
  // /app and loses the link.
  manifest: "/app.webmanifest",
  appleWebApp: { title: "PetBindr" },
};

export const viewport: Viewport = { themeColor: "#FBF8F3" };

// Before anything else draws: a browser someone is signed in on shows "Loading…"
// instead of the sign-in form while Firebase loads (HomeApp.tsx, list 75 #5)
const hintScript = `try{if(localStorage.getItem(${JSON.stringify(SIGNED_IN_HINT)})==="1")document.documentElement.dataset.pbSignedIn="1"}catch(e){}`;
const hintStyle = ".pb-when-signed-in{display:none}html[data-pb-signed-in] .pb-when-signed-in{display:block}html[data-pb-signed-in] .pb-when-signed-out{display:none}";

const footerLink = "font-inter text-(--slate-gray) hover:text-(--bindr-navy) transition-colors";

export default function AppPage() {
  return (
    <main style={{ background: "var(--warm-cream)", minHeight: "100vh" }} className="theme-auto px-4 pb-8 flex flex-col">
      <script dangerouslySetInnerHTML={{ __html: hintScript }} />
      <style dangerouslySetInnerHTML={{ __html: hintStyle }} />
      <nav aria-label="Site" className="max-w-xl w-full mx-auto py-5 md:py-6 print:hidden">
        <Link href="/" aria-label="PetBindr home">
          <Image src="/logo.png" alt="PetBindr" width={320} height={103} priority className="w-[120px] md:w-[140px] h-auto" />
        </Link>
      </nav>
      <div className="max-w-xl w-full mx-auto flex-1">
        <HomeApp />
      </div>
      <footer className="print:hidden max-w-xl w-full mx-auto mt-10 pt-6 flex flex-col items-center gap-3" style={{ borderTop: "1px solid var(--mist-gray)" }}>
        <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-5" style={{ fontSize: "14px" }}>
          <Link href="/privacy" className={footerLink}>Privacy</Link>
          <Link href="/terms" className={footerLink}>Terms</Link>
          <Link href="/security" className={footerLink}>Security</Link>
          <Link href="/support" className={footerLink}>Support</Link>
          <a href="mailto:hello@petbindr.com" className={footerLink}>hello@petbindr.com</a>
        </nav>
        <p className="font-inter text-(--slate-gray)" style={{ fontSize: "13px" }}>© PetBindr LLC 2026</p>
      </footer>
    </main>
  );
}
