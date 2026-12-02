"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EventAlbumSummary } from "@/services/albums";

const inputClass =
  "h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function AdminAlbumManager({
  eventId,
  albums,
  onAlbumsChange,
}: {
  eventId: string;
  albums: EventAlbumSummary[];
  onAlbumsChange: (albums: EventAlbumSummary[]) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<EventAlbumSummary | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;

    setBusy(true);
    setFeedback(null);

    try {
      const payload: Record<string, unknown> = { name: name.trim() };
      if (slug.trim()) payload.slug = slug.trim();
      if (description.trim()) payload.description = description.trim();

      const res = await fetch(`/api/admin/events/${eventId}/albums`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => null)) as {
        album?: EventAlbumSummary;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to create album");
      }

      if (data?.album) {
        onAlbumsChange([
          ...albums,
          { ...data.album, total_photo_count: 0, approved_photo_count: 0 },
        ]);
      }
      setName("");
      setSlug("");
      setDescription("");
      setFeedback({ type: "success", text: "Album created." });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to create album",
      });
    } finally {
      setBusy(false);
    }
  }

  function startEdit(album: EventAlbumSummary) {
    setEditingId(album.id);
    setEditName(album.name);
    setEditSlug(album.slug);
    setEditDescription(album.description ?? "");
    setFeedback(null);
  }

  async function handleUpdate(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !editingId) return;

    setBusy(true);
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/admin/events/${eventId}/albums/${editingId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: editName.trim(),
            slug: editSlug.trim(),
            description: editDescription.trim() || null,
          }),
        }
      );

      const data = (await res.json().catch(() => null)) as {
        album?: EventAlbumSummary;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to update album");
      }

      if (data?.album) {
        const updatedAlbum = data.album;
        onAlbumsChange(
          albums.map((album) =>
            album.id === editingId
              ? {
                  ...album,
                  ...updatedAlbum,
                  total_photo_count: album.total_photo_count,
                  approved_photo_count: album.approved_photo_count,
                }
              : album
          )
        );
      }
      setEditingId(null);
      setFeedback({ type: "success", text: "Album updated." });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update album",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || busy) return;

    setBusy(true);
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/admin/events/${eventId}/albums/${deleteTarget.id}`,
        { method: "DELETE" }
      );

      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to delete album");
      }

      onAlbumsChange(albums.filter((a) => a.id !== deleteTarget.id));
      setDeleteTarget(null);
      setFeedback({
        type: "success",
        text: "Album deleted. Its photographs are now unassigned.",
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete album",
      });
    } finally {
      setBusy(false);
    }
  }

  async function moveAlbum(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= albums.length || busy) return;

    const previous = albums;
    const next = [...albums];
    [next[index], next[target]] = [next[target], next[index]];
    onAlbumsChange(next);
    setBusy(true);
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/admin/events/${eventId}/albums/reorder`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ albumIds: next.map((album) => album.id) }),
        }
      );

      const data = (await res.json().catch(() => null)) as {
        albums?: EventAlbumSummary[];
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to reorder albums");
      }

      if (data?.albums) {
        onAlbumsChange(data.albums);
      }
      router.refresh();
    } catch (err) {
      onAlbumsChange(previous);
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to reorder albums",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Activity Albums</h2>
          <p className="text-xs text-muted-foreground">
            Group photographs into event-scoped activities. Existing photographs
            stay unassigned until you add them.
          </p>
        </div>
        <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
          {albums.length} {albums.length === 1 ? "album" : "albums"}
        </span>
      </div>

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

      <form
        onSubmit={handleCreate}
        className="grid gap-3 rounded-lg border bg-background/60 p-3 sm:grid-cols-[1fr_1fr_1.4fr_auto]"
      >
        <label className="flex flex-col gap-1 text-xs font-medium">
          Album name *
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Sunday Service"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Slug (optional)
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="sunday-service"
            className={`${inputClass} font-mono`}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Description (optional)
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description"
            className={inputClass}
          />
        </label>
        <div className="flex items-end">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-1.5 h-4 w-4" />
            )}
            Add Album
          </Button>
        </div>
      </form>

      {albums.length === 0 ? (
        <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
          No albums yet. Create one above to start classifying photographs.
        </div>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {albums.map((album, index) => (
            <li key={album.id} className="p-3">
              {editingId === album.id ? (
                <form
                  onSubmit={handleUpdate}
                  className="grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto]"
                >
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className={inputClass}
                    aria-label="Album name"
                  />
                  <input
                    type="text"
                    required
                    value={editSlug}
                    onChange={(e) => setEditSlug(e.target.value)}
                    className={`${inputClass} font-mono`}
                    aria-label="Album slug"
                  />
                  <input
                    type="text"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className={inputClass}
                    aria-label="Album description"
                  />
                  <div className="flex items-center gap-2">
                    <Button type="submit" size="sm" disabled={busy}>
                      {busy && (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      )}
                      Save
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingId(null)}
                      disabled={busy}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{album.name}</span>
                      <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {album.slug}
                      </code>
                      <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                        {album.approved_photo_count} published /{" "}
                        {album.total_photo_count} total
                      </span>
                    </div>
                    {album.description && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {album.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Move ${album.name} up`}
                      disabled={index === 0 || busy}
                      onClick={() => void moveAlbum(index, -1)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Move ${album.name} down`}
                      disabled={index === albums.length - 1 || busy}
                      onClick={() => void moveAlbum(index, 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => startEdit(album)}
                      disabled={busy}
                    >
                      <Pencil className="mr-1 h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => setDeleteTarget(album)}
                      disabled={busy}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="flex w-full max-w-md flex-col gap-4 rounded-xl border bg-background p-6 shadow-lg">
            <h3 className="text-lg font-semibold">Delete Album?</h3>
            <p className="text-sm text-muted-foreground">
              <strong>{deleteTarget.name}</strong> will be deleted. Its{" "}
              {deleteTarget.total_photo_count} photograph(s) will remain in the
              event and become unassigned. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy}
                onClick={() => void handleDelete()}
              >
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Confirm Delete
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
