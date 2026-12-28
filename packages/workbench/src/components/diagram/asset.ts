import mermaid from 'mermaid'
import { themes, type ThemeColor, type ThemeName } from '../../shared/themes/index.ts'

/**
 * Built as its own file (lib/diagram.js) and loaded when the first diagram appears.
 * Two optional parts of Mermaid are left out to halve its size: ELK layout and formulas inside labels.
 */
export interface DiagramImage { url: string; width: number; height: number }
export type DrawDiagram = (source: string, dark: boolean, theme: ThemeName) => Promise<DiagramImage>

declare global {
  interface Window { ceteDrawDiagram?: DrawDiagram }
}

/** Halfway steps between two theme colors. Mermaid needs plain hex values. */
function mix(from: string, to: string, share: number) {
  const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16)
  return '#' + [1, 3, 5].map(at => Math.round(part(from, at) + (part(to, at) - part(from, at)) * share).toString(16).padStart(2, '0')).join('')
}

/** Boxes and notes keep their hue in every theme. Paper, lines and text follow the theme. */
function baseColors(theme: ThemeName, dark: boolean) {
  const color = (name: ThemeColor) => themes[theme].colors[name][dark ? 1 : 0]
  const surface = color('surface'), raised = color('surface-2'), line = color('fg-4'), text = color('fg')
  return {
    background: surface, edgeLabelBackground: surface, primaryTextColor: text, textColor: text, lineColor: line,
    secondaryColor: raised, secondaryBorderColor: mix(raised, line, .4), tertiaryColor: mix(surface, raised, .5), tertiaryBorderColor: mix(raised, line, .22),
    ...(dark ? { primaryColor: '#2f3a57', primaryBorderColor: '#5f7bc4', noteBkgColor: '#453f2c', noteBorderColor: '#7a6d42' }
      : { primaryColor: '#eef2fd', primaryBorderColor: '#9db3f0', noteBkgColor: '#fdf6e3', noteBorderColor: '#e0cf9c' }),
  }
}

/** Slices, branches and timelines need colours that can be told apart. */
const series = {
  light: ['#b3c4f5', '#f5caa6', '#b2dcbc', '#e6bcd9', '#eed993', '#aed5e2'],
  dark: ['#4a62a8', '#96633f', '#47795a', '#85547a', '#80713c', '#437488'],
}

function variables(base: ReturnType<typeof baseColors>, dark: boolean) {
  const colors = series[dark ? 'dark' : 'light']
  const text = base.textColor, values: Record<string, string | boolean> = {
    ...base, darkMode: dark, fontSize: '14px', titleColor: text, signalColor: base.lineColor, signalTextColor: text,
    pieStrokeColor: base.background, pieOuterStrokeWidth: '0px', pieStrokeWidth: '2px', pieOpacity: '1', pieTitleTextSize: '16px',
    pieSectionTextSize: '13px', pieLegendTextSize: '13px', pieTitleTextColor: text, pieSectionTextColor: text, pieLegendTextColor: text,
    noteTextColor: text, actorTextColor: text, labelTextColor: text, loopTextColor: text, git0: colors[0]!,
    sectionBkgColor: base.secondaryColor, altSectionBkgColor: base.background, sectionBkgColor2: base.secondaryColor, gridColor: base.tertiaryBorderColor,
    taskBkgColor: colors[0]!, taskBorderColor: colors[0]!, taskTextColor: text, taskTextDarkColor: text, taskTextOutsideColor: text,
    activeTaskBkgColor: colors[1]!, activeTaskBorderColor: colors[1]!, doneTaskBkgColor: base.secondaryColor, doneTaskBorderColor: base.secondaryBorderColor,
  }
  for (let i = 0; i < 12; i += 1) {
    const color = colors[i % colors.length]!
    Object.assign(values, { ['cScale' + i]: color, ['cScaleLabel' + i]: text, ['cScaleInv' + i]: base.lineColor, ['pie' + (i + 1)]: color })
  }
  return values
}

let serial = 0

window.ceteDrawDiagram = async (source, dark, theme) => {
  const base = baseColors(theme, dark)
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, layout: 'dagre', look: 'classic', htmlLabels: false,
    theme: 'base', themeVariables: variables(base, dark),
    themeCSS: `.node rect { rx: 6px; ry: 6px } .pieOuterCircle { stroke: none }
      .grid .tick line { stroke: ${base.tertiaryBorderColor} } .section-root text { fill: ${base.textColor} }`,
    fontFamily: "'Segoe UI', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
    flowchart: { curve: 'basis', padding: 12, nodeSpacing: 34, rankSpacing: 38 }, gantt: { useWidth: 760, axisFormat: '%m-%d' }, maxTextSize: 50_000, maxEdges: 500,
  })
  const { svg } = await mermaid.render('cete-diagram-' + ++serial, source)
  // An image cannot run scripts, follow links or load anything, whatever the model wrote.
  const image = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const [, , width, height] = (image.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  if (image.nodeName !== 'svg' || !width || !height) throw new Error('Unreadable diagram')
  image.setAttribute('width', String(Math.ceil(width)))
  image.setAttribute('height', String(Math.ceil(height)))
  image.style.removeProperty('max-width')
  // Without HTML labels Mermaid leaves the names of plain states at the left edge.
  for (const label of image.querySelectorAll('.statediagram-state > .basic + .label')) {
    label.setAttribute('transform', (label.getAttribute('transform') ?? '').replace(/translate\([^,]+/, 'translate(0'))
    label.querySelectorAll('text').forEach(text => text.setAttribute('text-anchor', 'middle'))
  }
  return { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(image)), width, height }
}
