import { fileExtensions, fileNames, folderNames } from './fileIcons.data.ts'

export function iconOf(path: string, folder?: 'open' | 'closed') {
  const name = path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)!.toLowerCase()
  if (folder) {
    const known = Object.hasOwn(folderNames, name) ? folderNames[name]! : 'folder'
    return folder === 'open' ? known + '-open' : known
  }
  if (Object.hasOwn(fileNames, name)) return fileNames[name]!
  // The longest ending wins, so that a.test.ts is a test and not only TypeScript.
  for (let at = name.indexOf('.'); at >= 0; at = name.indexOf('.', at + 1)) {
    const ending = name.slice(at + 1)
    if (Object.hasOwn(fileExtensions, ending)) return fileExtensions[ending]!
  }
  return 'file'
}
