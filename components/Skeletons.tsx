/** Instant loading skeletons (shown while the server streams the page). */

function Pulse({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-md bg-white/[0.06] ${className}`} />;
}

export function PosterGridSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      <Pulse className="mb-6 h-8 w-56" />
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="mb-8 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i}>
              <Pulse className="aspect-[3/4] w-full" />
              <Pulse className="mt-2 h-3 w-4/5" />
              <Pulse className="mt-1.5 h-3 w-3/5" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div aria-hidden="true">
      <Pulse className="h-[52vh] min-h-[340px] w-full rounded-2xl" />
      <div className="mt-10">
        <PosterGridSkeleton rows={1} />
      </div>
    </div>
  );
}

export function DramaSkeleton() {
  return (
    <div aria-hidden="true">
      <Pulse className="h-[46vh] min-h-[300px] w-full rounded-2xl" />
      <div className="mt-8 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
        {Array.from({ length: 16 }).map((_, i) => (
          <Pulse key={i} className="h-11 w-full" />
        ))}
      </div>
      <div className="mt-10">
        <PosterGridSkeleton rows={1} />
      </div>
    </div>
  );
}

export function WatchSkeleton() {
  return (
    <div aria-hidden="true" className="flex h-screen items-center justify-center bg-black">
      <div className="w-full max-w-md px-6 text-center">
        <Pulse className="mx-auto aspect-video w-full" />
        <Pulse className="mx-auto mt-5 h-4 w-2/3" />
      </div>
    </div>
  );
}
