// Stands in for the optional parts of Mermaid that are not shipped. Mermaid falls back to its standard layout.
export default class Omitted {
  constructor() { throw new Error('Not included') }
  static renderToString(): never { throw new Error('Not included') }
}
