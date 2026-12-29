import type { ReactNode } from 'react'
import type { ConfigPageForm } from './ConfigPage.tsx'
import { t } from '../../i18n/index.ts'

/** Until the host answers, the defaults would look like the reader's own choices. */
export function FormReady({ form, children }: { form?: ConfigPageForm; children: (form: ConfigPageForm) => ReactNode }) {
  if (!form) return <div className="cete_hint">{t("当前视图未挂载可写配置表单，请在 DSH 插件设置页中调整默认参数。")}</div>
  if (!form.state.value && !form.state.writable) return <div className="cete_hint" role="status">{t("加载中...")}</div>
  return children(form)
}
