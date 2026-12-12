import { appStoreUrl } from "@/lib/appStore";

// Link to the iPhone app, above each waitlist form. Nothing until lib/appStore.ts
// has the store address.
//
// Apple's official badge goes here: when the app is live, get the "Download on
// the App Store" badge from Apple (https://developer.apple.com/app-store/marketing/guidelines/),
// save the SVG in public/ and swap the text below for it, with
// alt="Download on the App Store", at least 40px tall and unaltered (Apple's
// rules). Use the black badge on the cream section and the white one on navy.
export default function AppStoreLink() {
  if (!appStoreUrl) return null;
  return (
    <p className="mb-6">
      <a href={appStoreUrl} className="btn-coral">
        Get PetBindr for iPhone
      </a>
    </p>
  );
}
