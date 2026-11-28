"use client";

import { useEffect, useRef, useState } from "react";
import { Lock, X } from "lucide-react";
import { PhotoUploader, type UploadBatchResult } from "@/components/upload/photo-uploader";
import styles from "@/components/upload/photo-upload-sheet.module.css";

export function PhotoUploadSheet({
  open,
  slug,
  eventName,
  onClose,
  onBatchComplete,
}: {
  open: boolean;
  slug: string;
  eventName: string;
  onClose: () => void;
  onBatchComplete: (result: UploadBatchResult) => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const uploadingRef = useRef(false);
  const dragStartY = useRef<number | null>(null);
  const dragOffsetRef = useRef(0);
  const [uploading, setUploading] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);

  function handleUploadStateChange(nextUploading: boolean) {
    uploadingRef.current = nextUploading;
    setUploading(nextUploading);
  }

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const frame = window.requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLElement>("[data-upload-autofocus]")
        ?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!uploadingRef.current) onClose();
        return;
      }

      if (event.key !== "Tab") return;
      const controls = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex="0"]'
        ) ?? []
      ).filter((element) => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      if (
        previousFocus instanceof HTMLElement &&
        previousFocus !== document.body &&
        previousFocus.isConnected
      ) {
        previousFocus.focus();
      } else {
        const fallbackFocus =
          document.querySelector<HTMLElement>(
            '[data-upload-trigger="floating"]'
          ) ??
          document.querySelector<HTMLElement>('[data-upload-trigger="hero"]');
        fallbackFocus?.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  function handleBackdropClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || uploadingRef.current) return;
    onClose();
  }

  function handleTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    if (uploadingRef.current) return;
    dragStartY.current = event.touches[0]?.clientY ?? null;
  }

  function handleTouchMove(event: React.TouchEvent<HTMLDivElement>) {
    if (dragStartY.current === null || uploadingRef.current) return;
    const currentY = event.touches[0]?.clientY ?? dragStartY.current;
    const offset = Math.max(0, currentY - dragStartY.current);
    dragOffsetRef.current = offset;
    setDragOffset(offset);
  }

  function handleTouchEnd() {
    if (dragStartY.current === null) return;
    const shouldClose = dragOffsetRef.current > 96 && !uploadingRef.current;
    dragStartY.current = null;
    dragOffsetRef.current = 0;
    setDragOffset(0);
    if (shouldClose) onClose();
  }

  function handleTouchCancel() {
    dragStartY.current = null;
    dragOffsetRef.current = 0;
    setDragOffset(0);
  }

  return (
    <div className={styles.sheetOverlay} onClick={handleBackdropClick}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="photo-upload-title"
        aria-describedby="photo-upload-description"
        aria-busy={uploading}
        className={styles.sheetPanel}
        style={{ transform: `translateY(${dragOffset}px)` }}
      >
        <div
          className={styles.dragHandle}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
          aria-hidden="true"
        />

        <header className={styles.sheetHeader}>
          <div className={styles.sheetHeading}>
            <h2 id="photo-upload-title" className={styles.sheetTitle}>
              Share your photographs
            </h2>
            <p id="photo-upload-description" className={styles.sheetSubtitle}>
              {eventName}
            </p>
            {uploading && (
              <p className={styles.sheetNotice} role="status">
                Uploads are in progress. You can close this when they finish.
              </p>
            )}
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            disabled={uploading}
            aria-label={uploading ? "Wait for uploads to finish" : "Close upload"}
            title={uploading ? "Wait for uploads to finish" : "Close"}
          >
            {uploading ? (
              <Lock size={18} aria-hidden="true" />
            ) : (
              <X size={20} aria-hidden="true" />
            )}
          </button>
        </header>

        <div className={styles.sheetScroll}>
          <PhotoUploader
            slug={slug}
            eventName={eventName}
            presentation="sheet"
            onUploadStateChange={handleUploadStateChange}
            onBatchComplete={onBatchComplete}
            onDone={onClose}
          />
        </div>
      </div>
    </div>
  );
}
