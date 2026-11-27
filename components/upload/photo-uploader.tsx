"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  UploadCloud,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const CONCURRENCY = 3;

type ItemStatus = "ready" | "uploading" | "processing" | "completed" | "failed";

interface UploadItem {
  localId: string;
  file: File;
  previewUrl: string;
  status: ItemStatus;
  progress: number;
  photoId?: string;
  uploadUrl?: string;
  uploadToken?: string;
  uploadedToR2?: boolean;
  error?: string;
}

function createLocalId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function uploadWithProgress(
  url: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`Storage upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          "Network or CORS error uploading directly to storage. Please retry."
        )
      );
    };

    xhr.send(file);
  });
}

export function PhotoUploader({
  slug,
  eventName,
  mode = "public",
  onBatchComplete,
}: {
  slug: string;
  eventName: string;
  mode?: "public" | "admin";
  onBatchComplete?: () => void;
}) {
  const isAdminMode = mode === "admin";
  const maxBatchSize = isAdminMode ? 100 : 20;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<UploadItem[]>([]);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [consent, setConsent] = useState(isAdminMode);
  const [dragging, setDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  function updateItem(localId: string, patch: Partial<UploadItem>) {
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item
      )
    );
  }

  function addFiles(fileList: FileList | File[]) {
    setBatchError(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const currentActiveCount = items.filter(
      (i) => i.status !== "completed"
    ).length;
    const availableSlots = maxBatchSize - currentActiveCount;

    if (availableSlots <= 0) {
      setBatchError(
        `You can queue up to ${maxBatchSize} photographs per batch.`
      );
      return;
    }

    const accepted: UploadItem[] = [];
    const rejectedMessages: string[] = [];

    for (const file of incoming.slice(0, availableSlots)) {
      if (!ALLOWED_TYPES.has(file.type)) {
        rejectedMessages.push(
          `${file.name}: unsupported format (use JPEG, PNG, or WebP)`
        );
        continue;
      }
      if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
        rejectedMessages.push(`${file.name}: exceeds 20 MB limit`);
        continue;
      }
      accepted.push({
        localId: createLocalId(),
        file,
        previewUrl: URL.createObjectURL(file),
        status: "ready",
        progress: 0,
      });
    }

    if (incoming.length > availableSlots) {
      rejectedMessages.push(
        `Only ${availableSlots} more photograph(s) could be added (max ${maxBatchSize} per batch).`
      );
    }

    if (rejectedMessages.length > 0) {
      setBatchError(rejectedMessages.join(" • "));
    }

    if (accepted.length > 0) {
      setItems((prev) => [...prev, ...accepted]);
    }
  }

  function removeItem(localId: string) {
    setItems((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  }

  async function processSingleItem(item: UploadItem) {
    try {
      let photoId = item.photoId;
      let uploadUrl = item.uploadUrl;
      let uploadToken = item.uploadToken;
      let uploadedToR2 = item.uploadedToR2 ?? false;

      if (!photoId || !uploadUrl || !uploadToken) {
        updateItem(item.localId, {
          status: "uploading",
          progress: 0,
          error: undefined,
        });

        const initRes = await fetch(`/api/events/${slug}/uploads`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            consent: true,
            files: [
              {
                filename: item.file.name,
                mimeType: item.file.type,
                fileSize: item.file.size,
              },
            ],
          }),
        });

        if (!initRes.ok) {
          const body = (await initRes.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error || "Failed to initialize upload");
        }

        const initData = (await initRes.json()) as {
          uploads: Array<{
            photoId: string;
            uploadUrl: string;
            uploadToken: string;
          }>;
        };
        photoId = initData.uploads[0].photoId;
        uploadUrl = initData.uploads[0].uploadUrl;
        uploadToken = initData.uploads[0].uploadToken;
        updateItem(item.localId, { photoId, uploadUrl, uploadToken });
      }

      if (!uploadedToR2) {
        updateItem(item.localId, { status: "uploading", error: undefined });
        await uploadWithProgress(uploadUrl, item.file, (percent) => {
          updateItem(item.localId, { progress: percent });
        });
        uploadedToR2 = true;
        updateItem(item.localId, { uploadedToR2: true, progress: 100 });
      }

      updateItem(item.localId, { status: "processing", error: undefined });

      const completeRes = await fetch(`/api/uploads/${photoId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadToken }),
      });

      if (!completeRes.ok) {
        const body = (await completeRes.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Image processing failed");
      }

      updateItem(item.localId, {
        status: "completed",
        progress: 100,
        error: undefined,
      });
    } catch (err) {
      updateItem(item.localId, {
        status: "failed",
        error: err instanceof Error ? err.message : "Upload failed",
      });
    }
  }

  async function runQueue(targetItems: UploadItem[]) {
    if (targetItems.length === 0 || isUploading) return;
    setBatchError(null);
    setIsUploading(true);

    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(CONCURRENCY, targetItems.length) },
      async () => {
        while (cursor < targetItems.length) {
          const next = targetItems[cursor++];
          if (next) {
            await processSingleItem(next);
          }
        }
      }
    );

    await Promise.all(workers);
    setIsUploading(false);
    onBatchComplete?.();
  }

  function handleStartUpload() {
    if (!consent) {
      setBatchError("Please confirm the upload consent checkbox first.");
      return;
    }
    const readyItems = items.filter((i) => i.status === "ready");
    void runQueue(readyItems);
  }

  function handleRetryFailed() {
    if (!consent) {
      setBatchError("Please confirm the upload consent checkbox first.");
      return;
    }
    const failedItems = items.filter((i) => i.status === "failed");
    void runQueue(failedItems);
  }

  const readyCount = items.filter((i) => i.status === "ready").length;
  const completedCount = items.filter((i) => i.status === "completed").length;
  const failedCount = items.filter((i) => i.status === "failed").length;
  const allCompleted =
    items.length > 0 && completedCount === items.length && !isUploading;

  return (
    <div className="flex flex-col gap-6">
      <div
        role={isAdminMode ? undefined : "button"}
        tabIndex={isAdminMode ? undefined : 0}
        aria-label={isAdminMode ? undefined : "Choose photographs to upload"}
        onKeyDown={isAdminMode ? undefined : (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length > 0) {
            addFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => inputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors sm:p-12 ${
          dragging
            ? "border-primary bg-primary/5"
            : "border-muted-foreground/25 hover:border-muted-foreground/50 hover:bg-muted/30"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) {
              addFiles(e.target.files);
              e.target.value = "";
            }
          }}
        />
        <UploadCloud className="h-10 w-10 text-muted-foreground" />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium sm:text-base">
            Drag and drop photographs here, or click to select
          </p>
          <p className="text-xs text-muted-foreground">
            JPEG, PNG, or WebP • Up to 20 MB per photo • Up to {maxBatchSize}{" "}
            photos per batch
          </p>
        </div>
      </div>

      {batchError && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive sm:text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{batchError}</p>
        </div>
      )}

      {allCompleted && (
        <div className="flex flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
          <div className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            <span>
              {completedCount}{" "}
              {completedCount === 1 ? "photograph" : "photographs"} uploaded
              successfully!
            </span>
          </div>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {isAdminMode
              ? `These photographs for ${eventName} have been processed and published to the gallery.`
              : `Thank you for contributing to ${eventName}. Your photographs have been processed and are now live in the public gallery.`}
          </p>
          {!isAdminMode && (
            <div className="pt-1">
              <Link
                href={`/events/${slug}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Return to Gallery
              </Link>
            </div>
          )}
        </div>
      )}

      {items.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <div
                key={item.localId}
                className="flex items-center gap-3 rounded-lg border bg-card p-2.5"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  className="h-16 w-16 shrink-0 rounded-md object-cover bg-muted"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="truncate text-xs font-medium sm:text-sm">
                    {item.file.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatBytes(item.file.size)}
                  </p>

                  {item.status === "uploading" && (
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full bg-primary transition-all"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        {item.progress}%
                      </span>
                    </div>
                  )}

                  {item.status === "processing" && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Processing image...
                    </span>
                  )}

                  {item.status === "completed" && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Published to gallery
                    </span>
                  )}

                  {item.status === "failed" && (
                    <span className="line-clamp-2 text-[11px] text-destructive">
                      {item.error || "Upload failed"}
                    </span>
                  )}
                </div>

                {(item.status === "ready" || item.status === "failed") &&
                  !isUploading && (
                    <button
                      type="button"
                      onClick={() => removeItem(item.localId)}
                      aria-label={`Remove ${item.file.name}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-4 rounded-xl border bg-muted/20 p-4 sm:p-5">
            {!isAdminMode && (
              <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed sm:text-sm">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  disabled={isUploading}
                  className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                />
                <span>
                  I confirm that I have permission to share these photographs, and
                  I understand that approved photographs will become{" "}
                  <strong>publicly visible and downloadable</strong> in the BNJCC
                  Media Gallery.
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                {completedCount} of {items.length} uploaded
              </span>

              <div className="flex flex-wrap gap-2">
                {failedCount > 0 && !isUploading && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRetryFailed}
                  >
                    <RefreshCw className="mr-1.5 h-4 w-4" />
                    Retry Failed ({failedCount})
                  </Button>
                )}

                {readyCount > 0 && (
                  <Button
                    type="button"
                    onClick={handleStartUpload}
                    disabled={isUploading || !consent}
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        Uploading...
                      </>
                    ) : (
                      <>
                        <Upload className="mr-1.5 h-4 w-4" />
                        Upload {readyCount}{" "}
                        {readyCount === 1 ? "Photo" : "Photos"}
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
