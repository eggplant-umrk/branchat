import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { HERO_DESCRIPTION } from "@/components/landing/copy";
import { Footer } from "@/components/site/Footer";

const SITE_URL = "https://branchat.lolipop-now.app";
const OG_TITLE = "branchat：決まったことが、流れて消えない";

// 共有の画像は app/opengraph-image.png・twitter-image.png（ファイルの決まりで自動で載る）
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "branchat",
  description: HERO_DESCRIPTION,
  openGraph: {
    title: OG_TITLE,
    description: HERO_DESCRIPTION,
    url: SITE_URL,
    siteName: "branchat",
    locale: "ja_JP",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: OG_TITLE,
    description: HERO_DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-900">
        {children}
        <Suspense fallback={null}>
          <Footer />
        </Suspense>
      </body>
    </html>
  );
}
