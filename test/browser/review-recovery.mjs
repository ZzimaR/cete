// Disposable Web host only. Loopback serves fixed public/synthetic P6 responses, no remote model.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const url=process.env.CETE_WEB_URL
assert.ok(url && ['localhost','127.0.0.1'].includes(new URL(url).hostname))
const item=JSON.parse(readFileSync(new URL('../fixtures/review-record.json',import.meta.url),'utf8'))
const worker=JSON.stringify(item.worker),review=JSON.stringify(item.review)
const {evidence,deliverable}=JSON.parse(worker)
assert.equal(deliverable,item.good)
assert.equal(JSON.parse(review).decision,'accept')
const traffic=[]
let forwarded=false
const server=createServer(async(req,res)=>{
  const data=[]
  for await (const b of req)data.push(b)
  const {model,messages}=JSON.parse(Buffer.concat(data))
  traffic.push(model)
  if(model==='editor'){
    const text=JSON.stringify(messages)
    if(text.includes(evidence)||!text.includes(deliverable))forwarded=true
    // Rejected keys are not retried, so the review pauses until the user resumes it.
    if(traffic.length===2){res.writeHead(401);res.end('rejected');return}
  }
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const reply=model==='editor'?review:worker
  res.end('data: '+JSON.stringify({choices:[{delta:{content:reply},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch(process.env.CETE_BROWSER_CHANNEL?{channel:process.env.CETE_BROWSER_CHANNEL}:{})
let page
try{
  page=await browser.newPage({locale:'zh-CN',viewport:{width:1360,height:900},reducedMotion:'reduce'})
  page.setDefaultTimeout(15000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.name))
  await page.goto(url)
  const mask=page.locator('[role=presentation] > [aria-hidden=true]').first()
  const proceed=page.getByRole('button',{name:/^(Continue|继续)$/}).first()
  await page.addLocatorHandler(mask,async()=>{
    if(await proceed.isVisible())await proceed.click({timeout:600}).catch(()=>{})
    else await mask.click({timeout:600,position:{x:4,y:4}}).catch(()=>{})
  },{noWaitAfter:true})
  const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
  const open=button(page,'Cete').first()
  await open.waitFor()
  const add=body=>page.evaluate(async payload=>{
    const r=await fetch('/api/cete/bots-save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
    if(!r.ok)throw Error('Create failed: '+r.status)
    return (await r.json()).bot.id
  },body)
  const profile=(name,model)=>add({name,mode:'chat',kind:'bot',memoryWritePolicy:'manual',modelConfig:{
    source:'custom',model,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'}})
  const ids=[await profile('安琪','analyst'),await profile('远航','editor')]
  const name='本周交付核对'
  const id=await add({name,kind:'room',memberIds:ids,memoryWritePolicy:'manual'})
  const shell=page.locator('.cete_shell')
  const enter=async()=>{
    await page.reload()
    await open.click()
    await shell.locator('.cete_item').filter({hasText:name}).first().click()
  }
  await enter()
  await button(shell,'本条安排').click()
  await shell.getByText('交付验收',{exact:true}).click()
  const input=shell.locator('.cete_composer_input')
  await input.fill('@安琪 @远航 '+item.message)
  await shell.getByTitle('发送',{exact:true}).click()
  const state=async status=>{
    const end=Date.now()+15000
    let summary
    do {
      summary=await page.evaluate(async id=>{
        const r=await fetch('/api/cete/tasks?conversationId='+encodeURIComponent(id))
        if(!r.ok)throw Error('Tasks failed: '+r.status)
        return (await r.json()).tasks.map(t=>[t.status,t.reviewPhase,t.pauseReason])
      },id)
      if(summary.length===1&&summary[0][0]===status)return
      await wait(250)
    }while(Date.now()<end)
    assert.fail('Task state '+JSON.stringify(summary))
  }
  await state('paused')
  assert.deepEqual(traffic,['analyst','editor'])
  await enter()
  const drawer=shell.locator('.cete_proj_drawer')
  await button(shell,'群聊面板').click()
  await drawer.getByRole('tab', { name: '成果', exact: true }).click()
  const card=drawer.locator('.cete_product')
  await card.locator('.cete_product_toggle').click()
  await page.setViewportSize({width:375,height:844})
  const capture=async f=>{
    assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
    if(process.env.CETE_SHOTS)await card.screenshot({path:join(process.env.CETE_SHOTS,f+'.png')})
  }
  await button(card,'继续验收').waitFor()
  assert.equal(await card.getByText('交付内容',{exact:true}).count(),0)
  await capture('retained')
  const resume=button(card,'继续验收')
  const fill=()=>resume.evaluate(e=>getComputedStyle(e).backgroundColor)
  await resume.hover()
  await wait(180)
  assert.doesNotMatch(await fill(),/^rgba|\/ /,'Primary action must stay solid when hovered')
  await button(card,'补充指令').click()
  await card.getByText('补充要求会撤回原稿，交给执行人重新处理。',{exact:true}).waitFor()
  assert.equal(await resume.count(),0)
  await capture('guidance')
  await button(card,'取消').click()
  assert.deepEqual(traffic,['analyst','editor'])
  await button(card,'继续验收').click()
  await state('completed')
  await card.getByText('验收通过',{exact:true}).first().waitFor()
  const details=card.getByText('交付内容',{exact:true})
  if(!await details.evaluate(e=>e.parentElement.open))await details.click()
  await card.getByText(deliverable,{exact:true}).first().waitFor()
  await capture('recovered')
  assert.equal(await shell.getByText(evidence,{exact:false}).count(),0)
  assert.equal(await card.getByText('第 2 版',{exact:true}).count(),0)
  assert.deepEqual(traffic,['analyst','editor','editor'])
  assert.equal(forwarded,false)
  assert.deepEqual(errors,[])
  console.log('Draft recovered via browser, delivered once',traffic)
}finally{
  console.log('Local provider calls',traffic)
  await browser.close()
  server.closeAllConnections()
  server.close()
}
