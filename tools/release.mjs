import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {spawn} from 'node:child_process'
const port='5196'
const origin='http://127.0.0.1:'+port+'/'
const server=spawn(process.execPath,['serve.mjs'],{env:{...process.env,ADRIFT_PORT:port},windowsHide:true})
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 await mkdir('qa-output',{recursive:true})
 const issues=[]
 for(const gl of [false,true]){
   const page=await newTestPage(browser,{viewport:{width:1600,height:900}})
   page.setDefaultTimeout(50000)
   page.on('pageerror',e=>issues.push(e.message.slice(0,250)))
   page.on('console',msg=>{
     if(msg.type()==='error'||/GPUValidationError|Invalid BindGroup|uncaptured error/i.test(msg.text())){
       if(issues.length<10)issues.push(msg.text().slice(0,250))
     }
   })
   page.on('response',r=>{if(r.status()>=400)issues.push([r.status(),r.url()])})
   await page.route('**/*',route=>{
     const url=route.request().url()
     if(url.startsWith(origin)||url.startsWith('blob:')||url.startsWith('data:'))return route.continue()
     issues.push('External request '+url.split('?')[0])
     return route.abort()
   })
   await page.goto(origin+(gl?'?webgl':''))
   await page.waitForFunction(()=>!document.querySelector('#start').disabled,null,{timeout:90000}).catch(async error=>{
     console.error(gl?'WebGL':'Default',await page.locator('#start').textContent(),issues)
     throw error
   })
   assert.match(await page.locator('#start').textContent(),/Begin/)
   if((await page.locator('#display').textContent()).includes('WebGPU')){
     const waves=page.workers().find(worker=>worker.url().includes('/waveWorker-'))
     assert.ok(waves,'The bundled wave worker should load on WebGPU')
     assert.equal(await waves.evaluate(()=>typeof self.onmessage),'function')
   }
   await page.waitForTimeout(2200)
   if(!gl)await page.screenshot({path:'qa-output/adrift.jpg',quality:96,type:'jpeg'})
   await page.click('#start')
   await page.waitForTimeout(1200)
   assert.equal(await page.locator('#hud').isVisible(),true)
   await page.keyboard.down('w')
   await page.waitForTimeout(1750)
   await page.keyboard.up('w')
   await page.waitForTimeout(3600)
   if(!gl)await page.screenshot({path:'qa-output/saloon.jpg',quality:96,type:'jpeg'})
   await page.keyboard.press('Escape')
   await page.waitForFunction(()=>document.querySelector('#start').textContent.includes('Resume'))
   assert.equal(await page.evaluate(()=>window.pointerLockRequests),0)
   await page.reload()
   await page.waitForFunction(()=>!document.querySelector('#start').disabled)
   assert.match(await page.locator('#start').textContent(),/Continue/)
   await page.click('#resetGame')
   await page.click('#confirmReset')
   await page.waitForFunction(()=>!document.querySelector('#start').disabled&&document.querySelector('#start').textContent.includes('Begin'),null,{timeout:90000})
   assert.equal(await page.isVisible('#resetGame'),false)
   console.log('Release menu, walk, pause, save and reset passed',gl?'WebGL':'Default')
   await page.close()
 }
 assert.deepEqual(issues,[])
}finally{
 server.kill()
 await browser.close()
}
