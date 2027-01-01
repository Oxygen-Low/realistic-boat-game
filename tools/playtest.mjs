// Run against a dev build in an isolated, nonpersistent Edge browser context.
// Accelerate simulation in the page so no real save files are created or removed.
import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import assert from 'node:assert/strict'
const root=process.env.ADRIFT_URL??'http://127.0.0.1:5184/'
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await newTestPage(browser,{viewport:{width:1280,height:720}})
 const issues=[]
 page.on('pageerror',e=>issues.push(e.message))
 page.on('console',m=>{if(m.type()==='error')issues.push(m.text().slice(0,180))})
 page.setDefaultTimeout(45000)
 const ready=async()=>{
    await page.waitForFunction(()=>window.qa&&!document.querySelector('#start').disabled)
    const text=await page.locator('#start').textContent()
    console.log(text)
    return text
 }
 await page.goto(root+'?qa')
 assert.match(await ready(),/Begin/)
 await page.click('#start')
 await page.waitForFunction(()=>window.qa.audio.clips.size===13)
 await page.keyboard.down('w');await page.waitForTimeout(450);await page.keyboard.up('w')
 assert.ok(await page.evaluate(()=>window.qa.s.player.z>-8.7))
 console.log('Keyboard and all 13 audio buffers ready')
 const sequence=await page.evaluate(async()=>{
   const {control:c,s,deck,persist}=window.qa
   const check=(ok,msg)=>{if(!ok)throw Error(msg+' '+c.near+' '+c.task+' '+s.kitchen.step)}
   const tick=(time,drag=false)=>{
     for(let n=0;n<time*60;n++){if(drag)c.look(n%2?13:-13,0,.002);c.update(1/60)}
   }
   const go=(key)=>{
     Object.assign(s.player,deck.stations[key])
     check(c.near===key,'Station unavailable '+key)
     c.key('KeyE')
   }
   go('helm');c.key('KeyR');c.keys.add('KeyW');c.keys.add('KeyD');tick(5)
   check(s.heading>.1&&s.speed>2,'Engine and steering')
   c.release();c.key('KeyR');c.key('KeyQ');tick(27)
   go('fish');c.pointer(true);tick(.53);c.pointer(false)
   for(let n=0;n<15*60&&c.f.state!=='bite';n++)c.update(1/60)
   check(c.f.state==='bite','No bite');c.pointer(true)
   for(let n=0;n<60*60&&c.task==='fish';n++){
     c.pointer(!c.f.pulling&&c.f.tension<.55);c.update(1/60)
   }
   check(s.kitchen.step===1&&c.task==='free','No landed catch')
   go('fridge');tick(1);check(s.kitchen.stored,'Refrigeration failed')
   go('fridge');tick(1);check(!s.kitchen.stored,'Retrieval failed')
   const stations=['','sink','prep','prep','prep','prep','prep','fridge','prep','pan','pan','pan','pan','pan','pan','prep','pan','eat']
   for(let step=1;step<=17;step++){
     check(s.kitchen.step===step,'Wrong stage, expected '+step)
     if(c.task==='free')go(stations[step])
     check(c.task==='meal','Cannot interact')
     tick(.5);c.pointer(true)
     for(let n=0;n<26*60&&s.kitchen.step===step;n++)tick(1/60,true)
     c.pointer(false)
   }
   check(s.kitchen.meals===1,'Recipe incomplete')
   Object.assign(s.player,deck.stations.dive);c.key('KeyG');tick(1.6)
   check(s.gear,'No tank equipped')
   c.key('KeyE');tick(1.4)
   check(s.swim,'Jump failed')
   c.keys.add('KeyC');tick(3);c.release()
   check(s.depth>5&&s.tank<1200,'Scuba failed')
   await persist()
   return [s.kitchen.meals,s.depth,s.tank,s.id]
 })
 console.log('Drove, caught, refrigerated, cooked, ate and dived',sequence.slice(0,3))
 await page.keyboard.press('Escape');await page.waitForTimeout(350)
 const time=await page.evaluate(()=>window.qa.s.time)
 await page.waitForTimeout(350)
 assert.equal(await page.evaluate(()=>window.qa.s.time),time)
 await page.reload()
 assert.match(await ready(),/Continue/)
 assert.ok(await page.evaluate(id=>{const s=window.qa.s;return s.id===id&&s.kitchen.meals===1&&s.swim&&s.depth>5},sequence[3]))
 await page.click('#start')
 await page.evaluate(()=>{
   const {s,control:c}=window.qa
   c.keys.add('Space');for(let i=0;i<300;i++)c.update(1/60);c.release()
   if(s.depth>.1)throw Error('Could not surface')
   // Swim up to the actual ladder (boat may have changed heading).
   const x=1.75,z=-12.62,h=s.heading
   s.player.x=x*Math.cos(h)+z*Math.sin(h);s.player.z=z*Math.cos(h)-x*Math.sin(h)
   c.key('KeyE');for(let i=0;i<160;i++)c.update(1/60)
   if(s.swim)throw Error('Could not climb')
   c.key('Space');for(let i=0;i<90;i++)c.update(1/60)
   if(!s.swim)throw Error('Could not jump from ladder')
   s.depth=6;s.tank=0;s.air=0;s.health=.2
 })
 await page.waitForFunction(()=>document.querySelector('#start').textContent.includes('New voyage')&&!document.querySelector('#start').disabled)
 await page.reload()
 assert.match(await ready(),/Begin/)
 assert.notEqual(await page.evaluate(()=>window.qa.s.id),sequence[3])
 console.log('Pause, reload, scuba, reboarding and permanent voyage loss passed')
 assert.deepEqual(issues,[])
}finally{await browser.close()}
