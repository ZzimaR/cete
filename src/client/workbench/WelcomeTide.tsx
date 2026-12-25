import type { ReactNode } from 'react'

// Only decorate an empty conversation. Keep the selected avatar as its identity.
export function WelcomeTide({ children }: { children: ReactNode }) {
  return (
    <div className="cete_tide">
      <svg aria-hidden="true" viewBox="0 0 560 124" fill="none">
        <g stroke="currentColor" strokeWidth=".9">
          {Array.from({ length: 7 }, (_, i) => (
            <path key={i} opacity={0.24 - i * 0.027}
              d={`M0 ${72 + 4 * i} C110 ${-30 + i * 15} 180 ${152 - i * 5} 290 65 S440 ${130 + i * 8} 560 ${42 + i * 5}`} />
          ))}
        </g>
        <g fill="currentColor" shapeRendering="crispEdges">
          {[[127, 41, 1.1], [98, 57, .72], [117, 68, .56], [401, 71, -1.2], [430, 56, -.78]].map(([x,y,s]) => (
            <path key={x} transform={`translate(${x} ${y}) scale(${s} ${Math.abs(s!)})`} opacity=".75"
              d="M0 0h3v2h3V0h3v-2h7v2h3v2h2v3h-2v2h-3v2H9V7H6V5H3v2H0z" />
          ))}
          <path d="M192 16h3v5h5v3h-5v5h-3v-5h-5v-3h5zm158 71h2v4h4v2h-4v4h-2v-4h-4v-2h4z"/>
          <path opacity=".65" d="M370 30h5v5h-5zM152 83h4v4h-4zM208 71h3v3h-3zM392 20h3v3h-3zM316 8h3v3h-3z"/>
        </g>
      </svg>
      {children}
    </div>
  )
}
