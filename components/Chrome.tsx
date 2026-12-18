"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import SiteNav from "@/components/SiteNav";
import StackedWordmark from "@/components/BrandMark";
import IntroSplash from "@/components/IntroSplash";
import WatchNav from "@/components/WatchNav";
import { SavedListsProvider } from "@/components/SavedLists";
import { ProgressProvider } from "@/components/Progress";
import { MiniPlayerProvider } from "@/components/MiniPlayer";

/**
 * App chrome: header + centered content column + footer on every page
 * EXCEPT the watch page, which is immersive (full viewport, no header or
 * footer) like the ReelShort reference — the video fills the screen height.
 */
export default function Chrome({
  loggedIn,
  initialSaved,
  initialProgress,
  children,
}: {
  loggedIn: boolean;
  initialSaved?: { favourite: string[]; watchlater: string[] } | null;
  initialProgress?: Record<string, number>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const immersive = pathname?.startsWith("/watch/") ?? false;

  // One stable provider stack for both branches: if the tree shape changed
  // between immersive and normal pages, React would unmount/remount the
  // providers on navigation — which reset the mini-player to its paused
  // sessionStorage restore instead of continuing playback.
  return (
    <SavedListsProvider initial={initialSaved}>
      <ProgressProvider initial={initialProgress ?? {}}>
        <MiniPlayerProvider>
          {immersive ? (
            <>
              {/* Hover-reveal nav drawer: the header is hidden while watching, so
                  the same links live in a sidebar that slides in from the left
                  edge on hover and away when the cursor leaves. */}
              <WatchNav loggedIn={loggedIn} />
              {children}
            </>
          ) : (
            <>
              {loggedIn && <IntroSplash />}
              <SiteNav loggedIn={loggedIn} />
              <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">{children}</main>
              <footer className="border-t border-border">
                <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
                  <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <p className="flex items-center gap-2 text-base font-extrabold tracking-tight">
                        <StackedWordmark className="text-[15px]" />
                      </p>
                      <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted">
                        Your personal collection of short dramas — discover, track, and watch the stories you love.
                      </p>
                    </div>
                    <nav aria-label="Discover">
                      <p className="text-xs font-bold uppercase tracking-wider text-muted">Discover</p>
                      <ul className="mt-3 space-y-2 text-sm">
                        <li><Link href="/browse" className="text-text/80 hover:text-primary">All Dramas</Link></li>
                        <li><Link href="/top-imdb" className="text-text/80 hover:text-primary">Top Rated</Link></li>
                        <li><Link href="/new" className="text-text/80 hover:text-primary">New Arrivals</Link></li>
                        <li><Link href="/explore" className="text-text/80 hover:text-primary">Explore</Link></li>
                      </ul>
                    </nav>
                    <nav aria-label="Browse">
                      <p className="text-xs font-bold uppercase tracking-wider text-muted">Browse</p>
                      <ul className="mt-3 space-y-2 text-sm">
                        <li><Link href="/explore#genres" className="text-text/80 hover:text-primary">Genres</Link></li>
                        <li><Link href="/explore#tropes" className="text-text/80 hover:text-primary">Tropes</Link></li>
                        <li><Link href="/explore#platforms" className="text-text/80 hover:text-primary">Platforms</Link></li>
                        <li><Link href="/actors" className="text-text/80 hover:text-primary">Actors</Link></li>
                      </ul>
                    </nav>
                    <nav aria-label="Library">
                      <p className="text-xs font-bold uppercase tracking-wider text-muted">Library</p>
                      <ul className="mt-3 space-y-2 text-sm">
                        <li><Link href="/favourites" className="text-text/80 hover:text-primary">Favourites</Link></li>
                        <li><Link href="/watch-later" className="text-text/80 hover:text-primary">Watch Later</Link></li>
                      </ul>
                    </nav>
                  </div>
                  <p className="mt-8 border-t border-border pt-6 text-center text-xs text-muted">
                    Short Drama · Your personal collection
                  </p>
                </div>
              </footer>
            </>
          )}
        </MiniPlayerProvider>
      </ProgressProvider>
    </SavedListsProvider>
  );
}
