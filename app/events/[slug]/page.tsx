import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, Calendar, Lock, Upload } from "lucide-react";
import { EventGallery } from "@/components/gallery/event-gallery";
import { ShareButton } from "@/components/gallery/share-button";
import {
  formatEventDate,
  PublicFooter,
  PublicHeader,
} from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { AppError } from "@/lib/errors";
import { getPublishedEventBySlug } from "@/services/events";
import { getApprovedEventPhotos } from "@/services/photos";

async function EventGalleryContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;
  let event;
  try {
    event = await getPublishedEventBySlug(slug);
  } catch (err) {
    if (err instanceof AppError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  const initialGallery = await getApprovedEventPhotos({
    slug,
    limit: 24,
  });

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-6 border-b pb-6">
        <Link
          href="/events"
          className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Events
        </Link>

        {event.cover_url && (
          <div className="aspect-[21/9] max-h-80 w-full overflow-hidden rounded-xl bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={event.cover_url}
              alt={event.name}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:text-sm">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-4 w-4" />
                {formatEventDate(event.event_date)}
              </span>
              <span>•</span>
              <span>
                {event.approved_photo_count}{" "}
                {event.approved_photo_count === 1 ? "photograph" : "photographs"}
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {event.name}
            </h1>
            {event.description && (
              <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {event.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ShareButton />
            {event.uploads_open ? (
              <Link
                href={`/events/${event.slug}/upload`}
                className={buttonVariants({ size: "sm" })}
              >
                <Upload className="mr-1.5 h-4 w-4" />
                Upload Photos
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5" />
                Uploads Closed
              </span>
            )}
          </div>
        </div>
      </div>

      <EventGallery
        slug={event.slug}
        initialPhotos={initialGallery.items}
        initialNextCursor={initialGallery.nextCursor}
        uploadsOpen={event.uploads_open}
      />
    </main>
  );
}

export default function EventGalleryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <Suspense
        fallback={
          <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
            <div className="h-48 animate-pulse rounded-xl bg-muted" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-square animate-pulse rounded-lg bg-muted"
                />
              ))}
            </div>
          </main>
        }
      >
        <EventGalleryContent params={params} />
      </Suspense>
      <PublicFooter />
    </div>
  );
}
