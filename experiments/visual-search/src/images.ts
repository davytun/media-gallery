import sharp, { type Metadata, type Sharp } from "sharp";
import { MAX_INPUT_PIXELS } from "./config.js";
import type { ProcessingProfile } from "./profiles.js";
import type { PixelRegion, Region } from "./types.js";

const EPSILON = 1e-6;

function orientedDimensions(metadata: Metadata): {
  width: number;
  height: number;
} {
  if (!metadata.width || !metadata.height) {
    throw new Error("Unable to determine image dimensions.");
  }

  const swapsAxes =
    metadata.orientation !== undefined && metadata.orientation >= 5;
  return {
    width: swapsAxes ? metadata.height : metadata.width,
    height: swapsAxes ? metadata.width : metadata.height,
  };
}

export function toPixelRegion(
  region: Region,
  imageWidth: number,
  imageHeight: number,
): PixelRegion {
  const values = [region.x, region.y, region.width, region.height];
  if (!values.every(Number.isFinite)) {
    throw new Error("Region values must be finite numbers.");
  }
  if (
    region.x < 0 ||
    region.y < 0 ||
    region.width <= 0 ||
    region.height <= 0 ||
    region.x + region.width > 1 + EPSILON ||
    region.y + region.height > 1 + EPSILON
  ) {
    throw new Error("Region must be a positive rectangle inside the image.");
  }

  const left = Math.floor(region.x * imageWidth);
  const top = Math.floor(region.y * imageHeight);
  const right = Math.min(
    imageWidth,
    Math.ceil((region.x + region.width) * imageWidth),
  );
  const bottom = Math.min(
    imageHeight,
    Math.ceil((region.y + region.height) * imageHeight),
  );
  const width = right - left;
  const height = bottom - top;

  if (width < 8 || height < 8) {
    throw new Error("Selected region is too small; select at least an 8×8 pixel area.");
  }

  return { left, top, width, height };
}

function decode(input: Buffer): Sharp {
  return sharp(input, {
    failOn: "error",
    limitInputPixels: MAX_INPUT_PIXELS,
  });
}

export async function prepareImageBuffer(
  input: Buffer,
  region: Region | null = null,
  options: {
    background?: string;
    fit?: "contain" | "cover";
    targetSize?: number;
  } = {},
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const metadata = await decode(input).metadata();
  const dimensions = orientedDimensions(metadata);
  const targetSize = options.targetSize ?? 224;
  let image = decode(input).rotate().flatten({ background: "#ffffff" });

  if (region) {
    const pixelRegion = toPixelRegion(region, dimensions.width, dimensions.height);
    image = image
      .extract(pixelRegion)
      .resize({
        width: targetSize,
        height: targetSize,
        fit: options.fit ?? "contain",
        background: options.background ?? "#808080",
      });
  } else {
    image = image.resize({
      width: 768,
      height: 768,
      fit: "inside",
      withoutEnlargement: true,
    });
  }

  const buffer = await image
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();

  return { buffer, ...dimensions };
}

export interface PreparedImageView {
  view: string;
  buffer: Buffer;
  width: number;
  height: number;
}

export function expandRegionWithMargin(region: Region, margin = 0.25): Region {
  const left = Math.max(0, region.x - region.width * margin);
  const top = Math.max(0, region.y - region.height * margin);
  const right = Math.min(1, region.x + region.width * (1 + margin));
  const bottom = Math.min(1, region.y + region.height * (1 + margin));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

async function encodeCrop(
  input: Buffer,
  pixelRegion: PixelRegion,
  view: string,
  width: number,
  height: number,
): Promise<PreparedImageView> {
  const buffer = await decode(input)
    .rotate()
    .flatten({ background: "#ffffff" })
    .extract(pixelRegion)
    .resize({
      width: 224,
      height: 224,
      fit: "contain",
      background: "#808080",
    })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  return { view, buffer, width, height };
}

export async function prepareImageViews(
  input: Buffer,
  region: Region | null,
  profile: ProcessingProfile,
): Promise<PreparedImageView[]> {
  if (profile.strategy === "single" || profile.strategy === "native") {
    const prepared = await prepareImageBuffer(input, region, {
      targetSize: profile.inputSize,
    });
    return [{ view: region ? "region" : "global", ...prepared }];
  }

  const metadata = await decode(input).metadata();
  const dimensions = orientedDimensions(metadata);
  if (region) {
    const tight = toPixelRegion(region, dimensions.width, dimensions.height);
    const context = toPixelRegion(
      expandRegionWithMargin(region),
      dimensions.width,
      dimensions.height,
    );
    return [
      await encodeCrop(input, tight, "region-tight", dimensions.width, dimensions.height),
      await encodeCrop(input, context, "region-context", dimensions.width, dimensions.height),
    ];
  }

  const global = await prepareImageBuffer(input);
  const views: PreparedImageView[] = [{ view: "global", ...global }];
  const cropWidth = Math.max(1, Math.min(dimensions.width, Math.round(dimensions.width * 0.5)));
  const cropHeight = Math.max(1, Math.min(dimensions.height, Math.round(dimensions.height * 0.5)));
  for (const anchorY of [0, 0.25, 0.5]) {
    for (const anchorX of [0, 0.25, 0.5]) {
      const left = Math.min(
        dimensions.width - cropWidth,
        Math.max(0, Math.round(anchorX * dimensions.width)),
      );
      const top = Math.min(
        dimensions.height - cropHeight,
        Math.max(0, Math.round(anchorY * dimensions.height)),
      );
      views.push(
        await encodeCrop(
          input,
          { left, top, width: cropWidth, height: cropHeight },
          `crop-${anchorX}-${anchorY}`,
          dimensions.width,
          dimensions.height,
        ),
      );
    }
  }
  return views;
}

export function measureDinoCenterCropRetention(
  imageWidth: number,
  imageHeight: number,
  region: Region,
): { retainedFraction: number; resizedWidth: number; resizedHeight: number } {
  const pixel = toPixelRegion(region, imageWidth, imageHeight);
  const sharpScale = Math.min(1, 768 / imageWidth, 768 / imageHeight);
  const sharpWidth = imageWidth * sharpScale;
  const sharpHeight = imageHeight * sharpScale;
  const processorScale = 256 / Math.min(sharpWidth, sharpHeight);
  const resizedWidth = sharpWidth * processorScale;
  const resizedHeight = sharpHeight * processorScale;
  const cropLeft = (resizedWidth - 224) / 2;
  const cropTop = (resizedHeight - 224) / 2;
  const transformedLeft = pixel.left * sharpScale * processorScale;
  const transformedTop = pixel.top * sharpScale * processorScale;
  const transformedRight = (pixel.left + pixel.width) * sharpScale * processorScale;
  const transformedBottom = (pixel.top + pixel.height) * sharpScale * processorScale;
  const intersectionWidth = Math.max(
    0,
    Math.min(transformedRight, cropLeft + 224) - Math.max(transformedLeft, cropLeft),
  );
  const intersectionHeight = Math.max(
    0,
    Math.min(transformedBottom, cropTop + 224) - Math.max(transformedTop, cropTop),
  );
  const transformedArea = Math.max(1, (transformedRight - transformedLeft) * (transformedBottom - transformedTop));
  return {
    retainedFraction: (intersectionWidth * intersectionHeight) / transformedArea,
    resizedWidth,
    resizedHeight,
  };
}

export async function createPreviewBuffer(input: Buffer): Promise<Buffer> {
  return decode(input)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({
      width: 640,
      height: 640,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
}
