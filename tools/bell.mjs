// Test the complete round trip with ordinary keyboard events. Advance the
// simulation clock between stops to cover six kilometres in each direction.
import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const webgl=process.argv.includes('webgl')
const root=process.env.ADRIFT_URL??'http://127.0.0.1:5184/'
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  await mkdir('qa-output',{recursive:true})
  const page=await newTestPage(browser,{viewport:{width:1440,height:810}})
  const issues=[]
  const error=e=>{if(issues.length<8){issues.push(e);console.error(e)}}
  page.on('pageerror',e=>error(e.message.slice(0,380)))
  page.on('console',m=>{
    if(m.type()==='error'||/GPUValidationError|uncaptured error|invalid bindgroup/i.test(m.text()))error(m.text().slice(0,400))
  })
  page.setDefaultTimeout(65000)
  const ready=async()=>{
    await page.waitForFunction(()=>!document.getElementById('start').disabled)
    assert.equal(await page.evaluate(()=>!!window.qa),true,await page.locator('#description').textContent())
    await page.locator('#start').press('Enter')
    await page.waitForFunction(()=>!document.getElementById('hud').hidden)
  }
  const state=()=>page.evaluate(()=>({...window.qa.s.bell,task:window.qa.control.task,health:window.qa.s.health,air:window.qa.s.air}))
  const checkMouse=async()=>{
    assert.deepEqual(await page.evaluate(()=>[window.pointerLockRequests,!!document.pointerLockElement]),[0,false])
  }
  const tick=seconds=>page.evaluate(seconds=>{
    for(let i=0;i<seconds*60;i++)window.qa.control.update(1/60)
  },seconds)
  const key=k=>page.keyboard.press(k)
  const shot=async(name,pose)=>{
    if(pose)await page.evaluate(pose=>Object.assign(window.qa.s.player,pose),pose)
    await page.evaluate(async()=>{
      for(let n=0;n<8;n++)await new Promise(resolve=>requestAnimationFrame(resolve))
    })
    await page.screenshot({path:'qa-output/bell-'+(webgl?'gl-':'')+name+'.jpg',quality:94,type:'jpeg'})
    console.log(name,(await state()).depth.toFixed(2))
  }
  await page.goto(root+'?qa&noLock'+(webgl?'&webgl':''))
  await ready()
  console.log('WebGPU',await page.evaluate(()=>window.qa.engine.isWebGPU))
  await page.mouse.move(410,390)
  await page.mouse.down()
  await page.mouse.move(600,390,{steps:4})
  await page.mouse.up()
  assert.ok(await page.evaluate(()=>window.qa.s.player.yaw>.18),'Free cursor drag')
  await checkMouse()
  await tick(7)
  await page.evaluate(()=>{
    const {s,deck}=window.qa
    s.heading=.6
    Object.assign(s.player,deck.stations.bell,{x:.95,pitch:.17})
  })
  if(!webgl)await shot('approach')
  await page.evaluate(()=>Object.assign(window.qa.s.player,window.qa.deck.stations.bell))
  await key('e')
  assert.equal((await state()).task,'boardBell')
  await tick(.76)
  if(!webgl)await shot('wheel')
  await page.evaluate(()=>{
    const c=window.qa.control
    while(c.crossing&&c.since<2.03)c.update(1/60)
  })
  if(!webgl)await shot('door')
  await tick(3.3)
  assert.ok((await state()).aboard)
  await tick(4)
  await shot('cabin',{pitch:.27})
  await key('c')
  await tick(4.1)
  await key('x')
  await tick(5)
  const shallow=await state()
  assert.ok(shallow.depth>12&&shallow.depth<60&&shallow.velocity===0)
  await shot('blue',{pitch:.12})
  await key('e')
  assert.equal((await state()).task,'free')
  await key('r')
  await key('c')
  await tick(40)
  await shot('abyss')
  assert.ok((await state()).velocity>50)
  await key('l')
  if(!webgl)await shot('night')
  await key('f')
  assert.equal((await state()).flood,false)
  await key('f')
  await key('l')
  await tick(80)
  const bottom=await state()
  assert.equal(bottom.depth,6000)
  assert.equal(bottom.velocity,0)
  assert.equal(bottom.air,60)
  assert.equal(bottom.health,100)
  await shot('floor',{pitch:.19})
  if(!webgl){
    await shot('controls',{pitch:.64,yaw:.24})
    await shot('hatch',{pitch:.21,yaw:Math.PI-.23})
    await shot('viewport',{pitch:.19,yaw:0,z:.54,x:0})
  }
  await key('Space')
  await tick(23)
  await key('Escape')
  const pause=await state()
  assert.ok(pause.depth<5000&&pause.velocity<0)
  await checkMouse()
  await page.reload()
  await ready()
  const resumed=await state()
  assert.equal(resumed.aboard,true)
  assert.equal(resumed.depth,pause.depth)
  assert.equal(resumed.velocity,0)
  assert.equal(resumed.direction,0)
  await key('Space')
  await tick(104)
  assert.equal((await state()).depth,0)
  await key('e')
  await tick(5.3)
  assert.equal((await state()).aboard,false)
  assert.ok(await page.evaluate(()=>window.qa.control.near==='bell'))
  await checkMouse()
  console.log('Boarding, trip, lights, brake, reload at depth, dock, exit and no mouse capture passed')
  if(!webgl){
    // Emulate a pre-bell save within this disposable context.
    await key('Escape')
    await page.evaluate(async()=>{
      const {s,persist}=window.qa
      delete s.bell
      await persist()
    })
    await page.reload()
    await ready()
    assert.ok(await page.evaluate(()=>window.qa.control.near==='bell'&&!window.qa.s.bell.aboard))
    await checkMouse()
    console.log('Pre-bell save passed')
  }
  assert.deepEqual(issues,[])
}finally{await browser.close()}
