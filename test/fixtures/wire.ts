/** Serializes model input without random ids, whose digits can match a value under test. */
export const wireText = (value: unknown): string => JSON.stringify(value)
  .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '')
