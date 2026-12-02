import sharp from "sharp";
import { extractCaptureTimeFromExif } from "@/lib/exif";
import type { CaptureTimeSource } from "@/types/database";

const MAX_INPUT_PIXELS = 100_000_000; // 100 MP safety cap against decompression bombs
const PREVIEW_MAX_DIMENSION = 1600;
const THUMBNAIL_MAX_DIMENSION = 480;

export interface ProcessedImageResult {
  highQuality: Buffer;
  preview: Buffer;
  thumbnail: Buffer;
  width: number;
  height: number;
  /** Wall-clock EXIF capture time, or null when the source has none. */
  capturedAt: string | null;
  captureTimeSource: CaptureTimeSource;
}

export async function processUploadedImage(
  inputBuffer: Buffer
): Promise<ProcessedImageResult> {
  const base = sharp(inputBuffer, {
    failOn: "error",
    limitInputPixels: MAX_INPUT_PIXELS,
  }).rotate();

  const metadata = await base.metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Unable to determine image dimensions");
  }

  // Account for EXIF orientation swap (5, 6, 7, 8 swap width and height)
  const isRotated = metadata.orientation !== undefined && metadata.orientation >= 5;
  const width = isRotated ? metadata.height : metadata.width;
  const height = isRotated ? metadata.width : metadata.height;

  // Read capture time before generating variants. The variants do not call
  // withMetadata, so EXIF metadata (including GPS) remains stripped.
  const capturedAt = extractCaptureTimeFromExif(metadata.exif);

  const [highQuality, preview, thumbnail] = await Promise.all([
    base
      .clone()
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer(),
    base
      .clone()
      .resize({
        width: PREVIEW_MAX_DIMENSION,
        height: PREVIEW_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer(),
    base
      .clone()
      .resize({
        width: THUMBNAIL_MAX_DIMENSION,
        height: THUMBNAIL_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 78 })
      .toBuffer(),
  ]);

  return {
    highQuality,
    preview,
    thumbnail,
    width,
    height,
    capturedAt,
    captureTimeSource: capturedAt ? "exif" : "unknown",
  };
}

export async function checkSharpAvailable(): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    const buffer = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    })
      .webp()
      .toBuffer();

    return { ok: buffer.length > 0 };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Sharp check failed",
    };
  }
}
