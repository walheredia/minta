/**
 * Converts an iPhone photo (HEIC/HEIF) to JPEG in the browser, since the
 * Statement reader only takes JPEG, PNG, WebP and GIF. The decoder is large,
 * so it loads only when a HEIC file shows up.
 */
export async function heicToJpeg(file: File): Promise<File> {
  const { heicTo } = await import("heic-to/next")
  const blob = await heicTo({ blob: file, type: "image/jpeg", quality: 0.9 })
  const name = file.name.replace(/\.(heic|heif)$/i, "") + ".jpg"
  return new File([blob], name, { type: "image/jpeg" })
}
