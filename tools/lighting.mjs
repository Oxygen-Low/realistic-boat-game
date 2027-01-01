import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import {mkdir} from 'node:fs/promises'
await mkdir('qa-output',{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader']})
try{
 const size=Number(process.argv[2])||1280
 const page=await newTestPage(browser,{viewport:{width:size,height:Math.round(size*.5625)}})
 const errors=new Set()
 page.on('console',m=>{if(m.type()==='error'||m.type()==='warning'){let msg=m.text().slice(0,400);if(!errors.has(msg)&&errors.size<18)console.log(msg);errors.add(msg)}})
 page.on('pageerror',e=>console.error(e.stack?.slice(0,400)))
 page.setDefaultTimeout(25000)
 await page.goto('http://127.0.0.1:5184/?qa&'+(process.argv[3]??''),{waitUntil:'domcontentloaded'})
 const shot=async(name)=>{
   await page.waitForTimeout(780)
   await page.screenshot({path:'qa-output/lit-'+name+'.jpg',quality:94,type:'jpeg'})
   console.log(name,await page.evaluate(()=>[window.qa?.engine.getFps().toFixed(1),window.qa?.scene.getActiveMeshes().length]))
 }
 await page.waitForFunction(()=>!document.querySelector('#start').disabled)
 await shot('menu')
 console.log(await page.evaluate(()=>({message:document.querySelector('#description').textContent,fx:window.qa?.camera._postProcesses.map(p=>p?.name),backend:window.qa?.engine.isWebGPU,lights:window.qa?.scene.lights.map(l=>[l.name,l.intensity]),shadows:window.qa?.ocean.sun.getShadowGenerator()?.getShadowMap().renderList.length})))
 if(!await page.evaluate(()=>!!window.qa))throw Error('Failed to start')
 await page.click('#start')
 await page.evaluate(()=>{document.querySelector('#hud').style.display='none'})
 await shot('deck')
 const pose=async(name,x,y,z,yaw,pitch,hour,lights,rain=0)=>{
  await page.evaluate(([x,y,z,yaw,pitch,hour,lights,rain])=>{
    const {s}=window.qa;Object.assign(s.player,{x,y,z,yaw,pitch});Object.assign(s,{hour,lights,time:rain?803:8,seed:0})
  },[x,y,z,yaw,pitch,hour,lights,rain])
  await shot(name)
 }
 await pose('gallery',.42,1.45,-5.79,-.22,.08,16.95,true)
 await pose('slant',1.11,1.45,-4.83,-.53,.16,16.48,false)
 await pose('beams',.96,1.45,-2.33,-.24,.12,15.74,false)
 await pose('bench',-.38,1.45,-1.25,-1.16,.44,16.85,true)
 await pose('night',.22,1.45,-5.62,-.084,.18,22.7,true)
 await pose('rain',.8,1.45,3.22,-.2,.12,13.8,true,1)
 await pose('stairs',.34,1.45,-7.8,.2,.06,17.45,true)
 await pose('below',.15,-.82,4.1,3,.1,15.85,true)
 console.log('errors',errors.size)
}finally{await browser.close()}
