// Exercise both menus in a disposable browser profile against the dev build.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'

const root=process.env.ADRIFT_URL??'http://127.0.0.1:5184/'
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const page=await newTestPage(browser,{viewport:{width:1280,height:720}})
  page.setDefaultTimeout(90000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const ready=label=>page.waitForFunction(label=>{
    const start=document.querySelector('#start')
    return window.qa&&start&&!start.disabled&&start.textContent.includes(label)
  },label)
  const state=()=>page.evaluate(()=>window.qa.s)
  const saved=()=>page.evaluate(async()=>(await import('/src/storage.ts')).readSave())
  const prefs=()=>page.evaluate(()=>window.qa.prefs)
  const savedPrefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('adrift.settings')))
  const changeSettings=async()=>{
    await page.click('#settings')
    for(const slider of await page.locator('#prefs input[type=range]').all())await slider.press('Home')
    await page.selectOption('#shadows','0')
    await page.click('#back')
  }
  const open=async()=>{
    await page.click('#resetGame')
    await page.locator('#resetDialog[open]').waitFor()
    assert.equal(await page.evaluate(()=>document.activeElement.id),'cancelReset')
  }
  await page.goto(root+'?qa&noLock'+(process.argv.includes('webgl')?'&webgl':''))
  await ready('Begin')
  assert.equal(await page.isVisible('#resetGame'),false)
  const initial=await state()
  const defaults=await prefs()
  await changeSettings()
  const custom=await prefs()
  assert.notDeepEqual(custom,defaults)
  assert.deepEqual(await savedPrefs(),custom)
  await page.click('#start')
  await page.evaluate(async()=>{
    const {s,persist}=window.qa
    Object.assign(s,{time:830,hour:23,health:52,tank:300,gear:true,heading:1,travelX:300})
    Object.assign(s.player,{x:.2,y:0,z:-.1,yaw:1,pitch:.4})
    Object.assign(s.bell,{aboard:true,depth:2100,express:true,flood:false})
    Object.assign(s.kitchen,{meals:2,step:1,stored:true})
    await persist()
  })
  await page.keyboard.press('Escape')
  await ready('Resume')
  const paused=await state()
  await mkdir('qa-output',{recursive:true})
  await page.screenshot({path:'qa-output/reset-menu.jpg'})
  for(const cancel of [()=>page.click('#cancelReset'),()=>page.keyboard.press('Escape')]){
    await open()
    await cancel()
    await page.locator('#resetDialog').waitFor({state:'hidden'})
    assert.deepEqual(await state(),paused)
    assert.equal((await saved()).id,paused.id)
    assert.deepEqual(await savedPrefs(),custom)
  }

  async function reset(oldId){
    await open()
    await page.screenshot({path:'qa-output/reset-dialog.jpg'})
    await page.click('#confirmReset')
    await ready('Begin')
    assert.equal(await saved(),undefined)
    const fresh=await state()
    assert.notEqual(fresh.id,oldId)
    assert.ok(fresh.hour>=8&&fresh.hour<=17,'Expected daylight')
    assert.deepEqual(fresh,{...initial,id:fresh.id,hour:fresh.hour,seed:fresh.seed})
    assert.equal(await page.evaluate(()=>window.qa.control.task),'free')
    assert.equal(await savedPrefs(),null)
    assert.deepEqual(await prefs(),defaults)
    return fresh.id
  }
  const next=await reset(paused.id)
  await changeSettings()
  await page.click('#start')
  await page.keyboard.press('Escape')
  await ready('Resume')
  await page.reload()
  await ready('Continue')
  assert.equal((await state()).id,next)
  assert.deepEqual(await prefs(),custom)
  // Simulate a stale tab still showing the previous voyage.
  await page.evaluate(id=>window.qa.s.id=id,paused.id)
  await open()
  await page.click('#confirmReset')
  await page.locator('#resetError').waitFor()
  assert.equal((await saved()).id,next)
  assert.deepEqual(await savedPrefs(),custom)
  await page.click('#cancelReset')
  await page.evaluate(id=>window.qa.s.id=id,next)
  await reset(next)
  assert.deepEqual(errors,[])
  console.log('Reset from pause and title, cancel, Escape, daylight, fresh player, preferences, stale tab and re-save passed')
}finally{await browser.close()}
