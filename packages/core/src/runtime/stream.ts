/** Cancel a stalled next() even if the provider ignores the supplied signal. */
export async function* cancellable<T>(stream: AsyncIterable<T>, signal: AbortSignal, cancelled = () => signal.reason) {
  const iterator = stream[Symbol.asyncIterator]()
  let done = false
  try {
    while (!signal.aborted) {
      const pending = Promise.withResolvers<IteratorResult<T>>()
      const stop = () => pending.reject(cancelled())
      signal.addEventListener('abort', stop, { once: true })
      try {
        void iterator.next().then(pending.resolve, pending.reject)
        const item = await pending.promise
        if (signal.aborted) throw cancelled()
        if (item.done) { done = true; return }
        yield item.value
      } finally {
        signal.removeEventListener('abort', stop)
      }
    }
    throw cancelled()
  } finally {
    // A provider may also leave return() pending behind its stalled next().
    if (!done) void Promise.resolve().then(() => iterator.return?.()).catch(() => {})
  }
}
