"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Flag, Loader2, X } from "lucide-react";
import type { PublicPhotoItem } from "@/services/photos";
import styles from "@/components/public-ui.module.css";

interface PhotoLightboxProps {
  photos: PublicPhotoItem[];
  currentIndex: number;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
}

export function PhotoLightbox({
  photos,
  currentIndex,
  onClose,
  onChangeIndex,
}: PhotoLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportMessage, setReportMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const photo = photos[currentIndex];
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < photos.length - 1;

  useEffect(() => {
    const previousFocus = document.activeElement;
    dialogRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close preview"]')?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  function navigateTo(nextIndex: number) {
    setReportOpen(false);
    setReportReason("");
    setReportMessage(null);
    onChangeIndex(nextIndex);
  }

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Tab") {
        const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), [tabindex="0"]'
        ) ?? []).filter((element) => element.getClientRects().length > 0);
        const first = controls[0];
        const last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      } else if (e.key === "Escape") {
        if (reportOpen) {
          setReportOpen(false);
        } else {
          onClose();
        }
      } else if (!reportOpen && e.key === "ArrowLeft" && hasPrev) {
        setReportOpen(false);
        setReportReason("");
        setReportMessage(null);
        onChangeIndex(currentIndex - 1);
      } else if (!reportOpen && e.key === "ArrowRight" && hasNext) {
        setReportOpen(false);
        setReportReason("");
        setReportMessage(null);
        onChangeIndex(currentIndex + 1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [currentIndex, hasNext, hasPrev, onChangeIndex, onClose, reportOpen]);

  if (!photo) return null;

  function handleTouchStart(e: React.TouchEvent) {
    if (reportOpen) return;
    touchStartX.current = e.changedTouches[0]?.clientX ?? null;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (reportOpen || touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;

    if (delta > 45 && hasPrev) {
      navigateTo(currentIndex - 1);
    } else if (delta < -45 && hasNext) {
      navigateTo(currentIndex + 1);
    }
  }

  async function handleReportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!photo || reportSubmitting) return;
    setReportSubmitting(true);
    setReportMessage(null);

    try {
      const res = await fetch(`/api/photos/${photo.id}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reportReason.trim() }),
      });

      const data = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || "Failed to submit report");
      }

      setReportReason("");
      setReportMessage({
        type: "success",
        text: "Thank you. Your report has been recorded for administrator review.",
      });
    } catch (err) {
      setReportMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to submit report",
      });
    } finally {
      setReportSubmitting(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Photograph preview"
      className={`${styles.lightbox} fixed inset-0 z-50 flex flex-col text-white`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="flex items-center justify-between px-4 py-3 sm:px-6">
        <span className="text-xs text-white/75 sm:text-sm">
          {currentIndex + 1} / {photos.length}
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setReportOpen((v) => !v)}
            aria-label="Report this photograph"
            aria-expanded={reportOpen}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20 sm:text-sm"
          >
            <Flag className="h-4 w-4" />
            <span className="hidden sm:inline">Report</span>
          </button>
          <a
            href={`/api/photos/${photo.id}/download`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white/15 px-3 text-xs font-medium text-white transition-colors hover:bg-white/25 sm:text-sm"
          >
            <Download className="h-4 w-4" />
            <span>Download</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {reportOpen && (
        <div
          role="region"
          aria-label="Report photograph form"
          className="mx-auto mb-2 w-full max-w-md px-4"
        >
          <form
            onSubmit={handleReportSubmit}
            className="flex flex-col gap-3 rounded-lg border border-white/15 bg-zinc-900 p-4 text-sm"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Report Photograph</h2>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                aria-label="Close report form"
                className="text-white/60 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="flex flex-col gap-1.5 text-xs text-white/80">
              <span>Why should an administrator review this photograph?</span>
              <textarea
                required
                minLength={3}
                maxLength={500}
                rows={2}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="e.g., Requesting removal, privacy concern, or inappropriate content"
                className="rounded-md border border-white/20 bg-black/50 p-2 text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-white/40"
              />
            </label>
            {reportMessage && (
              <p
                className={`text-xs ${
                  reportMessage.type === "error"
                    ? "text-red-400"
                    : "text-emerald-400"
                }`}
              >
                {reportMessage.text}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="rounded-md px-3 py-1.5 text-xs text-white/75 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportSubmitting || reportReason.trim().length < 3}
                className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-black hover:bg-white/90 disabled:opacity-50"
              >
                {reportSubmitting && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      <div
        className={`${styles.lightboxImage} relative flex flex-1 items-center justify-center overflow-hidden px-4 pb-6 sm:px-14`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {hasPrev && (
          <button
            type="button"
            onClick={() => navigateTo(currentIndex - 1)}
            aria-label="Previous photograph"
            className="absolute left-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 sm:left-4"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.preview_url}
          alt={photo.original_filename}
          className="max-h-[82vh] max-w-full rounded-sm object-contain select-none"
        />

        {hasNext && (
          <button
            type="button"
            onClick={() => navigateTo(currentIndex + 1)}
            aria-label="Next photograph"
            className="absolute right-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 sm:right-4"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>
    </div>
  );
}
