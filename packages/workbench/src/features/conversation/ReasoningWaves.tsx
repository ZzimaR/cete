import { waveCount } from '@cete/contracts/reasoning.ts'

export function ReasoningWaves({ level, levels }: { level: string; levels: readonly string[] }) {
  const count = waveCount(level, levels)
  if (!count) return null
  // The first path is always the bottom wave. Keep extra headroom for the crest on hover.
  const intensity = count / Math.max(1, ...levels.map(id => waveCount(id, levels)))
  const amplitude = .8 + 1.35 * intensity
  const spacing = count === 4 ? 3.7 : 4.6
  return <svg key={level} className="cete_depth" viewBox="0 0 20 20" width="18" height="18"
    aria-hidden="true" data-level={level} fill="none" stroke="currentColor"
    strokeWidth={count === 4 ? 1.55 : 1.75} strokeLinecap="round">
    {Array.from({ length: count }, (_, i) => (
      <g key={i} style={{ animationDelay: i * 75 + 'ms' }}>
        <path d={`M2 ${16 - spacing * i}q2 ${amplitude} 4 0t4 0 4 0 4 0`} style={{ animationDelay: 'inherit', animationDuration: (720 - 340 * intensity) + 'ms' }} />
      </g>
    ))}
  </svg>
}
