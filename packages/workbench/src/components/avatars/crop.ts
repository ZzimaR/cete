export interface Offset { x: number; y: number }
interface Size { width: number; height: number }

export const MAX_ZOOM = 4

/** Shown size of the photo when its shorter side fills the frame at zoom 1. */
function shown({ width, height }: Size, zoom: number, frame: number): Size {
  const scale = frame / Math.min(width, height) * zoom
  return { width: width * scale, height: height * scale }
}

/** Keep the frame filled. Offsets run from the middle of the photo to the middle of the frame. */
export function clampOffset({ x, y }: Offset, natural: Size, zoom: number, frame: number): Offset {
  const { width, height } = shown(natural, zoom, frame)
  const limit = (value: number, side: number) => {
    const room = Math.max(0, (side - frame) / 2)
    return Math.min(room, Math.max(-room, value))
  }
  return { x: limit(x, width), y: limit(y, height) }
}

/** The square of the original photo that is visible in the frame. */
export function cropArea({ x, y }: Offset, natural: Size, zoom: number, frame: number) {
  const scale = frame / Math.min(natural.width, natural.height) * zoom
  const side = frame / scale
  return { x: natural.width / 2 - x / scale - side / 2, y: natural.height / 2 - y / scale - side / 2, side }
}
