import { resolve } from 'node:path'

export const executablePath = resolve('apps/desktop/out', process.env.CETE_TEST_PACKAGE === '1' ? 'test' : '', 'Cete-win32-x64/Cete.exe')
