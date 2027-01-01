import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import assert from 'node:assert/strict'

const diagnose=process.argv.includes('diagnose')
const browser=await chromium.launch({channel:'msedge',headless:true})
try {
 for(const unlocked of [false,true]){
  const errors=[]
  const page=await newTestPage(browser,{viewport:{width:1280,height:720}})
  try {
   page.on('pageerror',err=>errors.push(err.message))
   page.on('console',msg=>{
    if(msg.type()==='error'||/GPUValidationError|uncaptured error/.test(msg.text()))errors.push(msg.text().slice(0,200))
   })
   page.setDefaultTimeout(45000)
   await page.goto((process.env.ADRIFT_URL||'http://127.0.0.1:5184/')+'?qa')
   await page.waitForFunction(()=>window.qa&&!document.querySelector('#start').disabled)
   await page.click('#start')
   if(!unlocked)await page.evaluate(()=>window.simulateCanvasLock())
   await page.evaluate(()=>{
    const {s,deck}=window.qa
    Object.assign(s.player,deck.stations.prep)
    s.kitchen.step=2
    window.moves={pointer:0,mouse:0}
    for(const type of ['pointer','mouse']){
     window.addEventListener(type+'move',e=>{if(e.buttons&1)window.moves[type]+=Math.abs(e.movementX)},true)
    }
   })
   const status=()=>page.evaluate(()=>{
    const {control:c,s}=window.qa
    return {step:s.kitchen.step,held:c.held,progress:c.progress,time:s.time,locked:!!document.pointerLockElement,
     label:document.querySelector('#activity').textContent,moves:window.moves}
   })
   const stroke=async()=>{
    for(const x of [470,810,470,810,470])await page.mouse.move(x,360,{steps:6})
   }
   await page.keyboard.press('e')
   await page.waitForFunction(()=>window.qa.control.task==='meal'&&window.qa.control.since>.6)
   await page.mouse.move(640,360)
   await page.mouse.down()
   await page.waitForTimeout(650)
   const hold=await status()
   console.log('Hold',JSON.stringify(hold))
   await stroke()
   await page.waitForTimeout(120)
   const moved=await status()
   console.log('Strokes',JSON.stringify(moved))
   await page.mouse.up()
   if(diagnose)continue
   assert.equal(hold.locked,!unlocked)
   assert.ok(hold.held&&hold.progress>0&&hold.progress<1)
   assert.ok(moved.progress-hold.progress>(moved.time-hold.time)/3.6*1.1,'A swipe should advance faster than holding alone')
   const stopped=await status()
   await page.waitForTimeout(320)
   assert.equal((await status()).progress,stopped.progress)
   await page.mouse.down()
   await page.waitForFunction(()=>window.qa.s.kitchen.step===3,null,{timeout:12000})
   await page.waitForTimeout(760)
   const next=await status()
   assert.equal(next.progress,0,'An uninterrupted hold must stop at the next recipe step')
   assert.equal(next.held,false)
   assert.match(await page.locator('#keys').innerText(),/Release, then hold again/i)
   await page.mouse.up()
   await page.keyboard.down('Space')
   await page.waitForFunction(()=>window.qa.s.kitchen.step===4,null,{timeout:12000})
   await page.keyboard.up('Space')
   assert.equal((await status()).progress,0)
   assert.deepEqual(errors,[])
   console.log(unlocked?'Unlocked':'Simulated pointer lock','scaling, release, resume, one action per press and Space passed')
  }finally{await page.close()}
 }
}finally{await browser.close()}
