import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `next dev` would otherwise write an AGENTS.md into the repo on every run (Next 16.5);
  // it was deleted by hand before each commit (Richard's OK 2026-12-18)
  agentRules: false,
  // Next's usual sizes plus 560: the home page's screenshots are 280 wide, and
  // on a 2x screen they were fetched at 640 (2026-12-14, Lighthouse)
  images: { imageSizes: [32, 48, 64, 96, 128, 256, 384, 560] },
  // Tools and older browsers ask for /favicon.ico, which was a 404: the tab
  // icon made by app/icon.tsx (a PNG, which they accept) (2026-11-18 review, item 24)
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon" }];
  },
  // Security headers: no framing (clickjacking), no MIME sniffing, trimmed
  // referrers. Deliberately no script CSP: it could break Firebase or Vercel
  // Analytics (2026-11-14 panel review).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
