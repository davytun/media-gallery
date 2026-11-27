"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Images, Loader2, Upload } from "lucide-react";
import { PhotoLightbox } from "@/components/gallery/photo-lightbox";
import { Button, buttonVariants } from "@/components/ui/button";
import type { PublicPhotoItem } from "@/services/photos";

interface EventGalleryProps {
  slug: string;
  initialPhotos: PublicPhotoItem[];
  initialNextCursor: string | null;
  uploadsOpen: boolean;
}

export function EventGallery({
  slug,
  initialPhotos,
  initialNextCursor,
  uploadsOpen,
}: EventGalleryProps) {
  const [photos, setPhotos] = useState<PublicPhotoItem[]>(initialPhotos);
  const [nextCursor, setNextCursor] = useState<string | null>(
    initialNextCursor
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        cursor: nextCursor,
        limit: "24",
      });
      const res = await fetch(`/api/events/${slug}/photos?${params}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Failed to load more photographs");
      }

      const data = (await res.json()) as {
        items: PublicPhotoItem[];
        nextCursor: string | null;
      };

      setPhotos((prev) => [...prev, ...data.items]);
      setNextCursor(data.nextCursor);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load more photographs"
      );
    } finally {
      setLoadingMore(false);
    }
  }

  if (photos.length === 0) {
    return (
      <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
        <Images className="h-10 w-10 text-muted-foreground/60" />
        <h2 className="text-lg font-medium">No photographs yet</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          {uploadsOpen
            ? "Be the first to share photographs from this event."
            : "Approved photographs from this event will appear here."}
        </p>
        {uploadsOpen && (
          <Link
            href={`/events/${slug}/upload`}
            className={buttonVariants({ className: "mt-2" })}
          >
            <Upload className="mr-1.5 h-4 w-4" />
            Upload Photos
          </Link>
        )}
      </section>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
        {photos.map((photo, index) => (
          <div
            key={photo.id}
            className="group relative aspect-square overflow-hidden rounded-lg bg-muted"
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(index)}
              aria-label={`Preview ${photo.original_filename}`}
              className="h-full w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.thumbnail_url}
                alt={photo.original_filename}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </button>

            <a
              href={`/api/photos/${photo.id}/download`}
              aria-label={`Download ${photo.original_filename}`}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-2 right-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white opacity-90 transition-opacity hover:bg-black/85 sm:opacity-0 sm:group-hover:opacity-100"
            >
              <Download className="h-4 w-4" />
            </a>
          </div>
        ))}
      </div>

      {error && (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-center text-sm">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={handleLoadMore}>
            Retry
          </Button>
        </div>
      )}

      {nextCursor && (
        <div className="flex justify-center pt-4">
          <Button
            variant="outline"
            onClick={handleLoadMore}
            disabled={loadingMore}
            className="min-w-40"
          >
            {loadingMore ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading...
              </>
            ) : (
              "Load More"
            )}
          </Button>
        </div>
      )}

      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={photos}
          currentIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
        />
      )}
    </>
  );
}
