// Start a one-off local server, or use ADRIFT_URL to check a running dev build.
// Usage: node tools/oceanQA.mjs [gl]
import { chromium } from 'playwright-core'
import { newTestPage } from './testPage.mjs'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const gl = process.argv.includes('gl')
const isolated=process.argv.includes('stage')
const url = process.env.ADRIFT_URL
const server = url ? undefined : await createServer({
  server:{host:'127.0.0.1',port:5188,strictPort:false,hmr:false},
  optimizeDeps:{entries:['index.html','tools/oceanStage.html']},cacheDir:'node_modules/.ocean-vite'
})
await server?.listen()
const failures = []
let browser
try {
  await mkdir('qa-output',{recursive:true})
  browser = await chromium.launch({channel:'msedge',headless:true})
  const page = await newTestPage(browser,{viewport:{width:1536,height:864}})
  page.on('pageerror',e=>failures.push(e.message))
  page.on('console',msg=>{
    if(/Error compiling effect|Unable to compile effect|uncaptured error|shader compilation failed/i.test(msg.text()))
      failures.push(msg.text().slice(0,600))
  })
  await page.goto((url||server.resolvedUrls.local[0])+(isolated?'tools/oceanStage.html':'')+'?qa'+(gl?'&webgl':''))
  await page.waitForFunction(()=>window.qa&&!document.querySelector('#start')?.disabled)
  const shot=async name=>{
    await page.waitForTimeout(900)
    const path='qa-output/ocean-'+(isolated?'stage-':'')+name+(gl?'-gl':'')+'.png'
    await page.screenshot({path})
    console.log(path,await page.evaluate(()=>window.qa.engine.isWebGPU?'WebGPU':'WebGL'))
  }
  await shot('menu')
  assert.ok(await page.evaluate(()=>window.qa.scene.customRenderTargets.some(t=>t.name==='Hull reflection'&&t.renderList.length>0)))
  if(!isolated) await page.click('#start')
  const setScene=async (time,hour,depth)=>{
    await page.evaluate(({time,hour,depth})=>{
      if(window.draw){
        window.draw({time,hour,depth,rain:time===550?.95:0,wind:time===550?.85:.32,underwater:depth>0,
          camera:depth>0?[6,-depth,-16]:[19,4.43,-21.4],angles:depth>0?[-.55,-.35,0]:[.08,-.94,0]})
        return
      }
      const {s} = window.qa
      Object.assign(s,{time,hour,depth,seed:.15,swim:depth>0,gear:true})
      Object.assign(s.player,depth>0?{x:5,z:-21,yaw:-.26,pitch:-.38}:{x:-1.3,y:1.45,z:-10.2,yaw:Math.PI,pitch:.03})
    },{time,hour,depth})
  }
  if(!isolated){
    await setScene(10,14.5,0)
    await shot('stern')
    await page.evaluate(()=>Object.assign(window.qa.s.player,{x:1.62,y:.55,z:-11.52,yaw:Math.PI,pitch:1.14}))
    await shot('ladder')
    await page.evaluate(()=>Object.assign(window.qa.s.player,{x:2.65,y:1.45,z:-3.53,yaw:1.57,pitch:.57}))
    await shot('rail')
    await page.evaluate(()=>{
      Object.assign(window.qa.s.player,{x:-1.3,y:1.45,z:-10.2,yaw:Math.PI,pitch:.43})
      Object.assign(window.qa.s,{speed:9,throttle:1,engine:true})
    })
    await page.waitForTimeout(1700)
    await shot('wake')
    await page.evaluate(()=>Object.assign(window.qa.s,{engine:false,throttle:0,speed:0}))
  }
  await setScene(10,22,0)
  await shot('starlight')
  await setScene(550,14,0)
  await shot('weather')
  await setScene(20,11,6)
  await shot('refraction')
  await page.evaluate(()=>{
    if(window.draw)window.draw({time:22,hour:11,depth:5,underwater:true,camera:[6,-5,-16],angles:[-1.17,2.87,0]})
    else Object.assign(window.qa.s.player,{pitch:-1.17,yaw:2.87})
  })
  await shot('snell')
  assert.deepEqual(failures,[])
} finally {
  await browser?.close()
  await server?.close()
}

