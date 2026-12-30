import type { MemoryGap, MemoryUse } from '@cete/contracts/memory-use.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

type Guidance = MemoryUse | MemoryGap

function explanation(reason: Guidance['reason']) {
  switch (reason) {
    case 'agreement': return t("The current request takes precedence")
    case 'supported': return t("This version has independent review evidence")
    case 'durable': return t("The requested fact is stable")
    case 'historical': return t("For historical reference only")
    case 'disputed': return t("Check applicability after a previous misuse or return.")
    case 'condition': return t("Check for exceptions")
    case 'excerpt': return t("Only an excerpt was loaded. Check the original.")
    case 'inference': return t("Verify against the current evidence")
    case 'observation': return t("Past observations cannot establish current conditions")
    case 'conflict': return t("Conflicting or pending changes. Recall paused.")
    case 'current': return t("Past records excluded because current evidence is missing")
  }
}

export function MemoryUseHint({ advice, brief }: { advice: Guidance; brief?: boolean }) {
  const { action, reason } = advice
  const title = explanation(reason)
  return <span className="cete_use_hint" title={title}>
    <span className="cete_use_label" data-action={action}>
      <Icon name={action === 'use' ? 'check' : action === 'ask' ? 'users' : 'search'} size={13} />
      {reason === 'agreement' ? t("memory::Default") : action === 'use' ? t("Can use directly") : action === 'ask' ? t("Needs your input") : t("Verify first")}
    </span>
    {!brief && <span>{title}</span>}
  </span>
}
