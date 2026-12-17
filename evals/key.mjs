import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'

export async function evaluationKey() {
  if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY
  try {
    const local = await readFile(new URL('../.env.local', import.meta.url), 'utf8')
    const key = parseEnv(local).DEEPSEEK_API_KEY
    if (key) return key
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  throw new Error('Set DEEPSEEK_API_KEY in the environment or .env.local')
}
