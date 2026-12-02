const TIFF_TYPE_ASCII = 2;
const TIFF_TYPE_LONG = 4;
const TIFF_TYPE_IFD = 13;

const TAG_DATE_TIME = 0x0132;
const TAG_EXIF_IFD_POINTER = 0x8769;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_DATE_TIME_DIGITIZED = 0x9004;

const MAX_ASCII_BYTES = 2048;
const MIN_CAPTURE_YEAR = 1900;
const MAX_CAPTURE_YEAR = 2999;

interface IfdEntry {
  type: number;
  count: number;
  valueFieldOffset: number;
}

function findTiffStart(buffer: Buffer): number {
  if (
    buffer.length >= 6 &&
    buffer.toString("ascii", 0, 4) === "Exif" &&
    buffer[4] === 0 &&
    buffer[5] === 0
  ) {
    return 6;
  }
  return 0;
}

function readIfd(
  buffer: Buffer,
  tiffStart: number,
  relativeOffset: number,
  littleEndian: boolean
): Map<number, IfdEntry> | null {
  if (!Number.isInteger(relativeOffset) || relativeOffset < 0) {
    return null;
  }

  const ifdStart = tiffStart + relativeOffset;
  if (ifdStart + 2 > buffer.length) {
    return null;
  }

  const entryCount = littleEndian
    ? buffer.readUInt16LE(ifdStart)
    : buffer.readUInt16BE(ifdStart);

  const entriesEnd = ifdStart + 2 + entryCount * 12;
  if (entriesEnd > buffer.length) {
    return null;
  }

  const entries = new Map<number, IfdEntry>();
  for (let index = 0; index < entryCount; index += 1) {
    const entryOffset = ifdStart + 2 + index * 12;
    const tag = littleEndian
      ? buffer.readUInt16LE(entryOffset)
      : buffer.readUInt16BE(entryOffset);
    const type = littleEndian
      ? buffer.readUInt16LE(entryOffset + 2)
      : buffer.readUInt16BE(entryOffset + 2);
    const count = littleEndian
      ? buffer.readUInt32LE(entryOffset + 4)
      : buffer.readUInt32BE(entryOffset + 4);

    entries.set(tag, {
      type,
      count,
      valueFieldOffset: entryOffset + 8,
    });
  }

  return entries;
}

function readOffsetValue(
  buffer: Buffer,
  entry: IfdEntry | undefined,
  littleEndian: boolean
): number | null {
  if (!entry || entry.count !== 1) {
    return null;
  }
  if (entry.type !== TIFF_TYPE_LONG && entry.type !== TIFF_TYPE_IFD) {
    return null;
  }
  return littleEndian
    ? buffer.readUInt32LE(entry.valueFieldOffset)
    : buffer.readUInt32BE(entry.valueFieldOffset);
}

function readAsciiValue(
  buffer: Buffer,
  tiffStart: number,
  entry: IfdEntry | undefined,
  littleEndian: boolean
): string | null {
  if (
    !entry ||
    entry.type !== TIFF_TYPE_ASCII ||
    entry.count < 1 ||
    entry.count > MAX_ASCII_BYTES
  ) {
    return null;
  }

  let valueOffset = entry.valueFieldOffset;
  if (entry.count > 4) {
    const relativeOffset = littleEndian
      ? buffer.readUInt32LE(entry.valueFieldOffset)
      : buffer.readUInt32BE(entry.valueFieldOffset);
    valueOffset = tiffStart + relativeOffset;
  }

  if (valueOffset < 0 || valueOffset + entry.count > buffer.length) {
    return null;
  }

  const raw = buffer.toString("latin1", valueOffset, valueOffset + entry.count);
  const terminator = raw.indexOf("\0");
  const value = (terminator >= 0 ? raw.slice(0, terminator) : raw).trim();

  return value || null;
}

export function parseExifCaptureTime(value: string): string | null {
  const match =
    /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(
      value.trim()
    );
  if (!match) {
    return null;
  }

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const hour = Number.parseInt(match[4], 10);
  const minute = Number.parseInt(match[5], 10);
  const second = Number.parseInt(match[6], 10);

  if (year < MIN_CAPTURE_YEAR || year > MAX_CAPTURE_YEAR) {
    return null;
  }

  const date = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second)
  );
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    return null;
  }

  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
}

/**
 * Extracts the wall-clock capture time from a raw TIFF/EXIF buffer.
 * DateTimeOriginal is preferred, then DateTimeDigitized, then DateTime.
 */
export function extractCaptureTimeFromExif(
  exif: Buffer | null | undefined
): string | null {
  if (!exif || exif.length < 8) {
    return null;
  }

  const tiffStart = findTiffStart(exif);
  if (tiffStart + 8 > exif.length) {
    return null;
  }

  const byteOrder = exif.toString("ascii", tiffStart, tiffStart + 2);
  let littleEndian: boolean;
  if (byteOrder === "II") {
    littleEndian = true;
  } else if (byteOrder === "MM") {
    littleEndian = false;
  } else {
    return null;
  }

  const magic = littleEndian
    ? exif.readUInt16LE(tiffStart + 2)
    : exif.readUInt16BE(tiffStart + 2);
  if (magic !== 42) {
    return null;
  }

  const ifd0Offset = littleEndian
    ? exif.readUInt32LE(tiffStart + 4)
    : exif.readUInt32BE(tiffStart + 4);
  const ifd0 = readIfd(exif, tiffStart, ifd0Offset, littleEndian);
  if (!ifd0) {
    return null;
  }

  const exifIfdOffset = readOffsetValue(
    exif,
    ifd0.get(TAG_EXIF_IFD_POINTER),
    littleEndian
  );
  const exifIfd =
    exifIfdOffset === null
      ? null
      : readIfd(exif, tiffStart, exifIfdOffset, littleEndian);

  const candidates = [
    readAsciiValue(
      exif,
      tiffStart,
      exifIfd?.get(TAG_DATE_TIME_ORIGINAL),
      littleEndian
    ),
    readAsciiValue(
      exif,
      tiffStart,
      exifIfd?.get(TAG_DATE_TIME_DIGITIZED),
      littleEndian
    ),
    readAsciiValue(exif, tiffStart, ifd0.get(TAG_DATE_TIME), littleEndian),
  ];

  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    const parsed = parseExifCaptureTime(candidate);
    if (parsed) {
      return parsed;
    }
  }

  return null;
}
