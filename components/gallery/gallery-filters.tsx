"use client";

import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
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
  const [dateOpen, setDateOpen] = useState(false);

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
    setDateOpen(false);
  }

  const hasDateFilters = Boolean(filters.capturedFrom || filters.capturedTo);
  const showDates = dateOpen || hasDateFilters;

  return (
    <div className={styles.filterBar} role="search" aria-label="Filter photographs">
      <div className={styles.filterRow}>
        <select
          className={styles.albumSelect}
          value={filters.albumSlug ?? ""}
          onChange={(e) => setAlbum(e.target.value || null)}
          aria-label="Filter by album"
        >
          <option value="">All photos</option>
          {albums.map((album) => (
            <option key={album.id} value={album.slug}>
              {album.name} ({album.approved_photo_count})
            </option>
          ))}
        </select>
        <div className={styles.filterActions}>
          {!filtersAreEmpty(filters) && (
            <button
              type="button"
              onClick={clearAll}
              className={styles.filterClear}
              aria-label="Clear all filters"
            >
              <X className="h-3 w-3" aria-hidden />
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setDateOpen((v) => !v)}
            className={`${styles.dateToggle} ${showDates ? styles.dateToggleActive : ""}`}
            aria-label={showDates ? "Hide date filters" : "Filter by date"}
            aria-expanded={showDates}
          >
            <SlidersHorizontal size={14} aria-hidden />
          </button>
        </div>
      </div>

      {showDates && (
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
        </div>
      )}
    </div>
  );
}
