// The one switch for the App Store link (Fresh list 72, item 12).
// While this is empty, AppStoreLink renders nothing anywhere on the site.
//
// On release day, put the app's page here, for example
// "https://apps.apple.com/us/app/petbindr/id0000000000" (App Store Connect >
// App Information > View on App Store), and in the same change update the text
// that says the app isn't out yet: WaitlistForm ("Launching on iOS soon"),
// BuildInPublicSection, the FAQ's "Where can I use it?" and the description in
// app/layout.tsx.
export const APP_STORE_URL: string = "";

// Only a real App Store address counts, so a typo can't send visitors elsewhere.
export const appStoreUrl = APP_STORE_URL.startsWith("https://apps.apple.com/") ? APP_STORE_URL : null;
