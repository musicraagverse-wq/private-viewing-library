import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { Inter } from "next/font/google";
import "./globals.css";
import Chrome from "@/components/Chrome";
import SwRegister from "@/components/SwRegister";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { isSiteTheme } from "@/lib/theme";
import { getSavedIds, getProgressMap } from "@/lib/db";

// Colocate functions with the Neon database (us-east-2).
export const preferredRegion = "iad1";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const viewport: Viewport = {
  themeColor: "#000000",
};

export const metadata: Metadata = {
  title: {
    default: "Short Drama",
    template: "%s · Short Drama",
  },
  description: "Discover, track, and watch short dramas & mini series — personalized recommendations, curated collections, and your watchlist.",
  robots: { index: false, follow: false },
  icons: { icon: "/logo-max.svg", apple: "/apple-touch-icon.png" },
  openGraph: {
    type: "website",
    siteName: "Short Drama",
    title: "Short Drama",
    description: "Discover, track, and watch short dramas & mini series.",
    images: [{ url: "/logo-max.svg", alt: "Short Drama" }],
  },
  twitter: {
    card: "summary",
    title: "Short Drama",
    description: "Discover, track, and watch short dramas & mini series.",
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const token = cookies().get(COOKIE_NAME)?.value;
  const loggedIn = await verifySessionToken(token, process.env.LIBRARY_PASSWORD);
  const themeCookie = cookies().get("sd_theme")?.value;
  const theme = isSiteTheme(themeCookie) ? themeCookie : "netflix";
  // Server-embed saved-list ids so hearts/bookmarks are correct on first
  // paint (no client fetch waterfall on every page).
  let initialSaved: { favourite: string[]; watchlater: string[] } | null = null;
  let initialProgress: Record<string, number> = {};
  if (loggedIn) {
    try {
      [initialSaved, initialProgress] = await Promise.all([getSavedIds(), getProgressMap()]);
    } catch {}
  }

  return (
    <html lang="en" className={inter.variable} data-theme={theme} suppressHydrationWarning>
      <head>
        {/* Pre-paint theme sync: cookie wins (server already rendered it).
            Users with only the old localStorage value get the cookie written
            and one reload so the server branch matches. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var c=document.cookie.match(/(?:^|; )sd_theme=([^;]*)/);var t=c?c[1]:localStorage.getItem('sd_theme');var ok=['classic','netflix','max','disney','prime','apple','crunchyroll','hulu','peacock','hotstar','paramount','viki','zee5','sonyliv','youtube'];t=(ok.indexOf(t)>=0?t:'netflix');if(document.documentElement.dataset.theme!==t){document.documentElement.dataset.theme=t;document.cookie='sd_theme='+t+'; path=/; max-age=31536000; SameSite=Lax';if(!sessionStorage.getItem('sd_theme_sync')){sessionStorage.setItem('sd_theme_sync','1');location.reload()}}}catch(e){}",
          }}
        />
      </head>
      <body>
        <SwRegister />
        <Chrome loggedIn={loggedIn} initialSaved={initialSaved} initialProgress={initialProgress}>{children}</Chrome>
      </body>
    </html>
  );
}
