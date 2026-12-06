"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  Download,
  EyeOff,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PhotoUploader } from "@/components/upload/photo-uploader";
import type { EventAlbumSummary } from "@/services/albums";
import type { AdminPhotoItem } from "@/services/photos";
import type { PhotoStatus } from "@/types/database";

type FilterValue = "all" | PhotoStatus;

const STATUS_FILTERS: Array<{ value: FilterValue; label: string }> = [
  { value: "all", label: "All" },
  { value: "approved", label: "Published" },
  { value: "suspended", label: "Suspended" },
  { value: "failed", label: "Failed" },
];

export function AdminPhotoManager({
  eventId,
  eventSlug,
  eventName,
  initialCoverPhotoId,
  initialPhotos,
  initialNextCursor,
  albums,
  onAlbumsChange,
}: {
  eventId: string;
  eventSlug: string;
  eventName: string;
  initialCoverPhotoId: string | null;
  initialPhotos: AdminPhotoItem[];
  initialNextCursor: string | null;
  albums: EventAlbumSummary[];
  onAlbumsChange: (albums: EventAlbumSummary[]) => void;
}) {
  const router = useRouter();
  const [photos, setPhotos] = useState<AdminPhotoItem[]>(initialPhotos);
  const [nextCursor, setNextCursor] = useState<string | null>(
    initialNextCursor
  );
  const [statusFilter, setStatusFilter] = useState<FilterValue>("all");
  const [coverPhotoId, setCoverPhotoId] = useState<string | null>(
    initialCoverPhotoId
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedAlbumId, setSelectedAlbumId] = useState("");
  const [captureTime, setCaptureTime] = useState("");
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [showUploader, setShowUploader] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<AdminPhotoItem | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);

  async function fetchPhotos(filter: FilterValue, cursor?: string | null) {
    setLoading(true);
    setFeedback(null);
    try {
      const params = new URLSearchParams({ limit: "24" });
      if (filter !== "all") params.set("status", filter);
      if (cursor) params.set("cursor", cursor);

      const res = await fetch(`/api/admin/events/${eventId}/photos?${params}`);
      const data = (await res.json().catch(() => null)) as {
        items?: AdminPhotoItem[];
        nextCursor?: string | null;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to load photographs");
      }

      if (cursor) {
        setPhotos((prev) => [...prev, ...(data?.items ?? [])]);
      } else {
        setPhotos(data?.items ?? []);
        setSelectedIds(new Set());
      }
      setNextCursor(data?.nextCursor ?? null);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load photographs",
      });
    } finally {
      setLoading(false);
    }
  }

  function handleFilterChange(next: FilterValue) {
    setStatusFilter(next);
    void fetchPhotos(next, null);
  }

  async function refreshAlbums() {
    const res = await fetch(`/api/admin/events/${eventId}/albums`);
    const data = (await res.json().catch(() => null)) as {
      albums?: EventAlbumSummary[];
    } | null;
    if (res.ok && data?.albums) {
      onAlbumsChange(data.albums);
    }
  }

  function toggleSelect(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);

    setSelectedIds(next);

    if (next.size === 1) {
      const only = photos.find((photo) => photo.id === Array.from(next)[0]);
      setCaptureTime(only?.captured_at ? only.captured_at.slice(0, 16) : "");
    }
  }

  function selectAllLoaded() {
    setSelectedIds(new Set(photos.map((p) => p.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleBulkAction(action: "suspend" | "restore" | "delete") {
    const photoIds = Array.from(selectedIds);
    if (photoIds.length === 0 || actionBusy) return;

    setActionBusy(true);
    setFeedback(null);

    try {
      const endpoint =
        action === "delete"
          ? "/api/admin/photos"
          : `/api/admin/photos/${action}`;
      const method = action === "delete" ? "DELETE" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds }),
      });

      const data = (await res.json().catch(() => null)) as {
        updatedCount?: number;
        deletedCount?: number;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || `Failed to ${action} photographs`);
      }

      const count =
        action === "delete" ? data?.deletedCount ?? 0 : data?.updatedCount ?? 0;

      setConfirmDeleteOpen(false);
      setSelectedIds(new Set());
      setFeedback({
        type: "success",
        text:
          action === "delete"
            ? `Deleted ${count} photograph(s).`
            : `${action === "suspend" ? "Suspended" : "Restored"} ${count} photograph(s).`,
      });
      await fetchPhotos(statusFilter, null);
      await refreshAlbums();
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Action failed",
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSetCover(photoId: string) {
    if (actionBusy) return;
    setActionBusy(true);
    setFeedback(null);

    try {
      const res = await fetch(`/api/admin/events/${eventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cover_photo_id: photoId }),
      });

      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to set cover photograph");
      }

      setCoverPhotoId(photoId);
      setFeedback({
        type: "success",
        text: "Event cover photograph updated.",
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to set cover photograph",
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAssignAlbum(albumId: string | null) {
    const photoIds = Array.from(selectedIds);
    if (photoIds.length === 0 || actionBusy) return;

    setActionBusy(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/photos/album", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, photoIds, albumId }),
      });

      const data = (await res.json().catch(() => null)) as {
        updatedCount?: number;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to update album assignment");
      }

      setFeedback({
        type: "success",
        text:
          albumId === null
            ? `Removed ${data?.updatedCount ?? 0} photograph(s) from their album.`
            : `Assigned ${data?.updatedCount ?? 0} photograph(s) to the album.`,
      });
      setSelectedIds(new Set());
      await fetchPhotos(statusFilter, null);
      await refreshAlbums();
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to update album assignment",
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCaptureTime(clear: boolean) {
    const photoIds = Array.from(selectedIds);
    if (photoIds.length === 0 || actionBusy) return;
    if (!clear && !captureTime) {
      setFeedback({
        type: "error",
        text: "Choose a capture time before applying.",
      });
      return;
    }

    setActionBusy(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/photos/capture-time", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          photoIds,
          capturedAt: clear ? null : captureTime,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        updatedCount?: number;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to update capture time");
      }

      setFeedback({
        type: "success",
        text: clear
          ? `Cleared capture time for ${data?.updatedCount ?? 0} photograph(s).`
          : `Updated capture time for ${data?.updatedCount ?? 0} photograph(s).`,
      });
      setCaptureTime("");
      setSelectedIds(new Set());
      await fetchPhotos(statusFilter, null);
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error ? err.message : "Failed to update capture time",
      });
    } finally {
      setActionBusy(false);
    }
  }

  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState("");

  async function handleBulkDownload() {
    const photoIds = Array.from(selectedIds);
    if (photoIds.length === 0 || downloadBusy) return;

    setDownloadBusy(true);
    setDownloadProgress("Preparing download links...");
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/photos/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds }),
      });

      const data = (await res.json().catch(() => null)) as {
        files?: Array<{ url: string; filename: string }>;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to get download URLs");
      }

      const files = data?.files ?? [];
      if (files.length === 0) {
        throw new Error("No downloadable photographs found");
      }

      if (files.length === 1) {
        setDownloadProgress("Downloading...");
        const a = document.createElement("a");
        a.href = files[0].url;
        a.download = files[0].filename;
        a.click();
        setFeedback({ type: "success", text: "Download started." });
        setDownloadBusy(false);
        setDownloadProgress("");
        return;
      }

      const { zipSync } = await import("fflate");

      const zipData: Record<string, Uint8Array> = {};
      let done = 0;

      const batchSize = 6;
      for (let i = 0; i < files.length; i += batchSize) {
        const batch = files.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(async (file) => {
            const response = await fetch(file.url);
            if (!response.ok) throw new Error(`Failed to fetch ${file.filename}`);
            const buffer = await response.arrayBuffer();
            return { filename: file.filename, data: new Uint8Array(buffer) };
          })
        );

        for (const result of results) {
          zipData[result.filename] = result.data;
          done++;
          setDownloadProgress(
            `Downloading ${done}/${files.length} photographs...`
          );
        }
      }

      setDownloadProgress("Creating ZIP file...");
      const zipped = zipSync(zipData);

      const blob = new Blob([zipped], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${eventName.replace(/[^a-zA-Z0-9_-]/g, "_")}_photos.zip`;
      a.click();
      URL.revokeObjectURL(url);

      setFeedback({
        type: "success",
        text: `Downloaded ${files.length} photograph(s) as ZIP.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Download failed",
      });
    } finally {
      setDownloadBusy(false);
      setDownloadProgress("");
    }
  }

  const selectedArray = Array.from(selectedIds);
  const albumsById = new Map(albums.map((album) => [album.id, album]));
  const activeAlbumId = albumsById.has(selectedAlbumId) ? selectedAlbumId : "";
  const singleSelectedPhoto =
    selectedArray.length === 1
      ? photos.find((p) => p.id === selectedArray[0]) ?? null
      : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((filter) => (
            <Button
              key={filter.value}
              type="button"
              size="sm"
              variant={statusFilter === filter.value ? "default" : "outline"}
              onClick={() => handleFilterChange(filter.value)}
            >
              {filter.label}
            </Button>
          ))}
        </div>

        <Button
          type="button"
          size="sm"
          variant={showUploader ? "outline" : "default"}
          onClick={() => setShowUploader((v) => !v)}
        >
          <Upload className="mr-1.5 h-4 w-4" />
          {showUploader ? "Hide Uploader" : "Direct Admin Upload"}
        </Button>
      </div>

      {showUploader && (
        <div className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="mb-3">
            <h2 className="text-base font-semibold">
              Direct Administrator Upload
            </h2>
            <p className="text-xs text-muted-foreground">
              Upload up to 100 photographs at once. Successfully processed
              admin uploads are automatically approved.
            </p>
          </div>
          <PhotoUploader
            slug={eventSlug}
            eventName={eventName}
            mode="admin"
            onBatchComplete={() => {
              void fetchPhotos(statusFilter, null);
              router.refresh();
            }}
          />
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-lg border p-3 text-sm ${
            feedback.type === "error"
              ? "border-destructive/30 bg-destructive/5 text-destructive"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium">
            {selectedIds.size} selected
          </span>
          {photos.length > 0 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={selectAllLoaded}
              >
                Select All ({photos.length})
              </Button>
              {selectedIds.size > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={clearSelection}
                >
                  Clear
                </Button>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selectedIds.size === 0 || actionBusy}
            onClick={() => void handleBulkAction("suspend")}
          >
            <EyeOff className="mr-1 h-4 w-4" />
            Suspend
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selectedIds.size === 0 || actionBusy}
            onClick={() => void handleBulkAction("restore")}
          >
            <RotateCcw className="mr-1 h-4 w-4" />
            Restore
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selectedIds.size === 0 || downloadBusy}
            onClick={() => void handleBulkDownload()}
          >
            {downloadBusy ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-1 h-4 w-4" />
            )}
            {downloadProgress || "Download"}
          </Button>
          {singleSelectedPhoto && singleSelectedPhoto.thumbnail_key && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actionBusy}
              onClick={() => void handleSetCover(singleSelectedPhoto.id)}
            >
              <ImageIcon className="mr-1 h-4 w-4" />
              Set Cover
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={selectedIds.size === 0 || actionBusy}
            onClick={() => setConfirmDeleteOpen(true)}
          >
            <Trash2 className="mr-1 h-4 w-4" />
            Delete
          </Button>
        </div>
      </div>

      <div className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Album assignment
            <select
              value={activeAlbumId}
              onChange={(e) => setSelectedAlbumId(e.target.value)}
              className="h-9 min-w-40 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Choose an album…</option>
              {albums.map((album) => (
                <option key={album.id} value={album.id}>
                  {album.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selectedIds.size === 0 || actionBusy || !activeAlbumId}
            onClick={() => void handleAssignAlbum(activeAlbumId)}
          >
            <FolderPlus className="mr-1 h-4 w-4" />
            Assign
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selectedIds.size === 0 || actionBusy}
            onClick={() => void handleAssignAlbum(null)}
          >
            Remove from album
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Capture time (wall clock)
            <input
              type="datetime-local"
              value={captureTime}
              onChange={(e) => setCaptureTime(e.target.value)}
              className="h-9 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selectedIds.size === 0 || actionBusy || !captureTime}
            onClick={() => void handleCaptureTime(false)}
          >
            <CalendarClock className="mr-1 h-4 w-4" />
            Set
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={selectedIds.size === 0 || actionBusy}
            onClick={() => void handleCaptureTime(true)}
          >
            Clear
          </Button>
          {singleSelectedPhoto && (
            <span className="pb-1.5 text-[11px] text-muted-foreground">
              Current:{" "}
              {singleSelectedPhoto.captured_at
                ? singleSelectedPhoto.captured_at.replace("T", " ").slice(0, 16)
                : "unknown"}
            </span>
          )}
        </div>
      </div>

      {loading && photos.length === 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="aspect-square animate-pulse rounded-lg bg-muted"
            />
          ))}
        </div>
      ) : photos.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card py-14 text-center text-sm text-muted-foreground">
          No photographs match the selected filter.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {photos.map((photo) => {
            const isSelected = selectedIds.has(photo.id);
            const isCover = coverPhotoId === photo.id;
            return (
              <div
                key={photo.id}
                className={`group relative flex flex-col overflow-hidden rounded-lg border bg-card ${
                  isSelected ? "ring-2 ring-primary" : ""
                }`}
              >
                <div className="relative aspect-square bg-muted">
                  {photo.thumbnail_url ? (
                    <button
                      type="button"
                      onClick={() => setPreviewPhoto(photo)}
                      className="h-full w-full"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.thumbnail_url}
                        alt={photo.original_filename}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                      {photo.status}
                    </div>
                  )}

                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(photo.id)}
                    aria-label={`Select ${photo.original_filename}`}
                    className="absolute left-2 top-2 h-4 w-4 cursor-pointer rounded accent-primary"
                  />

                  {isCover && (
                    <span className="absolute right-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      Cover
                    </span>
                  )}

                  {photo.report_count > 0 && (
                    <span className="absolute bottom-2 left-2 rounded bg-destructive/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      Reported ({photo.report_count})
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-0.5 px-2 pt-1.5 text-[10px] text-muted-foreground">
                  <span className="truncate">
                    {photo.album_id && albumsById.has(photo.album_id)
                      ? albumsById.get(photo.album_id)?.name
                      : "Unassigned"}
                  </span>
                  <span className="truncate">
                    {photo.captured_at
                      ? photo.captured_at.replace("T", " ").slice(0, 16)
                      : "No capture time"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]">
                  <span className="truncate text-muted-foreground">
                    {photo.original_filename}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-medium ${
                      photo.status === "approved"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        : photo.status === "suspended"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                        : photo.status === "failed"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {photo.status === "approved" ? "published" : photo.status}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {nextCursor && (
        <div className="flex justify-center pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => void fetchPhotos(statusFilter, nextCursor)}
          >
            {loading && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Load More
          </Button>
        </div>
      )}

      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="flex w-full max-w-md flex-col gap-4 rounded-xl border bg-background p-6 shadow-lg">
            <h2 className="text-lg font-semibold">Delete Photographs?</h2>
            <p className="text-sm text-muted-foreground">
              This will permanently delete {selectedIds.size} selected{" "}
              {selectedIds.size === 1 ? "photograph" : "photographs"} and their
              stored image files from Cloudflare R2. This action cannot be
              undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={actionBusy}
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={actionBusy}
                onClick={() => void handleBulkAction("delete")}
              >
                {actionBusy && (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                )}
                Confirm Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {previewPhoto && previewPhoto.preview_url && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewPhoto(null)}
            aria-label="Close preview"
            className="absolute right-4 top-4 rounded-md bg-white/10 p-2 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewPhoto.preview_url}
            alt={previewPhoto.original_filename}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded object-contain"
          />
        </div>
      )}
    </div>
  );
}
