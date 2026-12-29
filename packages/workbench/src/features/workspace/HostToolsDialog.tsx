import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { useEffect, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { errorMessage } from '../../api/http.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'

type Props = {
  current?: PublicBotRecord | null
  onClose: () => void
}

export function HostToolsDialog(props: Props) {
  const title = t("工作区工具")
  return <Dialog className="cete_workspace_modal" label={title} onClose={props.onClose}>
    <DialogHead title={title} onClose={props.onClose} />
    <div className="cete_modal_body"><HostTools key={props.current?.id} current={props.current} /></div>
  </Dialog>
}

function HostTools({ current }: Pick<Props, 'current'>) {
  const agent = current?.kind === 'bot' ? current : null
  const [search, setSearch] = useState('')
  const [tools, setTools] = useState<Awaited<ReturnType<typeof ceteApi.listHostTools>> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void ceteApi.listHostTools(agent?.id).then(value => { if (live) setTools(value) }).catch(error => { if (live) setError(errorMessage(error)) })
    return () => { live = false }
  }, [agent?.id])
  return (
    <>
      <p>{t("在智能体主页的「文件与权限」里调整工具，以及改文件、运行命令和联网前是否先问你。")}</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {tools?.length === 0 ? <p className="cete_hint">{t("当前没有可用工具。")}</p> : null}
      {tools?.length ? <>
        <input type="search" className="cete_input" value={search} onChange={event => setSearch(event.target.value)}
          placeholder={t("搜索工具名称或说明")} aria-label={t("搜索工具名称或说明")} />
        <div className="cete_host_tools">
          {tools.filter(tool => (tool.name + ' ' + tool.description).toLowerCase().includes(search.trim().toLowerCase()))
            .map(tool => <div key={tool.name}><strong>{tool.name}{tool.denied ? ' · ' + t("当前智能体已禁用") : ''}</strong><span>{tool.description}</span></div>)}
          <p className="cete_hint">{t("没有匹配的工具。")}</p>
        </div>
      </> : null}
    </>
  )
}
