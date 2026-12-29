import { resolve } from 'node:path'

const { platform, arch } = process
const program = platform === 'win32' ? 'Cete.exe' : platform === 'darwin' ? 'Cete.app/Contents/MacOS/Cete' : 'Cete'
export const executablePath = resolve('apps/desktop/out', process.env.CETE_TEST_PACKAGE === '1' ? 'test' : '', `Cete-${platform}-${arch}`, program)
