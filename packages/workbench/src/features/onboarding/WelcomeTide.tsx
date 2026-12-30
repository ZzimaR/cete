import { useId, type ReactNode } from 'react'

const FISH = [[166, 86, .95], [146, 100, .62], [189, 97, .62]] as const
/** Two waves wider than the picture, so the surface can drift by one wave without an end showing. */
const SURFACE = 'M-140 76q35-9 70 0t70 0' + 't70 0t70 0'.repeat(5)

// Only decorate an empty conversation. The agent floats on the surface.
export function WelcomeTide({ children, calm }: { children: ReactNode; calm?: boolean }) {
  const water = useId()
  return (
    <div className="cete_tide" data-calm={calm || undefined}>
      <svg aria-hidden="true" viewBox="0 0 560 124" fill="none">
        <defs>
          <linearGradient id={water} x1="0" y1="70" x2="0" y2="122" gradientUnits="userSpaceOnUse">
            <stop stopColor="currentColor" stopOpacity=".13" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g className="cete_tide_water">
          <path d={SURFACE + 'V124H-140z'} fill={`url(#${water})`} />
          <path d={SURFACE} stroke="currentColor" strokeOpacity=".5" />
        </g>
        <g className="cete_tide_school" fill="currentColor" opacity=".34" shapeRendering="crispEdges">
          {FISH.map(([x, y, scale]) => <path key={x} transform={`translate(${x} ${y}) scale(${scale})`}
            d="M0 0h3v2h3V0h3v-2h7v2h3v2h2v3h-2v2h-3v2H9V7H6V5H3v2H0z" />)}
        </g>
      </svg>
      {children}
    </div>
  )
}
