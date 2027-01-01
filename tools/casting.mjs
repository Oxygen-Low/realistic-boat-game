import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
await mkdir('qa-output',{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const errors=[]
 const page=await newTestPage(browser,{viewport:{width:1280,height:720}})
 const unlocked=process.argv.includes('unlocked')
 page.setDefaultTimeout(45000)
 page.on('pageerror',e=>{console.error(e.stack?.slice(0,370));errors.push(e.message)})
 page.on('console',m=>{if(m.type()==='error'||m.text().startsWith('mouse'))console.log(m.text().slice(0,300))})
 await page.goto((process.env.ADRIFT_URL||'http://127.0.0.1:5184/')+'?qa'+(process.argv.includes('gl')?'&webgl':''))
 await page.waitForFunction(()=>window.qa&&!document.querySelector('#start').disabled)
 await page.click('#start')
 if(!unlocked)await page.evaluate(()=>window.simulateCanvasLock())
 console.log(unlocked?'Unlocked':'Simulated pointer lock')
 await page.evaluate(()=>{
   const {s,deck}=window.qa
   Object.assign(s.player,deck.stations.fish)
   for(const event of ['mousedown','mouseup','pointerdown','pointerup','pointerlockchange']){
     window.addEventListener(event,e=>console.log('mouse event',event,e.target.id,e.button,e.buttons,document.pointerLockElement?.id),true)
   }
 })
 const record=async(name)=>{
   const status=await page.evaluate(()=>{
      const {control:c,scene}=window.qa
      return [c.task,c.f.state,c.held,c.f.charge,c.f.distance,document.pointerLockElement?.id,document.querySelector('#activity').textContent,scene.getFrameId()]
   })
   console.log(name,JSON.stringify(status))
   await page.screenshot({path:'qa-output/cast-'+name+'.jpg',quality:91,type:'jpeg'})
   return status
 }
 await page.keyboard.press('e')
 await page.waitForTimeout(1050)
 const ready=await record('ready')
 assert.equal(ready[5],unlocked?undefined:'view')
 await page.mouse.down()
 await page.waitForTimeout(1650)
 const draw=await record('draw')
 await page.mouse.up()
 await page.waitForTimeout(330)
 const cast=await record('flight')
 await page.waitForTimeout(1450)
 const wait=await record('water')
 assert.equal(draw[2],true);assert.ok(draw[3]>.08)
 assert.equal(cast[1],'casting');assert.equal(wait[1],'waiting')
 await page.waitForFunction(()=>window.qa.control.f.state==='bite',null,{timeout:18000})
 await page.mouse.down()
 await page.waitForTimeout(240)
 await page.mouse.up()
 assert.equal((await record('hook'))[1],'fight')
 await page.keyboard.press('q')
 await page.keyboard.press('e')
 await page.keyboard.down('Space')
 await page.waitForFunction(()=>window.qa.control.f.charge>.23)
 await page.keyboard.up('Space')
 await page.waitForFunction(()=>window.qa.control.f.state==='waiting')
 console.log('Space fallback passed')
 await page.keyboard.press('q')
 await page.keyboard.press('e')
 await page.mouse.click(640,360)
 await page.waitForFunction(()=>window.qa.control.f.state==='casting')
 console.log('Quick cast passed')
 assert.deepEqual(errors,[])
}finally{await browser.close()}
