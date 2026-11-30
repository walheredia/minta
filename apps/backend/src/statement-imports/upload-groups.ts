import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { ImageMediaType, StatementSource } from './extractor/statement-extractor.js';

export const MAX_FILES_PER_UPLOAD = 5;
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
/** The Claude API's limit for one image. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** The part of an uploaded file the service needs (a Multer file fits). */
export interface UploadedStatementFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** One future Statement Import: a single PDF, or every screenshot of the upload. */
export interface UploadGroup {
  /** The first file's name: what the status card shows. */
  fileName: string;
  /** SHA-256 of the PDF, or of the screenshots' hashes in upload order. */
  fileHash: string;
  imageCount: number;
  source: StatementSource;
}

/**
 * What a file is, from its bytes rather than its declared type. HEIC isn't
 * here: the browser converts it to JPEG before uploading.
 */
function sniff(bytes: Buffer): 'PDF' | ImageMediaType | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'PDF';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  if (bytes.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  return null;
}

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Pipeline step 2, grouping: each PDF is its own import and the screenshots
 * uploaded together form one more, placed where the first screenshot was.
 * Rejects the whole upload (400) when it has no files, more than 5, a file
 * that is neither a PDF nor an image, or an oversize file.
 */
export function groupUploads(files: UploadedStatementFile[] | undefined): UploadGroup[] {
  const uploads = files ?? [];
  if (uploads.length === 0) {
    throw new BadRequestException('Elegí el PDF o las capturas del resumen que querés importar.');
  }
  if (uploads.length > MAX_FILES_PER_UPLOAD) {
    throw new BadRequestException(`Podés importar hasta ${MAX_FILES_PER_UPLOAD} archivos a la vez.`);
  }

  const groups: UploadGroup[] = [];
  const images: { file: UploadedStatementFile; mediaType: ImageMediaType }[] = [];
  let imagesAt = -1;
  for (const file of uploads) {
    const type = sniff(file.buffer);
    if (type === null) {
      throw new BadRequestException(
        `«${file.originalname}» no es un PDF ni una imagen. Subí el resumen en PDF o capturas.`,
      );
    }
    if (type === 'PDF') {
      if (file.size > MAX_PDF_BYTES) {
        throw new BadRequestException(`«${file.originalname}» pesa más de 20 MB.`);
      }
      groups.push({
        fileName: file.originalname.slice(0, 255),
        fileHash: sha256(file.buffer),
        imageCount: 0,
        source: { kind: 'PDF', data: file.buffer },
      });
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new BadRequestException(`«${file.originalname}» pesa más de 5 MB.`);
    }
    if (imagesAt === -1) imagesAt = groups.length;
    images.push({ file, mediaType: type });
  }

  if (images.length > 0) {
    groups.splice(imagesAt, 0, {
      fileName: images[0].file.originalname.slice(0, 255),
      fileHash: sha256(images.map(({ file }) => sha256(file.buffer)).join('')),
      imageCount: images.length,
      source: { kind: 'IMAGES', images: images.map(({ file, mediaType }) => ({ data: file.buffer, mediaType })) },
    });
  }
  return groups;
}
