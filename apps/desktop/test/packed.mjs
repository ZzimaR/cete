import { resolve } from 'node:path'
import { packageOutput } from '../package-output.mjs'

const { platform, arch } = process
const program = platform === 'win32' ? 'Cete.exe' : platform === 'darwin' ? 'Cete.app/Contents/MacOS/Cete' : 'Cete'
export const executablePath = resolve('apps/desktop', packageOutput(), `Cete-${platform}-${arch}`, program)
