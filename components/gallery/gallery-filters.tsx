"use client";

import { X } from "lucide-react";
import type { AlbumFilterItem } from "@/services/albums";
import styles from "@/components/public-ui.module.css";

export interface GalleryFilters {
  albumSlug: string | null;
  capturedFrom: string;
  capturedTo: string;
}

export const EMPTY_FILTERS: GalleryFilters = {
  albumSlug: null,
  capturedFrom: "",
  capturedTo: "",
};

function filtersAreEmpty(f: GalleryFilters): boolean {
  return !f.albumSlug && !f.capturedFrom && !f.capturedTo;
}

interface GalleryFilterBarProps {
  albums: AlbumFilterItem[];
  filters: GalleryFilters;
  onChange: (filters: GalleryFilters) => void;
}

export function GalleryFilterBar({
  albums,
  filters,
  onChange,
}: GalleryFilterBarProps) {
  if (albums.length === 0) return null;

  function setAlbum(slug: string | null) {
    onChange({ ...filters, albumSlug: slug });
  }

  function setDateFrom(value: string) {
    onChange({ ...filters, capturedFrom: value });
  }

  function setDateTo(value: string) {
    onChange({ ...filters, capturedTo: value });
  }

  function clearAll() {
    onChange(EMPTY_FILTERS);
  }

  const hasDateFilters = Boolean(filters.capturedFrom || filters.capturedTo);

  return (
    <div className={styles.filterBar} role="search" aria-label="Filter photographs">
      {/* Album pills */}
      <div className={styles.albumPills} role="group" aria-label="Filter by album">
        <button
          type="button"
          onClick={() => setAlbum(null)}
          className={`${styles.albumPill} ${!filters.albumSlug ? styles.albumPillActive : ""}`}
          aria-pressed={!filters.albumSlug}
        >
          All photos
        </button>
        {albums.map((album) => (
          <button
            key={album.id}
            type="button"
            onClick={() => setAlbum(album.slug)}
            className={`${styles.albumPill} ${filters.albumSlug === album.slug ? styles.albumPillActive : ""}`}
            aria-pressed={filters.albumSlug === album.slug}
          >
            {album.name}
          </button>
        ))}
      </div>

      {/* Date range row */}
      <div className={styles.dateFilters}>
        <label className={styles.dateLabel}>
          <span className={styles.dateLabelText}>From</span>
          <input
            type="date"
            className={styles.dateInput}
            value={filters.capturedFrom ? filters.capturedFrom.slice(0, 10) : ""}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Captured from date"
          />
        </label>
        <label className={styles.dateLabel}>
          <span className={styles.dateLabelText}>To</span>
          <input
            type="date"
            className={styles.dateInput}
            value={filters.capturedTo ? filters.capturedTo.slice(0, 10) : ""}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Captured to date"
          />
        </label>
        {!filtersAreEmpty(filters) && (
          <button
            type="button"
            onClick={clearAll}
            className={styles.filterClear}
            aria-label="Clear all filters"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
            Clear
          </button>
        )}
        {!hasDateFilters && filtersAreEmpty(filters) && (
          <span className={styles.dateHint}>
            Only photos with a recorded capture date are matched by date.
          </span>
        )}
      </div>
    </div>
  );
}
