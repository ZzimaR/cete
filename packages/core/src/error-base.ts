/** The plugin build supplies its own error base for structured host diagnostics. */
export class RuntimeError extends Error {
  readonly code: string
  constructor(message: string, code: string, options?: ErrorOptions) {
    super(message, options)
    this.code = code
  }
}
