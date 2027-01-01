import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import {mkdir} from 'node:fs/promises'
const dir='qa-output'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
try{
  const page=await newTestPage(browser,{viewport:{width:1366,height:768}})
  page.on('console',m=>{if(!m.text().includes('Violation'))console.log(m.type(),m.text().slice(0,550))})
  page.on('pageerror',e=>console.error('ERROR',e.stack?.slice(0,700)))
  page.on('requestfailed',r=>console.log('request error',r.url(),r.failure()))
  page.setDefaultTimeout(35000)
  await page.goto((process.env.ADRIFT_URL||'http://127.0.0.1:5184/')+'?qa'+(process.argv.includes('gl')?'&webgl':''),{waitUntil:'domcontentloaded'})
  const wait=ms=>page.waitForTimeout(ms)
  async function snap(name){
    await wait(650)
    await page.screenshot({path:dir+'/'+name+'.jpg',type:'jpeg',quality:93})
    console.log(name,await page.evaluate(()=>[window.qa?.engine.getFps(),document.querySelector('#keys').textContent]))
  }
  await page.waitForFunction(()=>!document.getElementById('start').disabled)
  await snap('title')
  await page.click('#start')
  await wait(900)
  await snap('deck')
  if(process.argv.includes('quick'))process.exitCode=0
  else{
    await page.evaluate(()=>{window.qa.s.player.pitch=1.38})
    await snap('boots')
    const shot=async(name,key,step,pitch,act=true)=>{
      await page.evaluate(([key,step,pitch,act])=>{
        const {s,control:c,deck}=window.qa
        c.key('KeyQ')
        Object.assign(s.player,deck.stations[key],{pitch})
        s.kitchen.step=step
        if(act)c.key('KeyE')
      },[key,step,pitch,act])
      await snap(name)
    }
    await shot('lounge','light',0,0,false)
    await shot('helm','helm',0,0)
    await shot('line','fish',0,.3)
    await shot('carry','start',1,.71,false)
    await shot('fillet','prep',4,.86)
    await shot('pan','pan',12,.88)
    await shot('dinner','eat',17,.7)
    await shot('sunset','start',0,0,false)
    await page.evaluate(()=>{const {s}=window.qa; s.swim=true;s.gear=true;s.depth=3;Object.assign(s.player,{x:1,z:-16,pitch:-.1})})
    await snap('dive')
  }
} finally{await browser.close()}
