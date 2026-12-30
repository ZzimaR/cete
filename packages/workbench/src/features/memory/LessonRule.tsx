import { formatRule, MAX_EXCEPTIONS, readRule, type LessonRule } from '@cete/contracts/lesson-rules.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

export function RuleText({ content }: { content: string }) {
  const { base, exceptions } = readRule(content)
  if (!exceptions.length) return <>{content}</>
  return <span className="cete_rule">
    <span className="cete_rule_row"><span>{t("lesson::Default")}</span><span>{base}</span></span>
    {exceptions.map(({ when, action }, i) => <span key={i} className="cete_rule_row" data-exception>
      <span>{t("Exception")}</span>
      <span><strong>{when}</strong><Icon name="arrowRight" size={14} />{action}</span>
    </span>)}
  </span>
}

export function ruleError(rule: LessonRule) {
  const conditions = rule.exceptions.map(e => e.when.trim())
  if (new Set(conditions).size !== conditions.length) return t("Keep only one action for each condition.")
  if (rule.exceptions.some(e => /[「」\r\n]/.test(e.when))) return t("Conditions cannot contain 「」 or line breaks.")
  if (formatRule(rule).length > 4000) return t("Memory text must be at most 4,000 characters.")
  if (!rule.base.trim() || rule.exceptions.some(e => !e.when.trim() || !e.action.trim())) return t("Complete the default and each exception.")
}

export function RuleEditor({ rule, onChange }: { rule: LessonRule; onChange: (next: LessonRule) => void }) {
  const { exceptions } = rule
  const change = (i: number, field: 'when' | 'action', value: string) =>
    onChange({ ...rule, exceptions: exceptions.map((e, index) => index === i ? { ...e, [field]: value } : e) })
  const error = ruleError(rule)
  return <div className="cete_rule_editor">
    <label className="cete_field">
      <span className="cete_label">{t("lesson::Default")}</span>
      <textarea className="cete_textarea" rows={2} maxLength={4000} required value={rule.base}
        onChange={e => onChange({ ...rule, base: e.target.value })} />
    </label>
    {exceptions.map(({ when, action }, i) => <div className="cete_rule_inputs" key={i}>
      <label className="cete_field">
        <span className="cete_label">{t("Applies when")}</span>
        <input className="cete_input" required maxLength={80} value={when} onChange={e => change(i, 'when', e.target.value)} />
      </label>
      <label className="cete_field">
        <span className="cete_label">{t("Use instead")}</span>
        <input className="cete_input" required maxLength={220} value={action} onChange={e => change(i, 'action', e.target.value)} />
      </label>
      <button type="button" className="cete_icon_btn" title={t("Remove exception")} aria-label={t("Remove exception")}
        onClick={() => onChange({ ...rule, exceptions: exceptions.filter((_, index) => i !== index) })}>
        <Icon name="close" size={16} />
      </button>
    </div>)}
    {exceptions.length < MAX_EXCEPTIONS && <button type="button" className="cete_memory_link"
      onClick={() => onChange({ ...rule, exceptions: [...exceptions, { when: '', action: '' }] })}>
      <Icon name="plus" size={14} />{t("Add exception")}
    </button>}
    {error && <span className="cete_hint" role="status">{error}</span>}
  </div>
}
