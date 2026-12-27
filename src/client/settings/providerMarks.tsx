/**
 * Cete's own pixel drawings for model providers. They are not logos and must not imitate one:
 * most providers ask for approval before their logo is shown. Each drawing plays on the name or the service.
 */
const colors: Record<string, string> = {
  b: '#4176e6', l: '#9dbcf7', n: '#2b4a94', o: '#f0813f', y: '#f7c948', r: '#e0564f', g: '#3fa37c',
  p: '#8a6bd8', t: '#a9714b', s: '#9aa3b2', w: '#fdfdfb', c: '#b4c4e2', k: '#efcf9c',
}

const drawings: Record<string, string> = {
  // A rocket for a moonshot.
  moonshot: `
.....rr.....
....rrrr....
....cccc....
...cwwwcc...
...ccbbcc...
...ccbbcc...
...cccccc...
..rccccccr..
.rrccccccrr.
.rr.ssss.rr.
.....yy.....
.....oo.....`,
  // The furnace fire in 百炼.
  qwen: `
.....r......
.....rr.....
....rrr.....
....rrrr.r..
..r.rrorrr..
..rrroorrr..
.rrroooorrr.
.rrooyyoorr.
.rrooyyyoor.
.rroyyyyoor.
..rroyyoor..
...rrrrrr...`,
  // An open book for 智谱.
  zhipu: `
............
.gggg..gggg.
gwwwwggwwwwg
gwwwwwwwwwwg
gwsswwwwsswg
gwwwwggwwwwg
gwsswggwsswg
gwwwwggwwwwg
gwwwwggwwwwg
ggggwggwgggg
....gggg....
............`,
  // A chip for silicon.
  siliconflow: `
...p.pp.p...
............
..pppppppp..
p.pllllllp.p
..plppppnp..
p.plpyypnp.p
p.plpyypnp.p
..plppppnp..
p.pnnnnnnp.p
..pppppppp..
............
...p.pp.p...`,
  // A quill, because people write.
  anthropic: `
.........tt.
.......ttot.
......ttot..
.....ttoot..
....ttoot...
....totot...
...tttot....
...tott.....
..sttt......
..s.........
.s..........
nnnn........`,
  // A door left open.
  openai: `
............
.tttttttttt.
.tyyyyyybbt.
.tyyyyybbbt.
.tyyyybbbbt.
.tyyyybbbbt.
.tyyyywbbbt.
.tyyyybbbbt.
.tyyyybbbbt.
.tyyyyybbbt.
.tyyyyyybbt.
ssssssssssss`,
  // Twin fish.
  gemini: `
............
....bbbb..b.
..bbbbbbbbb.
.bnbbbbbbb..
..bbbbbbbbb.
....bbbb..b.
.o..oooo....
.ooooooooo..
..ooooooono.
.ooooooooo..
.o..oooo....
............`,
  // A stopwatch for fast answers.
  groq: `
....rrrr....
.....rr..r..
...ssssss.r.
..swwwwwws..
.swwwwwwwws.
.swwwwnwwws.
.swwwwnwwws.
.swwwwnnnws.
.swwwwwwwws.
..swwwwwws..
...ssssss...
............`,
  // A signpost: one stop, many ways.
  openrouter: `
.....tt.....
.ggggggggg..
.gggggggggg.
.ggggggggg..
.....tt.....
..bbbbbbbbb.
.bbbbbbbbbb.
..bbbbbbbbb.
.....tt.....
.....tt.....
.....tt.....
...tttttt...`,
  // A house: the model lives on this computer.
  ollama: `
.....rr.....
....rrrr..t.
...rrrrrr.t.
..rrrrrrrrt.
.rrrrrrrrrr.
rrkkkkkkkkrr
..kyykkttk..
..kyykkttk..
..kkkkkttk..
..kkkkkttk..
..kkkkkttk..
............`,
  // A desk monitor with a prompt.
  lmstudio: `
............
.ssssssssss.
.snnnnnnnns.
.snynnnnnns.
.snnynnnnns.
.snynyynnns.
.snnnnnnnns.
.ssssssssss.
.....ss.....
.....ss.....
...ssssss...
............`,
}

const paths = new Map<string, { color: string; d: string }[]>()
function pathsOf(id: string) {
  let found = paths.get(id)
  if (!found && Object.hasOwn(drawings, id)) {
    const cells = new Map<string, string>()
    drawings[id]!.trim().split('\n').forEach((row, y) => {
      for (const { 0: run, index } of row.matchAll(/([a-z])\1*/g)) {
        cells.set(run[0]!, (cells.get(run[0]!) ?? '') + `M${index} ${y}h${run.length}v1h-${run.length}z`)
      }
    })
    found = [...cells].map(([key, d]) => ({ color: colors[key]!, d }))
    paths.set(id, found)
  }
  return found
}

/** Nothing for providers without a drawing, so the caller can fall back to a letter. */
export function providerDrawing(id?: string) {
  const parts = id && pathsOf(id)
  return parts && <svg width="24" height="24" viewBox="0 0 12 12" shapeRendering="crispEdges">
    {parts.map(({ color, d }) => <path key={color} fill={color} d={d} />)}
  </svg>
}
