import Link from "next/link";
import { ArrowUpRight, Camera } from "lucide-react";
import { formatEventDate } from "@/components/public-shell";
import type { PublicEventSummary } from "@/services/events";
import { getApprovedEventPhotos } from "@/services/photos";
import styles from "./public-ui.module.css";

export async function EventAlbum({ event, featured = false }: { event: PublicEventSummary; featured?: boolean }) {
  // A real approved photograph can introduce an album before a cover is chosen.
  const firstPhoto = !event.cover_url && event.approved_photo_count > 0
    ? (await getApprovedEventPhotos({ slug: event.slug, limit: 1 })).items[0]
    : undefined;
  const coverUrl = event.cover_url ?? firstPhoto?.preview_url;
  return (
    <Link href={`/events/${event.slug}`} className={`${styles.album} ${featured ? styles.albumFeatured : ""}`}>
      <div className={styles.albumImage}>
        {coverUrl ? (
          // R2 provides optimized image variants directly.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverUrl} alt={event.name} loading={featured ? "eager" : "lazy"} fetchPriority={featured ? "high" : "auto"} />
        ) : (
          <div className={styles.albumPlaceholder}>
            <Camera size={32} strokeWidth={1.25} aria-hidden="true" />
            <span>Photographs coming soon</span>
          </div>
        )}
        {event.uploads_open && <span className={styles.badge}>Accepting photos</span>}
        <span className={styles.albumArrow} aria-hidden="true"><ArrowUpRight size={20} /></span>
      </div>
      <div className={styles.albumCaption}>
        <p className={styles.metadata}>{formatEventDate(event.event_date)}<span aria-hidden="true">·</span>{event.approved_photo_count} {event.approved_photo_count === 1 ? "photo" : "photos"}</p>
        <h3>{event.name}</h3>
        {featured && event.description && <p className={styles.albumDescription}>{event.description}</p>}
        <span className={styles.albumLink}>View gallery <ArrowUpRight size={14} aria-hidden="true" /></span>
      </div>
    </Link>
  );
}
