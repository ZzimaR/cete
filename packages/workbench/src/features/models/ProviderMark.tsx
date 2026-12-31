import { planFor } from '@cete/contracts/plans.ts'
import type { ReactNode } from 'react'
import { isBuiltInProvider, localProviders, providers, type BuiltInProviderId } from '@cete/contracts/providers.ts'
import { logos } from './logos.ts'

const origins = [
  ...(Object.keys(providers) as BuiltInProviderId[]).map(id => ({ id: id as string, url: providers[id]!.url as string })), ...localProviders,
]

/** A custom connection to a known address belongs to that provider, whatever the user named it. */
function known(id?: string, url?: string) {
  if (!id) return
  if (isBuiltInProvider(id) || localProviders.some(item => item.id === id)) return id
  return url && origins.find(item => item.url === url)?.id
}

/** Only the logo, for a place without room for a mark of its own. */
export function ProviderLogo({ id, url, fallback }: { id?: string; url?: string; fallback: ReactNode }) {
  const logo = planFor(id)?.logo ?? logos[known(id, url) ?? '']
  return logo ? <>
    <img src={logo.light} alt="" data-swap={logo.dark ? '' : undefined} />
    {logo.dark && <img src={logo.dark} alt="" data-dark="" />}
  </> : fallback
}

/** The provider's logo where its owner allows that, otherwise its first letter on a color of its own. Anything from outside, such as a plugin, has no `id` and gets the letter. */
export function ProviderMark({ id, name, url }: { id?: string; name: string; url?: string }) {
  const provider = known(id, url)
  if (provider && (planFor(provider)?.logo || logos[provider])) return <span className="cete_provider_mark" data-logo="" aria-hidden="true"><ProviderLogo id={provider} fallback={null} /></span>
  const at = provider ? origins.findIndex(item => item.id === provider) : [...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0)
  return <span className="cete_provider_mark" data-tone={at % 5 + 1} aria-hidden="true">{[...name.trim()][0]?.toUpperCase()}</span>
}
