import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Calendar, Lock, Upload } from "lucide-react";
import { EventGallery } from "@/components/gallery/event-gallery";
import { HarvestGalleryExperience } from "@/components/event-experience/harvest-gallery-experience";
import { getEventTheme } from "@/components/event-experience/themes";
import { ShareButton } from "@/components/gallery/share-button";
import { formatEventDate } from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { AppError } from "@/lib/errors";
import { listEventAlbums } from "@/services/albums";
import { getPublishedEventBySlug } from "@/services/events";
import { getApprovedEventPhotos } from "@/services/photos";
import styles from "@/components/public-ui.module.css";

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

  const [initialGallery, allAlbums] = await Promise.all([
    getApprovedEventPhotos({ slug, limit: 24 }),
    listEventAlbums(event.id).catch(() => []),
  ]);

  // Only surface albums that have at least one approved photo
  const albums = allAlbums
    .filter((a) => a.approved_photo_count > 0)
    .map(({ id, name, slug: albumSlug, approved_photo_count }) => ({
      id,
      name,
      slug: albumSlug,
      approved_photo_count,
    }));

  const coverUrl = event.cover_url ?? initialGallery.items[0]?.preview_url;

  if (getEventTheme(slug).id === "harvest-2026") {
    return (
      <main id="main-content" className={styles.harvestMain}>
        <HarvestGalleryExperience
          slug={event.slug}
          eventName={event.name}
          uploadsOpen={event.uploads_open}
          initialPhotos={initialGallery.items}
          initialNextCursor={initialGallery.nextCursor}
          albums={albums}
        />
      </main>
    );
  }

  return (
    <main id="main-content" className={styles.main}>
      <div className="flex flex-col gap-4">
        {coverUrl && (
          <div className={styles.eventCover}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coverUrl}
              alt={event.name}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div className={styles.eventHeading}>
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
            <h1>
              {event.name}
            </h1>
            {event.description && (
              <p className="text-base leading-relaxed text-muted-foreground">
                {event.description}
              </p>
            )}
          </div>

          <div className={styles.eventToolbar}>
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

      <section className={styles.gallerySection} aria-labelledby="photos-heading">
        <h2 id="photos-heading" className={styles.galleryLabel}>The photographs</h2>
        <EventGallery
          slug={event.slug}
          initialPhotos={initialGallery.items}
          initialNextCursor={initialGallery.nextCursor}
          uploadsOpen={event.uploads_open}
          albums={albums}
        />
      </section>
    </main>
  );
}

export default function EventGalleryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return <EventGalleryContent params={params} />;
}
