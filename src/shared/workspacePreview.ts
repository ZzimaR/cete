// Chat previews are limited to source and document names in the primary directory.
export function isPreviewName(name: string) {
  return /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.(?:[cm]?[jt]sx?|mdx?|txt|json|ya?ml|toml|csv|html?|css|scss|vue|svelte|py|go|rs|java|cpp|c|h|sh|sql|xml)$/iu.test(name)
    && !/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(name)
}
