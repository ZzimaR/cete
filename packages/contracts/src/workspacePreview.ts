export function isPreviewPath(path: string) {
  if (!path || path.length > 512) return false
  const parts = path.split('/')
  const name = parts.pop()!
  return parts.length <= 24 && parts.every(p => /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u.test(p) &&
    !/[. ]$/.test(p) && !/^(?:node_modules|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p)) && isPreviewName(name)
}

export const imageName = /\.(?:png|jpe?g|gif|webp)$/i
export function isPreviewName(name: string) {
  return /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.(?:[cm]?[jt]sx?|mdx?|txt|json|ya?ml|toml|csv|html?|css|scss|vue|svelte|py|go|rs|java|cpp|c|h|sh|sql|xml|png|jpe?g|gif|webp|diff|patch)$/iu.test(name)
    && !/^(?:credentials|secrets?|con|prn|aux|nul|com\d|lpt\d)\./i.test(name)
}
