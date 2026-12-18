"use client";

import { useEffect } from "react";

/** Registers the service worker (installable PWA + fast repeat loads). */
export default function SwRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
