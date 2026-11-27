import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, Calendar, Camera, Images, Upload } from "lucide-react";
import {
  formatEventDate,
  PublicFooter,
  PublicHeader,
} from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { listPublishedEvents } from "@/services/events";

async function HomeContent() {
  await connection();
  const events = await listPublishedEvents();
  const [featured, ...otherEvents] = events;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-12 px-4 py-8 sm:px-6 sm:py-12">
      <section className="flex flex-col gap-4 border-b pb-8">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Church Event Photography
        </p>
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
          Moments from our church family, preserved together.
        </h1>
        <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Browse, preview, and download photographs from BNJCC celebrations and
          gatherings, or share your own photos from open events.
        </p>
      </section>

      {!featured ? (
        <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <Images className="h-10 w-10 text-muted-foreground/60" />
          <h2 className="text-lg font-medium">No published events yet</h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            Event galleries will appear here as soon as an administrator
            publishes them.
          </p>
        </section>
      ) : (
        <>
          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold tracking-tight">
                Featured Event
              </h2>
              <Link
                href="/events"
                className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                All events
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid overflow-hidden rounded-xl border bg-card md:grid-cols-5">
              <Link
                href={`/events/${featured.slug}`}
                className="relative aspect-[16/10] bg-muted md:col-span-3 md:aspect-auto md:min-h-[320px]"
              >
                {featured.cover_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={featured.cover_url}
                    alt={featured.name}
                    className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground/50">
                    <Camera className="h-12 w-12" />
                  </div>
                )}
              </Link>

              <div className="flex flex-col justify-between gap-6 p-6 md:col-span-2">
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatEventDate(featured.event_date)}
                    </span>
                    <span>•</span>
                    <span>
                      {featured.approved_photo_count}{" "}
                      {featured.approved_photo_count === 1 ? "photo" : "photos"}
                    </span>
                  </div>
                  <h3 className="text-2xl font-semibold tracking-tight">
                    <Link
                      href={`/events/${featured.slug}`}
                      className="hover:underline"
                    >
                      {featured.name}
                    </Link>
                  </h3>
                  {featured.description && (
                    <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                      {featured.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-3">
                  <Link
                    href={`/events/${featured.slug}`}
                    className={buttonVariants()}
                  >
                    View Gallery
                  </Link>
                  {featured.uploads_open && (
                    <Link
                      href={`/events/${featured.slug}/upload`}
                      className={buttonVariants({ variant: "outline" })}
                    >
                      <Upload className="mr-1.5 h-4 w-4" />
                      Upload Photos
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </section>

          {otherEvents.length > 0 && (
            <section className="flex flex-col gap-4">
              <h2 className="text-lg font-semibold tracking-tight">
                Recent Event Albums
              </h2>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {otherEvents.map((event) => (
                  <Link
                    key={event.id}
                    href={`/events/${event.slug}`}
                    className="group flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md"
                  >
                    <div className="aspect-[16/10] w-full overflow-hidden bg-muted">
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
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 p-4">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{formatEventDate(event.event_date)}</span>
                        <span>
                          {event.approved_photo_count}{" "}
                          {event.approved_photo_count === 1 ? "photo" : "photos"}
                        </span>
                      </div>
                      <h3 className="font-semibold tracking-tight group-hover:underline">
                        {event.name}
                      </h3>
                      {event.description && (
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {event.description}
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <Suspense
        fallback={
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6">
            <div className="h-64 animate-pulse rounded-xl bg-muted" />
          </main>
        }
      >
        <HomeContent />
      </Suspense>
      <PublicFooter />
    </div>
  );
}
