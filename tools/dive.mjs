import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import {mkdir} from 'node:fs/promises'
await mkdir('qa-output',{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true})
const errors=new Set()
try{
 const page=await newTestPage(browser,{viewport:{width:1440,height:810}})
 page.on('pageerror',e=>errors.add(e.message.slice(0,230)))
 page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.add(m.text().slice(0,360))})
 await page.goto((process.env.ADRIFT_URL||'http://127.0.0.1:5184/')+'?qa')
 await page.waitForFunction(()=>!document.querySelector('#start').disabled)
 await page.click('#start')
 for(const [name,x,z,pitch,yaw,depth,hour,torch] of [
   ['under',2,-15.8,-.47,-.32,5.6,14,false],
   ['shaft',5,-9.85,-.68,-.44,8,13.9,false],
   ['close',-2.6,-13.7,-.22,.45,2.7,15.8,false],
   ['glow',-2.6,-13.7,-.22,.45,3,21,true],
   ['glimpse',6,-6,-.98,-.62,12,16.6,false],
   ['deep',1,-2,-.17,0,62,14.4,true],
   ['abyss',1,-2,-.11,0,127,14.4,false]]){
    await page.evaluate(([x,z,pitch,yaw,depth,hour,torch])=>{
      const {s}=window.qa;Object.assign(s,{gear:true,swim:true,depth,hour,torch,seed:0,time:8})
      Object.assign(s.player,{x,z,pitch,yaw});document.querySelector('#hud').style.display='none'
    },[x,z,pitch,yaw,depth,hour,torch])
    await page.waitForTimeout(1400)
    await page.screenshot({path:'qa-output/scuba-'+name+'.jpg',quality:95,type:'jpeg'})
    console.log(name,await page.evaluate(()=>window.qa.engine.getFps().toFixed(1)))
 }
}finally{await browser.close();console.log([...errors].slice(0,8))}
