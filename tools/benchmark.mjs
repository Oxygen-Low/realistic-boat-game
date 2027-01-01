import {chromium} from 'playwright-core'
import {newTestPage} from './testPage.mjs'
import {createServer} from 'vite'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
const args=new Set(process.argv.slice(2))
const views=args.has('views'), yacht=args.has('yacht')||views, effects=args.has('effects')
const gpu=args.has('gpu')&&!views
const output=process.env.ADRIFT_OUTPUT||('qa-output'+(yacht?views?'/views':'/yacht':''))
await mkdir(output,{recursive:true})
const url=process.env.ADRIFT_URL
const server=url?null:await createServer({
  root:process.env.ADRIFT_ROOT||process.cwd(),publicDir:resolve('public'),
  server:{hmr:false,watch:null,host:'127.0.0.1',port:5194,strictPort:true,fs:{allow:[process.cwd()]}},
  cacheDir:resolve('node_modules/.profiling'),optimizeDeps:{include:['@babylonjs/core/Materials/Textures/renderTargetTexture.js','@babylonjs/core/Rendering/depthRenderer.js']}
})
await server?.listen()
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']})
const summary=[]
try{
  const page=await newTestPage(browser,{viewport:{width:1920,height:yacht?955:1080}})
  const errors=[]
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'||/GPUValidationError|Invalid BindGroup|uncaptured error/i.test(m.text())){if(errors.length<12){errors.push(m.text().slice(0,300));console.log(m.text().slice(0,300))}}})
  // Ask for timestamp queries only in diagnostic runs. GPU readback changes
  // frame pacing and should stay out of the ordinary FPS measurements.
  if(gpu)await page.addInitScript(()=>{
    if(!window.GPUAdapter)return
    const request=GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice=function(descriptor={}){
      const features=new Set(descriptor.requiredFeatures)
      if(this.features.has('timestamp-query'))features.add('timestamp-query')
      return request.call(this,{...descriptor,requiredFeatures:[...features]})
    }
  })
  if(views)await page.addInitScript(()=>{
    let seed=451
    window.resetViewSeed=()=>{seed=451}
    Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  })
  await page.goto((url||'http://127.0.0.1:5194/')+'?qa'+(args.has('webgl')?'&webgl':''))
  await page.waitForFunction(()=>!document.querySelector('#start').disabled,null,{timeout:90000})
  if(!await page.evaluate(()=>!!window.qa))throw Error(await page.locator('#description').textContent())
  const info=await page.evaluate(({gpu,views})=>{
    const {engine,camera,prefs}=window.qa
    const timed=!!(gpu&&engine.isWebGPU&&engine.getCaps().timerQuery)
    if(timed)engine.captureGPUFrameTime(true)
    if(views){
      window.drawGame=engine.activeRenderLoops[0]
      engine.stopRenderLoop()
      window.qa.scene.useConstantAnimationDeltaTime=true
      document.getElementById('hud').style.display='none'
    }
    return {vendor:engine.getInfo().vendor,backend:engine.isWebGPU?'WebGPU':'WebGL2',timed,shadows:prefs.shadows,
      geometrySamples:camera._postProcesses[0]?.samples,swapchainSamples:engine._mainPassSampleCount}
  },{gpu,views})
  console.log(info)
  await page.click('#start')
  const scenarios=yacht?['Deck','Looking aft','Helm','Storm','Galley','Below surface','Diving bell']:
    effects?['Galley','Below surface']:['Daylight','Storm','Galley','Below surface']
  for(const width of yacht||args.has('quick')?[1920]:effects?[3840]:[1920,2560,3840]){
    const height=yacht?955:Math.round(width*9/16)
    await page.setViewportSize({width,height})
    for(const name of scenarios){
      const row=await page.evaluate(async({name,views,timed})=>{
        const {s,deck,engine,control}=window.qa
        if(control.task!=='free')control.key('KeyQ')
        const driving=name==='Helm'
        Object.assign(s,{seed:0,hour:16.8,lights:true,time:name==='Storm'?560:1,
          travelX:0,travelZ:0,heading:0,engine:driving,speed:driving?9:0,throttle:driving?.9:0})
        s.swim=name==='Below surface';s.gear=s.swim;s.depth=s.swim?5:0
        const bell=name==='Diving bell'
        Object.assign(s.bell,{aboard:bell,depth:bell?2200:0,velocity:0,direction:0})
        const station={'Deck':'start','Looking aft':'fish',Helm:'helm',Storm:'helm',Galley:'pan'}[name]||'door'
        Object.assign(s.player,s.swim?{x:1,z:-16,y:-5,pitch:-.13,yaw:0}:bell?{x:0,y:0,z:0,yaw:0,pitch:.16}:
          {...deck.stations[station],pitch:name==='Galley'?.84:name==='Storm'?.19:.11})
        Object.assign(s.kitchen,{step:name==='Galley'?14:0,heat:.63,temperature:173,front:.9,back:.23,burn:0})
        if(name==='Galley')control.key('KeyE')
        if(views){
          // The same number of fixed steps gives matching wave, pose and
          // reflection phases even if the two builds have different speeds.
          const original=performance.now
          window.resetViewSeed()
          window.simClock??=performance.now()+1000
          await new Promise(resolve=>{
            let frames=0
            function draw(){
              window.simClock+=1000/30
              performance.now=()=>window.simClock
              try{window.drawGame()}finally{performance.now=original}
              if(++frames===90){engine.stopRenderLoop(draw);resolve()}
            }
            engine.runRenderLoop(draw)
          })
          return {name,time:s.time,task:control.task}
        }
        await new Promise(r=>setTimeout(r,1800))
        const t=[],cpu=[],draws=[],gpuMs=[]
        const counter=timed?engine.getGPUFrameTimeCounter():null
        let begin=0,firstDraw=0,seen=counter?.count
        const start=engine.onBeginFrameObservable.add(()=>{
          begin=performance.now()
          firstDraw=engine._drawCalls.current
        })
        await new Promise(resolve=>{
          const obs=engine.onEndFrameObservable.add(()=>{
            const now=performance.now();t.push(now)
            cpu.push(now-begin)
            draws.push(engine._drawCalls.current-firstDraw)
            if(counter&&seen!==counter.count){seen=counter.count;gpuMs.push(counter.current/1e6)}
            if(t.length>10&&now-t[0]>4500){engine.onEndFrameObservable.remove(obs);resolve()}
          })
        })
        engine.onBeginFrameObservable.remove(start)
        const samples=t.slice(1).map((x,i)=>x-t[i])
        const pct=(data,p=.5)=>data.length?+data.sort((a,b)=>a-b)[Math.floor(p*data.length)].toFixed(1):null
        return {width:engine.getRenderWidth(),height:engine.getRenderHeight(),name,frames:samples.length,
          fps:+(1000*samples.length/(t.at(-1)-t[0])).toFixed(1),p95:pct(samples,.95),p99:pct(samples,.99),
          over25:samples.filter(ms=>ms>25).length,cpuMs:pct(cpu),cpuP95:pct(cpu,.95),
          drawCalls:pct(draws),gpuMs:pct(gpuMs),gpuP95:pct(gpuMs,.95),gpuSamples:gpuMs.length}
      },{name,views,timed:info.timed})
      console.log(JSON.stringify(row));summary.push(row)
      const file=output+'/'+name.replaceAll(' ','-')
      if(views)await page.screenshot({path:file+'.png'})
      else if(width===1920||effects)await page.screenshot({path:file+'.jpg',quality:94,type:'jpeg'})
      await writeFile(output+'/'+(effects?'effects-':'')+(gpu?'gpu-':'')+'performance.json',JSON.stringify({info,summary,errors},null,2))
    }
  }
  console.log('Rendering errors',errors)
  if(errors.length)process.exitCode=1
}finally{await browser.close();await server?.close()}
