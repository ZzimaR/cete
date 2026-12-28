/** Only explicitly configured sites. HTTP is reserved for numeric loopback test servers. */
export function pageUrl(value: string): URL {
  const url = new URL(value)
  if (url.username || url.password || (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname)))) throw Error('Invalid browser URL')
  return url
}

export type ReadPage = (url: string, signal: AbortSignal) => Promise<string>

export function browserClient(send: (message: { kind: 'browse'; id: number; url: string } | { kind: 'browse-cancel'; id: number }) => void) {
  let serial = 0
  const pending = new Map<number, (text?: string) => void>()
  const read: ReadPage = (url, signal) => new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const id = ++serial
    const cancel = () => {
      pending.delete(id)
      send({ kind: 'browse-cancel', id })
      reject(signal.reason)
    }
    pending.set(id, text => {
      pending.delete(id)
      signal.removeEventListener('abort', cancel)
      if (text === undefined) reject(Error('Page unavailable'))
      else resolve(text)
    })
    signal.addEventListener('abort', cancel, { once: true })
    send({ kind: 'browse', id, url })
  })
  return { read, deliver: (id: number, text?: string) => pending.get(id)?.(text) }
}
