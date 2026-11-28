"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, Images, Loader2, Upload } from "lucide-react";
import { PhotoLightbox } from "@/components/gallery/photo-lightbox";
import { Button, buttonVariants } from "@/components/ui/button";
import type { PublicPhotoItem } from "@/services/photos";
import styles from "@/components/public-ui.module.css";

interface EventGalleryProps {
  slug: string;
  initialPhotos: PublicPhotoItem[];
  initialNextCursor: string | null;
  uploadsOpen: boolean;
  onUpload?: () => void;
  onLightboxChange?: (open: boolean) => void;
  refreshSignal?: number;
}

export function EventGallery({
  slug,
  initialPhotos,
  initialNextCursor,
  uploadsOpen,
  onUpload,
  onLightboxChange,
  refreshSignal = 0,
}: EventGalleryProps) {
  const [photos, setPhotos] = useState<PublicPhotoItem[]>(initialPhotos);
  const [nextCursor, setNextCursor] = useState<string | null>(
    initialNextCursor
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorAction, setErrorAction] = useState<"refresh" | "load-more" | null>(
    null
  );
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  function handleOpenLightbox(index: number) {
    setLightboxIndex(index);
    onLightboxChange?.(true);
  }

  const handleCloseLightbox = useCallback(() => {
    setLightboxIndex(null);
    onLightboxChange?.(false);
  }, [onLightboxChange]);

  useEffect(() => {
    if (refreshSignal === 0) return;
    let cancelled = false;

    async function refreshGallery() {
      setError(null);
      setErrorAction(null);
      try {
        const res = await fetch(`/api/events/${slug}/photos?limit=24`, {
          cache: "no-store",
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error || "Failed to refresh photographs");
        }
        const data = (await res.json()) as {
          items: PublicPhotoItem[];
          nextCursor: string | null;
        };
        if (!cancelled) {
          setPhotos(data.items);
          setNextCursor(data.nextCursor);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorAction("refresh");
          setError(
            err instanceof Error ? err.message : "Failed to refresh photographs"
          );
        }
      }
    }

    void refreshGallery();
    return () => {
      cancelled = true;
    };
  }, [refreshSignal, refreshAttempt, slug]);

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    setErrorAction(null);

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
      setErrorAction("load-more");
      setError(
        err instanceof Error ? err.message : "Failed to load more photographs"
      );
    } finally {
      setLoadingMore(false);
    }
  }

  function handleRetryError() {
    if (errorAction === "refresh") {
      setRefreshAttempt((value) => value + 1);
      return;
    }
    void handleLoadMore();
  }

  const galleryError = error ? (
    <div
      role="alert"
      className="flex w-full max-w-md flex-col items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-center text-sm"
    >
      <p className="text-destructive">{error}</p>
      <Button variant="outline" size="sm" onClick={handleRetryError}>
        Retry
      </Button>
    </div>
  ) : null;

  if (photos.length === 0) {
    return (
      <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
        <Images className="h-10 w-10 text-muted-foreground/60" />
        <h3 className="text-2xl font-medium">No photographs yet</h3>
        <p className="max-w-sm text-base text-muted-foreground">
          {uploadsOpen
            ? "Be the first to share photographs from this event."
            : "Approved photographs from this event will appear here."}
        </p>
        {uploadsOpen &&
          (onUpload ? (
            <button
              type="button"
              onClick={onUpload}
              className={buttonVariants({ className: "mt-2" })}
            >
              <Upload className="mr-1.5 h-4 w-4" />
              Upload Photos
            </button>
          ) : (
            <Link
              href={`/events/${slug}/upload`}
              className={buttonVariants({ className: "mt-2" })}
            >
              <Upload className="mr-1.5 h-4 w-4" />
              Upload Photos
            </Link>
          ))}
        {galleryError}
      </section>
    );
  }

  return (
    <>
      <div className={styles.masonry}>
        {photos.map((photo, index) => (
          <div
            key={photo.id}
            className={styles.photo}
          >
            <button
              type="button"
              onClick={() => handleOpenLightbox(index)}
              aria-label={`Preview ${photo.original_filename}`}
              className={styles.photoPreview}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.thumbnail_url}
                alt={photo.original_filename}
                loading="lazy"
                width={photo.width ?? undefined}
                height={photo.height ?? undefined}
                style={{ aspectRatio: photo.width && photo.height ? `${photo.width} / ${photo.height}` : undefined }}
              />
            </button>

            <a
              href={`/api/photos/${photo.id}/download`}
              aria-label={`Download ${photo.original_filename}`}
              onClick={(e) => e.stopPropagation()}
              className={styles.photoDownload}
            >
              <Download className="h-4 w-4" />
            </a>
          </div>
        ))}
      </div>

      {galleryError}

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
          onClose={handleCloseLightbox}
          onChangeIndex={setLightboxIndex}
        />
      )}
    </>
  );
}
