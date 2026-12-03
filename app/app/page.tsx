import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import HomeApp from "./HomeApp";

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
};

const footerLink = "font-inter text-(--slate-gray) hover:text-(--bindr-navy) transition-colors";

export default function AppPage() {
  return (
    <main style={{ background: "var(--warm-cream)", minHeight: "100vh" }} className="theme-auto px-4 pb-8 flex flex-col">
      <nav className="max-w-xl w-full mx-auto py-5 md:py-6 print:hidden">
        <Link href="/" aria-label="PetBindr home">
          <Image src="/logo.png" alt="PetBindr" width={320} height={103} priority className="logo-light-img w-[120px] md:w-[140px] h-auto" />
          <Image src="/logo-dark.png" alt="PetBindr" width={320} height={103} loading="eager" className="logo-dark-img w-[120px] md:w-[140px] h-auto" />
        </Link>
      </nav>
      <div className="max-w-xl w-full mx-auto flex-1">
        <HomeApp />
      </div>
      <footer className="print:hidden max-w-xl w-full mx-auto mt-10 pt-6 flex flex-col items-center gap-3" style={{ borderTop: "1px solid var(--mist-gray)" }}>
        <nav className="flex flex-wrap items-center justify-center gap-5" style={{ fontSize: "14px" }}>
          <Link href="/privacy" className={footerLink}>Privacy</Link>
          <Link href="/terms" className={footerLink}>Terms</Link>
          <Link href="/security" className={footerLink}>Security</Link>
          <a href="mailto:hello@petbindr.com" className={footerLink}>hello@petbindr.com</a>
        </nav>
        <p className="font-inter text-(--slate-gray)" style={{ fontSize: "13px" }}>© PetBindr LLC 2026</p>
      </footer>
    </main>
  );
}
