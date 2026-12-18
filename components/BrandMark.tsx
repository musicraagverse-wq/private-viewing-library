/**
 * Stacked wordmark for the Max theme, in the spirit of the HBO Max logo:
 * extra-bold tight grotesque, "SHORT" over lowercase "drama", silver
 * gradient letters, and the O rendered as a ring with a play button
 * (Hulu-green) — an original mark, not a copy of HBO's letterforms.
 */
export default function StackedWordmark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`brand-stacked flex-col items-start font-black leading-[0.82] tracking-[-0.045em] ${className}`}
      aria-hidden="true"
    >
      <span className="brand-silver flex items-center">
        SH
        <svg
          viewBox="0 0 40 40"
          className="mx-[0.02em] inline-block h-[0.78em] w-[0.78em] shrink-0"
          aria-hidden="true"
        >
          <circle cx="20" cy="20" r="16.5" fill="none" stroke="#e8e8ec" strokeWidth="6" />
          <path d="M16.5 13.5v13l11-6.5z" style={{ fill: "rgb(var(--c-primary))" }} />
        </svg>
        RT
      </span>
      <span className="brand-silver lowercase">drama</span>
    </span>
  );
}
