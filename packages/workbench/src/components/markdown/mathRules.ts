/**
 * `$…$` also appears in prices and shell variables, so a formula has no space inside its dollars,
 * is not followed by a letter or digit, and only contains Chinese inside \text{…}.
 */
export const INLINE_MATH = String.raw`(?<![\\$\w])\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\w$])|\\\((.+?)\\\)`
export const DISPLAY_MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g

export function isFormula(tex: string) {
  return !/[\p{Script=Han}，。、；：？！]/u.test(tex.replace(/\\(?:text|mbox|textbf|operatorname|mathrm)\{[^{}]*\}/g, ''))
}
