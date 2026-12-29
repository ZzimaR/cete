import { iconOf } from './fileIconName.ts'
import { iconSvg } from './fileIcons.data.ts'

/** Icon, name and, in lighter text, the folder. The full path is the tip. */
export function FileLabel({ path }: { path: string }) {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return <span className="cete_file_label" title={path}>
    <FileIcon path={path} /><bdi>{path.slice(at + 1)}</bdi>{at > 0 && <small><bdi>{path.slice(0, at)}</bdi></small>}
  </span>
}

const sources = new Map<string, string>()

/** The colored picture beside a file or folder name. As an image, ids inside one icon never meet those of another. */
export function FileIcon({ path, folder, size = 16 }: { path: string; folder?: 'open' | 'closed'; size?: number }) {
  const icon = iconOf(path, folder)
  let src = sources.get(icon)
  if (!src) sources.set(icon, src = 'data:image/svg+xml,' + encodeURIComponent(iconSvg[icon]!))
  return <img className="cete_file_icon" src={src} width={size} height={size} alt="" draggable={false} />
}
