"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Download, Images, Loader2, Upload } from "lucide-react";
import {
  GalleryFilterBar,
  EMPTY_FILTERS,
  type GalleryFilters,
} from "@/components/gallery/gallery-filters";
import { PhotoLightbox } from "@/components/gallery/photo-lightbox";
import { Button, buttonVariants } from "@/components/ui/button";
import type { AlbumFilterItem } from "@/services/albums";
import type { PublicPhotoItem } from "@/services/photos";
import styles from "@/components/public-ui.module.css";

interface EventGalleryProps {
  slug: string;
  initialPhotos: PublicPhotoItem[];
  initialNextCursor: string | null;
  uploadsOpen: boolean;
  albums?: AlbumFilterItem[];
  onUpload?: () => void;
  onLightboxChange?: (open: boolean) => void;
  refreshSignal?: number;
}

function buildPhotoUrl(
  slug: string,
  filters: GalleryFilters,
  cursor: string | null
): string {
  const params = new URLSearchParams({ limit: "24" });
  if (cursor) params.set("cursor", cursor);
  if (filters.albumSlug) params.set("album", filters.albumSlug);
  if (filters.capturedFrom) params.set("capturedFrom", filters.capturedFrom);
  if (filters.capturedTo) params.set("capturedTo", filters.capturedTo);
  return `/api/events/${slug}/photos?${params}`;
}

export function EventGallery({
  slug,
  initialPhotos,
  initialNextCursor,
  uploadsOpen,
  albums = [],
  onUpload,
  onLightboxChange,
  refreshSignal = 0,
}: EventGalleryProps) {
  const [photos, setPhotos] = useState<PublicPhotoItem[]>(initialPhotos);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorAction, setErrorAction] = useState<"refresh" | "load-more" | "filter" | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const [filters, setFilters] = useState<GalleryFilters>(EMPTY_FILTERS);
  const [filterVersion, setFilterVersion] = useState(0);
  const [viewMode, setViewMode] = useState<"albums" | "photos">(
    albums.length > 0 ? "albums" : "photos"
  );

  const fetchGenRef = useRef(0);
  const filtersRef = useRef(filters);
  useEffect(() => { filtersRef.current = filters; });

  function handleOpenLightbox(index: number) {
    setLightboxIndex(index);
    onLightboxChange?.(true);
  }

  const handleCloseLightbox = useCallback(() => {
    setLightboxIndex(null);
    onLightboxChange?.(false);
  }, [onLightboxChange]);

  function handleFilterChange(newFilters: GalleryFilters) {
    setFilters(newFilters);
    setPhotos([]);
    setNextCursor(null);
    setFiltering(true);
    setError(null);
    setErrorAction(null);
    setLightboxIndex(null);
    onLightboxChange?.(false);
    setFilterVersion((v) => v + 1);
  }

  function handleAlbumSelect(albumSlug: string | null) {
    if (filters.albumSlug !== albumSlug) {
      handleFilterChange({ ...EMPTY_FILTERS, albumSlug });
    }
    setViewMode("photos");
  }

  function handleBackToAlbums() {
    setViewMode("albums");
  }

  useEffect(() => {
    if (filterVersion === 0) return;

    const gen = ++fetchGenRef.current;

    fetch(buildPhotoUrl(slug, filters, null), { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as {
          items?: PublicPhotoItem[];
          nextCursor?: string | null;
          error?: string;
        } | null;
        if (gen !== fetchGenRef.current) return;
        if (!res.ok) throw new Error(body?.error ?? "Failed to load photographs");
        setPhotos(body?.items ?? []);
        setNextCursor(body?.nextCursor ?? null);
      })
      .catch((err: unknown) => {
        if (gen !== fetchGenRef.current) return;
        setErrorAction("filter");
        setError(err instanceof Error ? err.message : "Failed to load photographs");
      })
      .finally(() => {
        if (gen === fetchGenRef.current) setFiltering(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterVersion, slug]);

  useEffect(() => {
    if (refreshSignal === 0) return;

    const gen = ++fetchGenRef.current;
    const currentFilters = filtersRef.current;
    fetch(buildPhotoUrl(slug, currentFilters, null), { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as {
          items?: PublicPhotoItem[];
          nextCursor?: string | null;
          error?: string;
        } | null;
        if (gen !== fetchGenRef.current) return;
        if (!res.ok) throw new Error(body?.error ?? "Failed to refresh photographs");
        setPhotos(body?.items ?? []);
        setNextCursor(body?.nextCursor ?? null);
      })
      .catch((err: unknown) => {
        if (gen !== fetchGenRef.current) return;
        setErrorAction("refresh");
        setError(
          err instanceof Error ? err.message : "Failed to refresh photographs"
        );
      });
  }, [refreshSignal, slug]);

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return;

    const gen = ++fetchGenRef.current;
    setLoadingMore(true);
    setError(null);
    setErrorAction(null);

    try {
      const res = await fetch(buildPhotoUrl(slug, filtersRef.current, nextCursor));
      const body = (await res.json().catch(() => null)) as {
        items?: PublicPhotoItem[];
        nextCursor?: string | null;
        error?: string;
      } | null;
      if (gen !== fetchGenRef.current) return;
      if (!res.ok) throw new Error(body?.error ?? "Failed to load more photographs");
      setPhotos((prev) => [...prev, ...(body?.items ?? [])]);
      setNextCursor(body?.nextCursor ?? null);
    } catch (err) {
      if (gen !== fetchGenRef.current) return;
      setErrorAction("load-more");
      setError(err instanceof Error ? err.message : "Failed to load more photographs");
    } finally {
      if (gen === fetchGenRef.current) setLoadingMore(false);
    }
  }

  function handleRetryError() {
    if (errorAction === "refresh") {
      const gen = ++fetchGenRef.current;
      setError(null);
      setErrorAction(null);
      const currentFilters = filtersRef.current;
      fetch(buildPhotoUrl(slug, currentFilters, null), { cache: "no-store" })
        .then(async (res) => {
          const body = (await res.json().catch(() => null)) as {
            items?: PublicPhotoItem[];
            nextCursor?: string | null;
            error?: string;
          } | null;
          if (gen !== fetchGenRef.current) return;
          if (!res.ok) throw new Error(body?.error ?? "Failed to refresh photographs");
          setPhotos(body?.items ?? []);
          setNextCursor(body?.nextCursor ?? null);
        })
        .catch((err: unknown) => {
          if (gen !== fetchGenRef.current) return;
          setErrorAction("refresh");
          setError(err instanceof Error ? err.message : "Failed to refresh photographs");
        });
      return;
    }
    if (errorAction === "filter") {
      setFilterVersion((v) => v + 1);
      return;
    }
    void handleLoadMore();
  }

  // ── Album listing view ───────────────────────────────────────
  if (viewMode === "albums" && albums.length > 0) {
    return (
      <div className={styles.albumGrid}>
        <button
          type="button"
          onClick={() => handleAlbumSelect(null)}
          className={`${styles.albumCard} ${styles.albumCardAll}`}
        >
          <Images className={styles.albumCardIcon} aria-hidden />
          <span className={styles.albumCardName}>All photos</span>
          <span className={styles.albumCardMeta}>View all photographs</span>
          <ChevronRight className={styles.albumCardArrow} aria-hidden />
        </button>
        {albums.map((album) => (
          <button
            key={album.id}
            type="button"
            onClick={() => handleAlbumSelect(album.slug)}
            className={styles.albumCard}
          >
            <span className={styles.albumCardName}>{album.name}</span>
            <span className={styles.albumCardMeta}>
              {album.approved_photo_count}{" "}
              {album.approved_photo_count === 1 ? "photograph" : "photographs"}
            </span>
            <ChevronRight className={styles.albumCardArrow} aria-hidden />
          </button>
        ))}
      </div>
    );
  }

  // ── Photos view ──────────────────────────────────────────────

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

  const filterBar = albums.length > 0 ? (
    <GalleryFilterBar albums={albums} filters={filters} onChange={handleFilterChange} />
  ) : null;

  const backButton = albums.length > 0 ? (
    <button
      type="button"
      onClick={handleBackToAlbums}
      className={styles.backToAlbums}
    >
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
      Albums
    </button>
  ) : null;

  if (filtering) {
    return (
      <>
        {backButton}
        {filterBar}
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          <span>Loading photographs…</span>
        </div>
      </>
    );
  }

  if (photos.length === 0) {
    return (
      <>
        {backButton}
        {filterBar}
        <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <Images className="h-10 w-10 text-muted-foreground/60" />
          <h3 className="text-2xl font-medium">No photographs yet</h3>
          <p className="max-w-sm text-base text-muted-foreground">
            {filterVersion > 0
              ? "No photographs match the current filters."
              : uploadsOpen
              ? "Be the first to share photographs from this event."
              : "Approved photographs from this event will appear here."}
          </p>
          {uploadsOpen &&
            filterVersion === 0 &&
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
      </>
    );
  }

  return (
    <>
      {backButton}
      {filterBar}
      <div className={styles.masonry}>
        {photos.map((photo, index) => (
          <div key={photo.id} className={styles.photo}>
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
                style={{
                  aspectRatio:
                    photo.width && photo.height
                      ? `${photo.width} / ${photo.height}`
                      : undefined,
                }}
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
