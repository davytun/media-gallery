"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdminEventSummary } from "@/services/events";

interface EventFormProps {
  mode: "create" | "edit";
  initialEvent?: AdminEventSummary;
}

function toDateInputValue(value: string | undefined): string {
  if (!value) return "";
  return value.slice(0, 10);
}

function toDateTimeLocalValue(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function EventForm({ mode, initialEvent }: EventFormProps) {
  const router = useRouter();
  const [name, setName] = useState(initialEvent?.name ?? "");
  const [slug, setSlug] = useState(initialEvent?.slug ?? "");
  const [description, setDescription] = useState(
    initialEvent?.description ?? ""
  );
  const [eventDate, setEventDate] = useState(
    toDateInputValue(initialEvent?.event_date)
  );
  const [status, setStatus] = useState<"draft" | "published">(
    initialEvent?.status ?? "draft"
  );
  const [uploadsEnabled, setUploadsEnabled] = useState(
    initialEvent?.uploads_enabled ?? true
  );
  const [uploadDeadline, setUploadDeadline] = useState(
    toDateTimeLocalValue(initialEvent?.upload_deadline)
  );
  const [clearCover, setClearCover] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSavedMessage(null);

    try {
      const deadlineIso = uploadDeadline
        ? new Date(uploadDeadline).toISOString()
        : null;

      const payload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim() || null,
        event_date: eventDate,
        status,
        uploads_enabled: uploadsEnabled,
        upload_deadline: deadlineIso,
      };

      if (slug.trim()) {
        payload.slug = slug.trim();
      }
      if (mode === "edit" && clearCover) {
        payload.cover_photo_id = null;
      }

      const url =
        mode === "create"
          ? "/api/admin/events"
          : `/api/admin/events/${initialEvent!.id}`;
      const method = mode === "create" ? "POST" : "PATCH";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => null)) as {
        event?: { id: string };
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to save event");
      }

      if (mode === "create" && data?.event?.id) {
        router.push(`/admin/events/${data.event.id}`);
        router.refresh();
      } else {
        setSavedMessage("Event updated.");
        setClearCover(false);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save event");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-5 rounded-xl border bg-card p-5 sm:p-6"
    >
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {savedMessage && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
          {savedMessage}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Event Name *</span>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Harvest 2026"
            className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">
            URL Slug {mode === "create" ? "(optional)" : "*"}
          </span>
          <input
            type="text"
            required={mode === "edit"}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="harvest-2026"
            className="h-9 rounded-md border bg-background px-3 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>

      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">Description</span>
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Optional description shown on the event gallery page."
          className="rounded-md border bg-background p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Event Date *</span>
          <input
            type="date"
            required
            value={eventDate}
            onChange={(e) => setEventDate(e.target.value)}
            className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Publication Status</span>
          <select
            value={status}
            onChange={(e) =>
              setStatus(e.target.value as "draft" | "published")
            }
            className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="draft">Draft (Admins only)</option>
            <option value="published">Published (Public)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Upload Deadline (optional)</span>
          <input
            type="datetime-local"
            value={uploadDeadline}
            onChange={(e) => setUploadDeadline(e.target.value)}
            className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 text-sm">
        <input
          type="checkbox"
          checked={uploadsEnabled}
          onChange={(e) => setUploadsEnabled(e.target.checked)}
          className="h-4 w-4 rounded border-input accent-primary"
        />
        <span>Allow public photograph uploads for this event</span>
      </label>

      {mode === "edit" && initialEvent?.cover_photo_id && !clearCover && (
        <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3 text-sm">
          <div className="flex items-center gap-3">
            {initialEvent.cover_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={initialEvent.cover_url}
                alt="Event cover"
                className="h-12 w-16 rounded object-cover"
              />
            )}
            <span className="text-xs text-muted-foreground">
              Cover photograph is set. You can change it from Manage Photographs.
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setClearCover(true)}
          >
            Remove Cover
          </Button>
        </div>
      )}

      <div className="flex justify-end gap-3 pt-2">
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          {mode === "create" ? "Create Event" : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
