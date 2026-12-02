export type EventStatus = "draft" | "published";

export type PhotoStatus =
  | "uploading"
  | "processing"
  | "approved"
  | "suspended"
  | "failed";

export type CaptureTimeSource = "exif" | "manual" | "unknown";

export interface AlbumRow {
  id: string;
  event_id: string;
  name: string;
  slug: string;
  description: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface EventRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  event_date: string;
  cover_photo_id: string | null;
  status: EventStatus;
  uploads_enabled: boolean;
  upload_deadline: string | null;
  created_at: string;
  updated_at: string;
}

export interface PhotoRow {
  id: string;
  event_id: string;
  original_filename: string;
  staging_key: string | null;
  high_quality_key: string | null;
  preview_key: string | null;
  thumbnail_key: string | null;
  mime_type: string;
  file_size: string | number;
  width: number | null;
  height: number | null;
  album_id: string | null;
  /** Wall-clock capture time in `YYYY-MM-DDTHH:mm:ss` form, or null when unknown. */
  captured_at: string | null;
  capture_time_source: CaptureTimeSource;
  status: PhotoStatus;
  uploaded_by: string | null;
  consent_at: string | null;
  approved_at: string | null;
  report_count: number;
  last_reported_at: string | null;
  created_at: string;
  updated_at: string;
}
