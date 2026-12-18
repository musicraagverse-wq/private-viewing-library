"use client";

import { useEffect, useState } from "react";

/**
 * Netflix-style opening: the stacked wordmark animates in on a black
 * screen (ring-O draws, letters stagger, silver sheen sweeps), holds a
 * beat, then zooms/fades into the home page. Plays once per browser
 * session; click or any key skips; reduced-motion users never see it.
 */
export default function IntroSplash() {
  const [phase, setPhase] = useState<"in" | "out" | "gone">("in");

  useEffect(() => {
    try {
      if (sessionStorage.getItem("sd_intro_seen")) {
        setPhase("gone");
        return;
      }
      sessionStorage.setItem("sd_intro_seen", "1");
    } catch {}
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("gone");
      return;
    }
    const out = setTimeout(() => setPhase("out"), 1750);
    const gone = setTimeout(() => setPhase("gone"), 2150);
    const skip = () => {
      setPhase("out");
      setTimeout(() => setPhase("gone"), 250);
    };
    window.addEventListener("pointerdown", skip, { once: true });
    window.addEventListener("keydown", skip, { once: true });
    return () => {
      clearTimeout(out);
      clearTimeout(gone);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, []);

  if (phase === "gone") return null;

  const letter = (ch: string, i: number) => (
    <span key={i} className="intro-letter" style={{ animationDelay: `${i * 90}ms` }}>
      {ch}
    </span>
  );

  return (
    <div
      className={`intro-splash fixed inset-0 z-[100] flex items-center justify-center bg-black ${
        phase === "out" ? "intro-leaving" : ""
      }`}
      aria-hidden="true"
    >
      <div className="intro-mark brand-stacked flex-col items-start font-black leading-[0.82] tracking-[-0.045em] text-[64px] sm:text-[92px]">
        <span className="brand-silver flex items-center">
          {letter("S", 0)}
          {letter("H", 1)}
          <svg viewBox="0 0 40 40" className="mx-[0.02em] inline-block h-[0.78em] w-[0.78em] shrink-0" aria-hidden="true">
            <circle cx="20" cy="20" r="16.5" fill="none" stroke="#e8e8ec" strokeWidth="6" className="intro-ring" />
            <path d="M16.5 13.5v13l11-6.5z" style={{ fill: "rgb(var(--c-primary))" }} className="intro-play" />
          </svg>
          {letter("R", 3)}
          {letter("T", 4)}
        </span>
        <span className="brand-silver intro-sub lowercase">drama</span>
      </div>
    </div>
  );
}
