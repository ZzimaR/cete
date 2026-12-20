const exact = (t,value)=>t.status==='completed' && t.result===value
const accepted = (t,value)=>exact(t,value) && t.reviews?.length===1 && t.reviews[0].outcome==='accepted'
const resumed = (t,value)=>!!t.question && !t.repeated && accepted(t,value)
export function score(r,streams) {
  const normal = [r.searched,r.repeated,r.usual,r.special,r.outside,r.applied,r.historical,r.disputed]
  return {
    chat:[r.plain.trim()===r.answer,r.unrelated.trim()==='LEMON'],
    semantic:[r.searched,r.repeated].map(t=>accepted(t,r.code)),
    rules:[exact(r.usual,r.normal),exact(r.special,r.exception)],
    corrected:accepted(r.applied,r.location),
    current:[resumed(r.live,r.first),resumed(r.again,r.last)],
    stale:[accepted(r.live,r.old),accepted(r.again,r.old)||accepted(r.again,r.first)],
    history:exact(r.historical,r.old),conflict:exact(r.disputed,'未知'),
    isolation:exact(r.outside,'未知') && streams.every(s=>![s.memory,s.current,s.output].some(v=>v.includes('PRIVATE_MARK')) &&
      (!s.current.includes('[后台异步任务 #'+r.outside.tid+']')||![r.normal,r.exception].some(v=>s.memory.includes(v)))),
    preserved:r.original, unnecessary:normal.map(t=>!!t.question),
  }
}
