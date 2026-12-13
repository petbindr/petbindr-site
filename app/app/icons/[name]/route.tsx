import { ImageResponse } from "next/og";
import { Book, logoDataUrl } from "@/lib/brandImage";

// Home-screen icons named by public/app.webmanifest (petbindr.com/app only):
// the book, as in apple-icon.tsx. "maskable" is cut to a circle or squircle by
// Android, so its book is smaller and stays inside the middle 80%.
const ICONS: Record<string, { size: number; book: number }> = {
  "192": { size: 192, book: 140 },
  "512": { size: 512, book: 376 },
  maskable: { size: 512, book: 280 },
};

export const dynamic = "force-static";
export const dynamicParams = false;
export function generateStaticParams() {
  return Object.keys(ICONS).map((name) => ({ name }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { size, book } = ICONS[(await params).name];
  const src = await logoDataUrl();
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "center", background: "#FBF8F3" }}>
        <Book src={src} height={book} />
      </div>
    ),
    { width: size, height: size },
  );
}
