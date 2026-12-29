import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { useEffect, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { errorMessage } from '../../api/http.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'

type Props = {
  current?: PublicBotRecord | null
  hostReady?: boolean
  showSubagents?: boolean
  onFillExample?: (text: string) => void
  onClose: () => void
  onEditBot: (bot: PublicBotRecord) => void
}

export function HostToolsDialog(props: Props) {
  const title = window.ceteDesktop ? t("工作区工具") : t("宿主工具")
  return <Dialog className="cete_workspace_modal" label={title} onClose={props.onClose}>
    <DialogHead title={title} onClose={props.onClose} />
    <div className="cete_modal_body"><HostTools key={props.current?.id} {...props} /></div>
  </Dialog>
}

function HostTools({ current, hostReady, showSubagents, onFillExample, onEditBot }: Pick<Props, 'current' | 'hostReady' | 'showSubagents' | 'onFillExample' | 'onEditBot'>) {
  const agent = current?.kind === 'bot' ? current : null
  const [search, setSearch] = useState('')
  const [tools, setTools] = useState<Awaited<ReturnType<typeof ceteApi.listHostTools>> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void ceteApi.listHostTools(agent?.id).then(value => { if (live) setTools(value) }).catch(error => { if (live) setError(errorMessage(error)) })
    return () => { live = false }
  }, [agent?.id])
  const delegation = tools?.filter(tool => tool.name === 'subagent' || tool.name === 'subagent_fork') ?? []
  const permitted = delegation.filter(tool => !tool.denied && !agent?.deniedTools?.includes(tool.name))
  const needsSetup = agent && (agent.mode !== 'agent' || agent.modelConfig.source !== 'dsh')
  const blocked = !current ? t("请选择一个智能体查看")
    : !agent ? t("请在成员的单聊中查看")
    : needsSetup ? t("需使用 DSH 模型和 Agent 模式")
    : !hostReady ? t("宿主服务未就绪")
    : error ? t("工具列表加载失败")
    : !tools ? t("加载中…")
    : !delegation.length ? t("未发现子智能体工具")
    : !permitted.length ? t("当前智能体已禁用") : ''
  return (
    <>
      {!window.ceteDesktop && <details className="cete_subagent_guide" open={showSubagents}>
        <summary>
          <b>{t("DSH 子智能体")}</b>
          <span>{current ? current.name + ' · ' : ''}{blocked || permitted.map(tool => tool.name).join(', ')}</span>
          <Icon name="chevronRight" size={14} />
        </summary>
        {!blocked && <>
          <p>{t("发现工具，执行时仍需检查权限")}</p>
          <p>{t("在单聊中说明要委派的任务。启动成功仅表示已派出，结果以宿主实际返回为准。")}</p>
          <button type="button" className="cete_btn" disabled={!onFillExample}
            onClick={() => onFillExample?.(t("请让 DSH 子智能体只读检查当前项目的测试覆盖，列出三处遗漏，不修改文件。"))}>
            {onFillExample ? t("填入示例") : t("已有草稿或任务，稍后再试")}
          </button>
        </>}
        {agent && !needsSetup && hostReady && tools && !delegation.length &&
          <p>{t("请检查 DSH 的 Agent 预设。部分工具只在会话运行时加载，运行后可重新打开这里查看。")}</p>}
        {agent && (needsSetup || (delegation.length > 0 && !permitted.length)) &&
          <button type="button" className="cete_btn" onClick={() => onEditBot(agent)}>{t("编辑智能体")}</button>}
        <p>{t("要让 Cete 群成员协作，请在群聊输入框的「本条安排」里选「后台并行」。")}</p>
      </details>}
      <p>{window.ceteDesktop ? t("在智能体主页的「文件与权限」里调整工具，以及改文件、运行命令和联网前是否先问你。") : t("在 DSH 配置外部插件或 MCP 应用。Agent 使用宿主实际下发的工具，并遵循该会话的权限和审批设置。")}</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {tools?.length === 0 ? <p className="cete_hint">{window.ceteDesktop ? t("当前没有可用工具。") : t("宿主当前没有全局注册的外部工具。Agent 专属工具会在它的执行会话中加载。")}</p> : null}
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
