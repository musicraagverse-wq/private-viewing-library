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

export function Poster({
  title,
  posterUrl,
  className,
  sizes = "(max-width: 640px) 33vw, (max-width: 1024px) 25vw, 12vw",
}: {
  title: string;
  posterUrl: string | null;
  className?: string;
  sizes?: string;
}) {
  // res.chartdrama.com is hotlink-protected (403 without a chartdrama.com
  // Referer; verified 2026-12-19). Route those through /api/poster, which
  // fetches upstream with the right Referer. Other hosts load directly;
  // retry up to 3 times with backoff, then degrade to a title card.
  const proxied = posterUrl?.includes("res.chartdrama.com")
    ? `/api/poster?u=${encodeURIComponent(posterUrl)}`
    : posterUrl;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  if (!posterUrl || failed) {
    return <FallbackTile title={title} className={className} />;
  }

  return (
    <Image
      src={attempt === 0 ? proxied! : `${proxied}${proxied!.includes("?") ? "&" : "?"}retry=${attempt}`}
      alt={title}
      loading="lazy"
      fill
      sizes={sizes}
      className={`object-cover ${className ?? ""}`}
      onError={() => {
        if (attempt < 3) {
          const next = attempt + 1;
          setTimeout(() => setAttempt(next), 700 * next);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}
