"use client";

import { useState } from "react";
import StackedWordmark from "@/components/BrandMark";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    setLoading(false);
    if (res.ok) {
      // Hard navigation: a soft router.push raced with refresh() and could
      // leave the user sitting on the login page. A full load guarantees
      // the fresh auth cookie is sent and home renders authenticated.
      const next = new URLSearchParams(window.location.search).get("next");
      window.location.assign(next && next.startsWith("/") ? next : "/");
    } else {
      setError("Wrong password. Try again.");
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <form onSubmit={submit} className="w-full max-w-sm rounded-lg border border-border bg-surface p-8">
        <h1 className="mb-3">
          <StackedWordmark className="text-[26px]" />
          <span className="sr-only">Short Drama</span>
        </h1>
        <p className="mb-6 text-sm text-muted">Enter password to continue</p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          autoFocus
          className="mb-3 w-full rounded-lg border border-border bg-bg px-4 py-3 text-sm text-text outline-none placeholder:text-muted focus:border-primary"
        />
        {error && <p className="mb-3 text-sm font-semibold text-primary">{error}</p>}
        <button
          type="submit"
          disabled={loading || !password}
          className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-40 hover:bg-primaryhover"
        >
          {loading ? "Loading..." : "Enter"}
        </button>
      </form>
    </div>
  );
}
