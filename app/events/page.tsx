import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Calendar, Camera, Images } from "lucide-react";
import {
  formatEventDate,
  PublicFooter,
  PublicHeader,
} from "@/components/public-shell";
import { listPublishedEvents } from "@/services/events";

async function EventsListContent() {
  await connection();
  const events = await listPublishedEvents();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex flex-col gap-2 border-b pb-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Event Galleries
        </h1>
        <p className="text-sm text-muted-foreground">
          Select an event to view and download photographs.
        </p>
      </header>

      {events.length === 0 ? (
        <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <Images className="h-10 w-10 text-muted-foreground/60" />
          <h2 className="text-lg font-medium">No events available</h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            Check back soon for upcoming church event galleries.
          </p>
        </section>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <Link
              key={event.id}
              href={`/events/${event.slug}`}
              className="group flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                {event.cover_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={event.cover_url}
                    alt={event.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground/50">
                    <Camera className="h-8 w-8" />
                  </div>
                )}
                {event.uploads_open && (
                  <span className="absolute right-3 top-3 rounded-full bg-background/90 px-2.5 py-0.5 text-[11px] font-medium shadow-xs backdrop-blur-xs">
                    Uploads Open
                  </span>
                )}
              </div>

              <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    {formatEventDate(event.event_date)}
                  </span>
                  <span>
                    {event.approved_photo_count}{" "}
                    {event.approved_photo_count === 1 ? "photo" : "photos"}
                  </span>
                </div>
                <h2 className="text-base font-semibold tracking-tight group-hover:underline">
                  {event.name}
                </h2>
                {event.description && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {event.description}
                  </p>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}

export default function EventsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <Suspense
        fallback={
          <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-64 animate-pulse rounded-xl bg-muted" />
            ))}
          </main>
        }
      >
        <EventsListContent />
      </Suspense>
      <PublicFooter />
    </div>
  );
}
