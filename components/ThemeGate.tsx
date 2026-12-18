import type { ReactNode } from "react";

/**
 * Renders both theme branches; CSS keyed on html[data-theme] (set pre-paint
 * by the layout's inline script) shows exactly one. Pure CSS switching —
 * no hydration mismatch, instant toggle.
 */
export default function ThemeGate({
  classic,
  netflix,
}: {
  classic: ReactNode;
  netflix: ReactNode;
}) {
  return (
    <>
      <div className="theme-classic-only">{classic}</div>
      <div className="theme-netflix-only">{netflix}</div>
    </>
  );
}
