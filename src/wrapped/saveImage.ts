/**
 * "Save": a clean image file without the share sheet. Android app: straight into the gallery. Browser: a download.
 */
export async function saveImage(file: { blob: Blob; filename: string }): Promise<'gallery' | 'downloaded'> {
  if (__NATIVE__) {
    const native = await import('../native/files')
    if (native.isNative()) {
      await native.saveImageToGallery(file)
      return 'gallery'
    }
  }
  const url = URL.createObjectURL(file.blob)
  const a = document.createElement('a')
  a.href = url
  a.download = file.filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}
