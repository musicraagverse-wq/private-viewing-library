"use client";

import { useState } from "react";
import Image from "next/image";

function gradientFor(title: string): string {
  const palettes = [
    "from-neutral-900 via-neutral-800 to-neutral-700",
    "from-neutral-800 via-neutral-900 to-neutral-700",
    "from-stone-900 via-neutral-900 to-neutral-800",
  ];
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palettes[h % palettes.length];
}

function FallbackTile({ title, className }: { title: string; className?: string }) {
  return (
    <div
      className={`flex h-full w-full items-center justify-center bg-gradient-to-br p-3 text-center ${gradientFor(title)} ${className ?? ""}`}
    >
      <span className="line-clamp-4 text-xs font-bold text-white/90">{title}</span>
    </div>
  );
}

/**
 * Resolve a stored poster URL to one that actually loads:
 * - stream.any-drama.com/poster?url=… 403s for everyone (verified
 *   2026-12-19); the inner CDN URL inside it loads fine — unwrap it.
 * - res.chartdrama.com is hotlink-protected (403 without a chartdrama.com
 *   Referer); route through /api/poster, which fetches with the Referer.
 */
function resolvePosterUrl(posterUrl: string): string {
  if (posterUrl.includes("stream.any-drama.com/poster?url=")) {
    try {
      const inner = new URL(posterUrl).searchParams.get("url");
      if (inner) return inner;
    } catch {
      /* fall through */
    }
  }
  if (posterUrl.includes("res.chartdrama.com")) {
    return `/api/poster?u=${encodeURIComponent(posterUrl)}`;
  }
  return posterUrl;
}

export function Poster({
  title,
  posterUrl,
  className,
  sizes = "(max-width: 640px) 33vw, (max-width: 1024px) 25vw, 12vw",
  fillMode = "cover",
}: {
  title: string;
  posterUrl: string | null;
  className?: string;
  sizes?: string;
  /** "blur" = full poster contained over a blurred backdrop (landscape
   *  cards: portrait posters are never cropped). "cover" = fill the box,
   *  framed toward the top where faces/titles live. */
  fillMode?: "cover" | "blur";
}) {
  const resolved = posterUrl ? resolvePosterUrl(posterUrl) : null;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  if (!posterUrl || !resolved || failed) {
    return <FallbackTile title={title} className={className} />;
  }

  const src =
    attempt === 0 ? resolved : `${resolved}${resolved.includes("?") ? "&" : "?"}retry=${attempt}`;
  const onError = () => {
    if (attempt < 3) {
      const next = attempt + 1;
      setTimeout(() => setAttempt(next), 700 * next);
    } else {
      setFailed(true);
    }
  };

  if (fillMode === "blur") {
    // Full poster, never cropped: contained over a blurred copy of itself
    // (ambient fill). Same srcset as the foreground, so the browser
    // downloads one image variant and reuses it for both layers.
    return (
      <>
        <Image
          src={resolved}
          alt=""
          aria-hidden="true"
          loading="lazy"
          fill
          sizes={sizes}
          className="scale-125 object-cover brightness-[0.5] saturate-150 blur-xl"
        />
        <Image
          src={src}
          alt={title}
          loading="lazy"
          fill
          sizes={sizes}
          className={`object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.55)] ${className ?? ""}`}
          onError={onError}
        />
      </>
    );
  }

  return (
    <Image
      src={src}
      alt={title}
      loading="lazy"
      fill
      sizes={sizes}
      className={`object-cover object-[center_20%] ${className ?? ""}`}
      onError={onError}
    />
  );
}
