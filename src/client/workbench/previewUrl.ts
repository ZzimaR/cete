// Only explicit web URLs without credentials can be links. Embedded pages must also be external.
export function previewUrl(input: string, origin?: string): URL | undefined {
  const value = input.trim()
  if (!/^https?:\/\//i.test(value) || /[\u0000-\u001f\\]/.test(value)) return
  try {
    const url = new URL(value)
    if (url.username || url.password || url.origin === origin) return
    return url
  } catch {
    return
  }
}
