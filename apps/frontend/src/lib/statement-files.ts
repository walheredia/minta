import { heicToJpeg } from "@/lib/heic-to-jpeg"

/** The same limits the API enforces, checked first so nothing big uploads in vain. */
export const MAX_FILES_PER_UPLOAD = 5
const MAX_PDF_BYTES = 20 * 1024 * 1024
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/** What the file pickers accept: PDFs and screenshots, iPhone photos included. */
export const STATEMENT_FILE_ACCEPT = "application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,.heic,.heif"

type Kind = "PDF" | "IMAGE" | "HEIC"

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"])
const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif)$/i

function kindOf(file: File): Kind | null {
  const name = file.name.toLowerCase()
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "PDF"
  // Browsers often leave HEIC's type empty, so the extension counts too.
  if (file.type === "image/heic" || file.type === "image/heif" || /\.(heic|heif)$/.test(name)) return "HEIC"
  if (IMAGE_TYPES.has(file.type) || IMAGE_EXTENSIONS.test(name)) return "IMAGE"
  return null
}

export type PreparedFiles = { files: File[]; error?: undefined } | { files?: undefined; error: string }

/**
 * Checks the files of one upload and gets them ready to send: at most 5,
 * each a PDF or an image under its size limit, with HEIC photos converted
 * to JPEG. Returns the first problem in words the User can act on.
 */
export async function prepareStatementFiles(files: File[]): Promise<PreparedFiles> {
  if (files.length > MAX_FILES_PER_UPLOAD) {
    return { error: `Podés importar hasta ${MAX_FILES_PER_UPLOAD} archivos a la vez.` }
  }
  const kinds = files.map(kindOf)
  const unsupported = files.find((_, index) => kinds[index] === null)
  if (unsupported) {
    return { error: `«${unsupported.name}» no es un PDF ni una imagen. Subí el resumen en PDF o capturas.` }
  }

  const prepared: File[] = []
  for (const [index, file] of files.entries()) {
    if (kinds[index] === "PDF") {
      if (file.size > MAX_PDF_BYTES) return { error: `«${file.name}» pesa más de 20 MB.` }
      prepared.push(file)
      continue
    }
    let image = file
    if (kinds[index] === "HEIC") {
      try {
        image = await heicToJpeg(file)
      } catch {
        return { error: `No pudimos abrir «${file.name}». Probá con una captura en PNG o JPG.` }
      }
    }
    if (image.size > MAX_IMAGE_BYTES) return { error: `«${file.name}» pesa más de 5 MB.` }
    prepared.push(image)
  }
  return { files: prepared }
}
