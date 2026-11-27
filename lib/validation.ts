import { z } from "zod";

export const UPLOAD_LIMITS = {
  PUBLIC_BATCH_SIZE: Number(process.env.PUBLIC_UPLOAD_BATCH_LIMIT) || 20,
  ADMIN_BATCH_SIZE: Number(process.env.ADMIN_UPLOAD_BATCH_LIMIT) || 100,
  MAX_FILE_SIZE_BYTES: 20 * 1024 * 1024, // 20 MB
  EVENT_MAX_PHOTOS: Number(process.env.EVENT_UPLOAD_QUOTA) || 1000,
  PUBLIC_RATE_LIMIT_PER_10M:
    Number(process.env.PUBLIC_UPLOAD_RATE_LIMIT) || 60,
  GALLERY_PAGE_SIZE: 24,
  MAX_PAGE_SIZE: 50,
} as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

const MIME_TO_EXTENSION: Record<AllowedImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function getExtensionForMimeType(mimeType: string): string | null {
  if (mimeType in MIME_TO_EXTENSION) {
    return MIME_TO_EXTENSION[mimeType as AllowedImageMimeType];
  }
  return null;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const uuidSchema = z.string().uuid("Invalid UUID");

export const slugSchema = z
  .string()
  .min(2, "Slug must be at least 2 characters")
  .max(100, "Slug must be at most 100 characters")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must contain only lowercase letters, numbers, and hyphens"
  );

export const eventStatusSchema = z.enum(["draft", "published"]);

export const photoStatusSchema = z.enum([
  "uploading",
  "processing",
  "approved",
  "suspended",
  "failed",
]);

export const createEventSchema = z.object({
  name: z.string().trim().min(2, "Event name is required").max(120),
  slug: slugSchema.optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  event_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "event_date must be YYYY-MM-DD"),
  status: eventStatusSchema.optional().default("draft"),
  uploads_enabled: z.boolean().optional().default(true),
  upload_deadline: z.string().datetime({ offset: true }).nullable().optional(),
});

export const updateEventSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    event_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "event_date must be YYYY-MM-DD")
      .optional(),
    cover_photo_id: uuidSchema.nullable().optional(),
    status: eventStatusSchema.optional(),
    uploads_enabled: z.boolean().optional(),
    upload_deadline: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const uploadFileItemSchema = z.object({
  filename: z.string().trim().min(1, "Filename is required").max(255),
  mimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES, {
    error: "Unsupported file type. Allowed: JPEG, PNG, WebP",
  }),
  fileSize: z
    .number()
    .int()
    .positive("File size must be positive")
    .max(
      UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES,
      "File exceeds maximum size of 20 MB"
    ),
});

export const initUploadsSchema = z.object({
  consent: z.boolean().optional().default(false),
  files: z.array(uploadFileItemSchema).min(1, "At least one file is required"),
});

export const bulkPhotoIdsSchema = z.object({
  photoIds: z
    .array(uuidSchema)
    .min(1, "At least one photo ID is required")
    .max(100, "Maximum 100 photos per bulk action"),
});

export const reportPhotoSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a brief reason for reporting")
    .max(500, "Report reason must be under 500 characters"),
});
