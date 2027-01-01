// Run against the dev server with an isolated save. Append webgl for the fallback renderer.
import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const root=process.env.ADRIFT_URL??'http://127.0.0.1:5184/'
const webgl=process.argv.includes('webgl')
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  await mkdir('qa-output',{recursive:true})
  const page=await newTestPage(browser,{viewport:{width:1280,height:800}})
  page.setDefaultTimeout(65000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{
    if(m.type()==='error'||/GPUValidationError|uncaptured error|invalid bindgroup/i.test(m.text()))errors.push(m.text().slice(0,300))
  })
  const start=async()=>{
    await page.waitForFunction(()=>window.qa&&!document.querySelector('#start').disabled)
    // Advance gameplay by hand while letting the renderer and hand IK settle
    // at each pose. Slow screenshots cannot finish a hold or consume a drink.
    await page.evaluate(()=>{
      const {control}=window.qa
      window.qa.step=control.update.bind(control)
      control.update=()=>{}
    })
    await page.locator('#start').press('Enter')
  }
  const tick=seconds=>page.evaluate(seconds=>{
    for(let i=0;i<Math.round(seconds*60);i++)window.qa.step(1/60)
    window.qa.control.display()
  },seconds)
  const go=name=>page.evaluate(name=>{
    const {s,deck}=window.qa
    Object.assign(s.player,deck.stations[name])
  },name)
  const key=k=>page.keyboard.press(k)
  const check=async(water,task,progress=0)=>{
    const [state,p]=await page.evaluate(()=>{
      const {s,control:c}=window.qa
      return [[s.water,c.task,s.swim],c.progress]
    })
    assert.deepEqual(state,[water,task,false])
    assert.ok(Math.abs(p-progress)<.01,`Expected ${progress} progress, got ${p}`)
  }
  const shot=async name=>{
    await page.evaluate(async()=>{
      for(let n=0;n<12;n++)await new Promise(resolve=>requestAnimationFrame(resolve))
    })
    await page.screenshot({path:'qa-output/water-'+(webgl?'gl-':'')+name+'.jpg',type:'jpeg',quality:94})
  }
  await page.goto(root+'?qa&noLock'+(webgl?'&webgl':''))
  await start()
  console.log(await page.locator('#display').textContent())
  await go('sink');await key('e');await check('empty','free')
  await go('dive')
  await page.evaluate(()=>{window.qa.s.speed=3})
  await key('f');await check('empty','free')
  await page.evaluate(()=>{window.qa.s.speed=0;window.qa.s.kitchen.step=1})
  await key('f');await check('empty','free')
  await go('sink');await key('e');await check('empty','meal')
  await key('q')
  await page.evaluate(()=>{window.qa.s.kitchen.step=0;window.qa.s.seed=0})
  await go('dive');await tick(7)

  await key('f');await tick(1)
  await page.keyboard.down('Space');await tick(.78)
  await check('empty','water',.39);await shot('collect')
  await key('Escape');await page.keyboard.up('Space')
  assert.equal(await page.evaluate(()=>window.qa.control.held),false)
  await page.locator('#start').press('Enter');await tick(3)
  await check('empty','water',.39)
  await page.mouse.down();await tick(3);await page.mouse.up()
  await check('seawater','free')
  await page.evaluate(()=>Object.assign(window.qa.s.player,{yaw:0,pitch:.67}))
  await tick(.5);await shot('carry')
  await key('f');await check('seawater','free')

  await go('sink');await key('e');await tick(1)
  await page.mouse.down();await tick(.6)
  await check('seawater','water',.15);await shot('pour')
  assert.ok(await page.evaluate(()=>window.qa.scene.getMeshByName('Seawater stream').isEnabled()))
  await page.mouse.up();await tick(5);await check('seawater','water',.15)
  await page.keyboard.down('Space');await tick(1.88)
  await check('seawater','water',.62);await shot('pump')
  await page.keyboard.up('Space')
  await page.evaluate(()=>window.qa.persist())
  await page.reload();await start()
  await check('seawater','free')

  // Holding across filtering, even with overlapping inputs, cannot drink.
  await key('e');await tick(1)
  await page.mouse.down();await page.keyboard.down('Space');await page.mouse.up()
  await tick(7);await check('fresh','water')
  await page.keyboard.down('Space');await tick(3);await check('fresh','water')
  await page.keyboard.up('Space');await tick(.2);await shot('fresh')
  await page.mouse.down();await tick(.5)
  await check('fresh','water',.25);await shot('lift')
  await key('q');await page.mouse.up();await check('fresh','free')
  await page.evaluate(()=>window.qa.persist())
  await page.reload();await start();await check('fresh','free')
  await page.evaluate(()=>{window.qa.s.kitchen.step=1})
  await key('e');await check('fresh','meal');await key('q')
  await page.evaluate(()=>{window.qa.s.kitchen.stored=true})
  await key('e');await tick(1)
  await page.keyboard.down('Space');await tick(1.1)
  await check('fresh','water',.55);await shot('drink')
  await tick(3);await page.keyboard.up('Space')
  await check('empty','free')
  assert.deepEqual(await page.evaluate(()=>[window.qa.s.kitchen.step,window.qa.s.kitchen.stored]),[1,true])
  await go('dive');await key('f');await check('empty','water')
  await key('q');await check('empty','free')
  assert.deepEqual(errors,[])
  console.log('Collection, pause, carry, partial filtering, reload, input release, cancellation and drinking passed')
}finally{await browser.close()}
