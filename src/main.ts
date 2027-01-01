import { Engine, WebGPUEngine, Scene, FreeCamera, Vector3 as V, TransformNode, ShadowGenerator, SpotLight, Color3, RenderingGroup, PBRMaterial, type SubMesh } from '@babylonjs/core'
import { buildOcean } from './ocean'
import { buildYacht } from './yacht'
import { buildBody } from './body'
import { buildActivities } from './activities'
import { buildLight } from './light'
import { buildGlazing } from './glass'
import { cullPass } from './passVisibility'
import { buildBellModel } from './bellModel'
import { buildBellAbyss } from './bellAbyss'
import { buildDavit } from './davit'
import { bellDock } from './yachtWalk'
import { Controller } from './controller'
import { Soundscape } from './audio'
import { createVoyage, newBell, weatherAt, mix, clamp, smooth } from './voyage'
import { readSave, resetVoyage, save } from './storage'

const $=(s:string)=>document.getElementById(s)!
const canvas=$('view') as HTMLCanvasElement
const menu=$('screen'),start=$('start') as HTMLButtonElement
const resetGame=$('resetGame'),resetDialog=$('resetDialog') as HTMLDialogElement
const cancelReset=$('cancelReset') as HTMLButtonElement,confirmReset=$('confirmReset') as HTMLButtonElement
const title=(s:string)=>start.querySelector('span')!.textContent=s
const params=new URLSearchParams(location.search)
// Tests only exercise in-page controls. Never ask the OS to capture the
// pointer from an automated session, even when testing the production build.
const allowPointerLock=!navigator.webdriver&&!params.has('qa')&&!params.has('noLock')
const settingsKey='adrift.settings'
const prefs={music:37,effects:83,fov:71,sensitivity:48,sway:57,shadows:2048}
try{Object.assign(prefs,JSON.parse(localStorage.getItem(settingsKey)||'{}'))}catch{}
const audio=new Soundscape()
const showPanel=(panel:string,heading='')=>{
  menu.classList.toggle('sub',!!panel)
  $('home').hidden=!!panel;$('panel').hidden=!panel
  for(const id of ['prefs','guide','about'])$(id).hidden=id!==panel
  document.querySelector('#panel h2')!.textContent=heading
}
$('settings').onclick=()=>showPanel('prefs','Settings')
$('help').onclick=()=>showPanel('guide','Controls')
$('credits').onclick=()=>showPanel('about','Credits')
$('back').onclick=()=>showPanel('')
const full=$('full') as HTMLInputElement
full.onchange=()=>{if(full.checked)void document.documentElement.requestFullscreen();else if(document.fullscreenElement)void document.exitFullscreen()}
document.onfullscreenchange=()=>full.checked=!!document.fullscreenElement

async function graphics():Promise<Engine|WebGPUEngine>{
  if(!params.has('webgl')&&await WebGPUEngine.IsSupportedAsync){
    const compiler=(id:string)=>({jsPath:'/shaders/'+id+'.js',wasmPath:'/shaders/'+id+'.wasm'})
    // The opaque geometry renders into the 4x MSAA light pass. On WebGPU
    // the swap chain receives only a single full-screen film composite.
    const gpu=new WebGPUEngine(canvas,{antialias:params.has('basic'),glslangOptions:compiler('glslang'),twgslOptions:compiler('twgsl')})
    await gpu.initAsync()
    return gpu
  }
  return new Engine(canvas,true,{stencil:true,disableWebGL2Support:false,preserveDrawingBuffer:false},false)
}
async function run(){
  const engine=await graphics()
  const scene=new Scene(engine)
  // All interactions use the walkable station map and direct input.
  scene.skipPointerMovePicking=scene.skipPointerUpPicking=scene.skipPointerDownPicking=true
  const camera=new FreeCamera('Eyes',new V(18,5,-21),scene)
  camera.inputs.clear()
  camera.minZ=.033;camera.maxZ=15000
  scene.activeCamera=camera
  const size=()=>{
    const width=canvas.clientWidth,height=canvas.clientHeight
    const factor=Math.min(devicePixelRatio,3840/width,2160/height)
    const w=Math.round(width*factor),h=Math.round(height*factor)
    engine.setSize(w,h)
    $('display').textContent=(engine.isWebGPU?'WebGPU':'WebGL 2')+'   /   '+w+' × '+h+'   /   Native'
  }
  size()
  addEventListener('resize',size)
  const boat=new TransformNode('Adrift',scene)
  const ocean=buildOcean(scene,camera,boat)
  // Fill the depth buffer with the opaque yacht first. Early depth tests
  // can then reject hidden water and sky before their fragment shaders run.
  const sea=scene.getMeshByName('South Pacific • long swell')
  const sky=scene.getMeshByName('Southern sky')
  const priority=(part:SubMesh)=>part.getMesh()===sky?2:part.getMesh()===sea?1:0
  scene.setRenderingOrder(0,(a,b)=>priority(a)-priority(b)||RenderingGroup.PainterSortCompare(a,b))
  title('Fitting the yacht')
  const deck=buildYacht(scene,boat)
  const shadowCasters=boat.getChildMeshes().filter(m=>!m.material?.needAlphaBlending()&&m.getTotalVertices()>20)
  let shadow:ShadowGenerator|undefined
  function applyPrefs(redo=false){
    audio.effects=prefs.effects/100;audio.music=prefs.music/100
    if(!redo)return
    shadow?.dispose();shadow=undefined
    if(!prefs.shadows)return
    shadow=new ShadowGenerator(prefs.shadows,ocean.sun)
    shadow.useContactHardeningShadow=true;shadow.filteringQuality=ShadowGenerator.QUALITY_MEDIUM
    shadow.contactHardeningLightSizeUVRatio=.033
    shadow.bias=.00016;shadow.normalBias=.005;shadow.setDarkness(.025)
    for(const m of shadowCasters){shadow.addShadowCaster(m,false);m.receiveShadows=true}
    cullPass(scene,shadow.getShadowMap()!)
  }
  for(const k of Object.keys(prefs) as (keyof typeof prefs)[]){
    const input=$(k) as HTMLInputElement
    input.value=String(prefs[k])
    input.oninput=()=>{prefs[k]=Number(input.value);localStorage.setItem(settingsKey,JSON.stringify(prefs));applyPrefs(k==='shadows')}
  }
  let volatile=false
  const existing=await readSave().catch(()=>{volatile=true;return undefined})
  const s=existing??createVoyage(deck.stations.start)
  s.water??='empty'
  // Existing voyages predate the bell. Resume any saved dive on the brake.
  s.bell={...newBell(),...s.bell,direction:0,velocity:0}
  const player=new TransformNode('Foot position',scene)
  const [body,activities]=await Promise.all([buildBody(scene,player),buildActivities(scene,boat,player)])
  const glazing=buildGlazing(scene,camera,boat,player,ocean.sun)
  const bell=new TransformNode('Diving bell',scene)
  const davit=buildDavit(scene,boat,bell)
  const chamber=buildBellModel(scene,bell)
  shadowCasters.push(...scene.meshes.filter(m=>!shadowCasters.includes(m)&&
    (m.isDescendantOf(player)||m.isDescendantOf(boat))&&!m.material?.needAlphaBlending()&&m.getTotalVertices()>12))
  applyPrefs(true)
  const light=params.has('basic')?null:buildLight(scene,camera,boat,ocean.sun,()=>shadow)
  const abyss=buildBellAbyss(scene,bell)
  const torch=new SpotLight('Dive lamp',new V(.08,-.09,.04),new V(.035,-.052,1).normalize(),.72,6,scene)
  torch.renderPriority=5
  torch.parent=camera;torch.range=24;torch.intensity=164;torch.diffuse=new Color3(.81,.95,1);torch.setEnabled(false)
  let playing=false,started=false,dead=false,ready=false
  let lastSave=0,menuTime=0,lastFrame=0,first=true
  // Warm the normal and mirrored PBR variants while the title scene is
  // loading. Only one representative per material is needed here.
  const materials=new Set<PBRMaterial>()
  const warmup:(()=>void)[]=[]
  for(const mesh of scene.meshes){
    const mat=mesh.material
    if(!(mat instanceof PBRMaterial)||materials.has(mat))continue
    materials.add(mat)
    warmup.push(()=>{
      if(!mesh.isEnabled()||mesh.isDescendantOf(player))mat.forceCompilation(mesh)
      if(!mat.needAlphaBlending())mat.forceCompilation(mesh,undefined,{clipPlane:true})
    })
  }
  let creating=!existing
  function persist(){
    if(volatile||!started||control.crossing||control.task==='jump'||control.task==='climb')return
    const initial=creating;creating=false
    const p=save(s,initial)
    p.catch(()=>{volatile=true;control.notice('Saving unavailable. Check browser storage and other open tabs.',8)})
    return p
  }
  const control=new Controller(s,deck,boat,audio,ocean.height,persist)
  // Pointer lock can retarget presses to the document. Listen before canvas
  // handlers and combine pointer/mouse compatibility events into one hold.
  const triggers=new Set<'mouse'|'space'>()
  function trigger(source:'mouse'|'space',down:boolean,time:number){
    if(!playing || triggers.has(source)===down)return
    if(down)triggers.add(source)
    else triggers.delete(source)
    if(triggers.size===Number(down))control.pointer(down,time)
  }
  const reveal=()=>{
    if(ready)return
    ready=true
    title(existing?'Continue voyage':'Begin voyage')
    start.disabled=false
    resetGame.hidden=!existing
    if(volatile)$('description').textContent='Browser storage unavailable. This session cannot be saved.'
  }
  resetGame.onclick=()=>{
    $('resetError').textContent=''
    resetDialog.showModal()
  }
  cancelReset.onclick=()=>resetDialog.close()
  resetDialog.oncancel=e=>{if(confirmReset.disabled)e.preventDefault()}
  confirmReset.onclick=async()=>{
    if(confirmReset.disabled||playing||dead)return
    confirmReset.disabled=cancelReset.disabled=true
    confirmReset.textContent='Resetting…'
    $('resetError').textContent=''
    try{
      await resetVoyage(s.id)
      try{localStorage.removeItem(settingsKey)}catch{/* Blocked storage already loads the defaults. */}
      // Resume through the normal fresh-voyage path, with no old controller,
      // dive, fishing or camera state carried across from the paused session.
      location.reload()
    }catch{
      $('resetError').textContent='Could not reset this voyage. Check browser storage and reload to see the latest save.'
      confirmReset.textContent='Reset game'
      confirmReset.disabled=cancelReset.disabled=false
      cancelReset.focus()
    }
  }
  const lock=()=>{
    if(!allowPointerLock)return
    canvas.focus()
    if(document.pointerLockElement!==canvas)try{void canvas.requestPointerLock()?.catch(()=>control.notice('Click the water to capture the mouse'))}catch{}
  }
  start.onclick=()=>{
    if(dead){location.reload();return}
    if(!ready)return
    playing=true;menu.hidden=true;$('hud').hidden=false
    if(!started){
      started=true;persist()
      control.notice(existing?'Voyage resumed':'WASD or arrow keys to walk   ·   Tab  to find stations   ·   Esc  for controls',6)
    }
    audio.resume();lock()
  }
  function pause(){
    if(!playing)return
    playing=false;triggers.clear();control.release();audio.pause()
    if(allowPointerLock&&document.pointerLockElement===canvas)document.exitPointerLock?.()
    title('Resume');$('chapter').textContent='Voyage paused'
    resetGame.hidden=dead
    menu.hidden=false;menu.classList.add('paused');$('hud').hidden=true
    if(!dead)return persist()
  }
  const version=document.querySelector<HTMLMetaElement>('meta[name="adrift-version"]')?.content
  if(version){
    async function checkVersion(){
      try{
        const response=await fetch('/__adrift_version',{cache:'no-store',signal:AbortSignal.timeout(4000)})
        if(response.ok && response.headers.get('content-type')==='text/plain' && await response.text()!==version
          && ready && !resetDialog.open && !start.disabled && !volatile){
          if(started && !dead){
            if(control.crossing || control.task==='jump' || control.task==='climb')return
            const saved=playing?pause():persist()
            if(!saved)return
            start.disabled=true
            resetGame.hidden=true
            try{await saved}
            catch{start.disabled=false;resetGame.hidden=false;return}
          }
          location.reload()
        }
      }catch{/* The server may still be restarting. */}
      finally{window.setTimeout(checkVersion,5000)}
    }
    window.setTimeout(checkVersion,5000)
  }
  function drown(){
    if(dead)return
    dead=true;pause()
    const cleared=persist()
    $('chapter').textContent='Lost at sea'
    $('description').textContent='You drowned. This voyage has ended.'
    title('New voyage');start.disabled=true
    Promise.resolve(cleared).then(()=>{start.disabled=false},()=>{$('description').textContent='You drowned. Browser storage could not confirm save deletion.'})
  }
  document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement)pause()})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
  window.addEventListener('blur',pause)
  window.addEventListener('pagehide',()=>{if(playing)persist()})
  window.addEventListener('keydown',e=>{
    if(resetDialog.open)return
    if(e.code==='Escape'){if(playing)pause();else showPanel('');return}
    if(!playing)return
    if(['Tab','Space','ControlLeft','KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault()
    if(e.code==='Space'&&(control.task==='fish'||control.task==='meal'||control.task==='water')){
      if(!e.repeat)trigger('space',true,e.timeStamp)
      return
    }
    control.keys.add(e.code)
    if(!e.repeat)control.key(e.code)
  })
  window.addEventListener('keyup',e=>{
    control.keys.delete(e.code)
    if(e.code==='Space')trigger('space',false,e.timeStamp)
  })
  canvas.oncontextmenu=e=>e.preventDefault()
  let pointerStroke=false,previousX=0,previousY=0
  const press=(e:MouseEvent)=>{
    if(!playing||e.button!==0)return
    if(!triggers.has('mouse')){
      pointerStroke=false
      previousX=e.clientX;previousY=e.clientY
    }
    trigger('mouse',true,e.timeStamp)
    if(e.type==='pointerdown'&&!document.pointerLockElement)lock()
  }
  const lift=(e:MouseEvent)=>{if(e.button===0)trigger('mouse',false,e.timeStamp)}
  window.addEventListener('pointerdown',press,true)
  window.addEventListener('mousedown',press,true)
  window.addEventListener('pointerup',lift,true)
  window.addEventListener('mouseup',lift,true)
  window.addEventListener('pointercancel',e=>trigger('mouse',false,e.timeStamp),true)
  const motion=(e:MouseEvent)=>{
    if(!playing)return
    const pointer=e.type==='pointermove'
    if((e.buttons&1)&&!triggers.has('mouse'))trigger('mouse',true,e.timeStamp)
    if(control.task==='meal'){
      // A canceled pointerdown can suppress mousemove for the entire drag.
      // Count only one stream when the browser sends both kinds of event.
      if(!control.held||(!pointer&&pointerStroke))return
      const locked=document.pointerLockElement===canvas
      const dx=locked?e.movementX:e.clientX-previousX
      const dy=locked?e.movementY:e.clientY-previousY
      previousX=e.clientX;previousY=e.clientY
      if(!dx&&!dy)return
      if(pointer)pointerStroke=true
      control.stroke(dx,dy)
    }else if(document.pointerLockElement===canvas?!pointer:pointer&&e.buttons){
      control.look(e.movementX,e.movementY,.00045+prefs.sensitivity*.000031)
    }
  }
  window.addEventListener('pointermove',motion,true)
  window.addEventListener('mousemove',motion,true)
  canvas.onwheel=e=>{if(playing){e.preventDefault();control.wheel(e.deltaY)}}

  function render(){
    const time=performance.now()
    const dt=clamp((time-lastFrame)/1000,.001,.1);lastFrame=time
    if((started&&!playing)||document.hidden)return
    if(!started)menuTime+=dt
    if(playing){
      const n=Math.ceil(dt/.022)
      for(let i=0;i<n;i++)control.update(dt/n)
      if(s.health<=0){drown();return}
      lastSave+=dt
      if(lastSave>4){persist();lastSave=0}
    }
    const p=s.player,t=started?s.time:menuTime
    const weather=started?weatherAt(t,s.seed):{rain:0,wind:.25}
    const heading=started?s.heading:0
    boat.rotation.y=heading
    const b=s.bell,inBell=started&&b.aboard,drop=inBell?b.depth:0
    const depth=inBell?Math.max(0,drop-1.64-bellDock.y*(1-smooth(drop/8))):started?s.depth:0
    const under=inBell?depth>0:started&&s.swim&&depth>.235&&control.task!=='climb'
    // Keep wave crests out of the chamber as soon as the hatch starts opening.
    ocean.update({dt,time:t,hour:started?s.hour:16.8,...weather,underwater:under,depth,bell:inBell||control.crossing,speed:started?s.speed:0,travelX:started?s.travelX:0,travelZ:started?s.travelZ:0})
    const wave=(x:number,z:number)=>ocean.height(x*Math.cos(heading)+z*Math.sin(heading),z*Math.cos(heading)-x*Math.sin(heading))
    const fore=wave(0,8.5),aft=wave(0,-8.5),port=wave(-2.5,0),star=wave(2.5,0)
    const damp=first?1:1-Math.exp(-2.6*dt)
    boat.position.y=mix(boat.position.y,(fore+aft+port+star+wave(0,0))*.20,damp)
    boat.rotation.x=mix(boat.rotation.x,(aft-fore)/17-(started?s.speed:0)*.002,damp)
    boat.rotation.z=mix(boat.rotation.z,clamp((star-port)/6,-.22,.22)-(started?s.steer*s.speed*.005:0),damp)
    boat.computeWorldMatrix(true)
    if(drop<260)deck.update(dt,s.steer,s.throttle,started?s.lights:true,weather.rain,s.speed,heading)
    davit(drop,t)
    // The remote surface geometry is invisible below the twilight zone.
    boat.setEnabled(drop<260)
    sea?.setEnabled(drop<420)
    sky?.setEnabled(drop<420)
    abyss(t,drop,b.velocity,b.flood,inBell&&under)
    player.setEnabled(started)
    if(!started){
      camera.position.set(19+Math.sin(t*.04)*1.35,4.43+Math.sin(t*.2)*.17,-21.4)
      camera.fov=.758
      camera.setTarget(new V(-7.3,2.07,-4.62))
    }else{
      player.parent=inBell?bell:control.onBoat?boat:null
      const seat=.22*control.seated
      player.position.set(p.x,p.y-seat,p.z);player.rotation.y=p.yaw
      camera.parent=player
      camera.position.set(0,1.64+Math.sin(control.walkCycle*8.72)*.012*clamp(control.speed)*prefs.sway*.01,0)
      camera.fov=prefs.fov*Math.PI/180
      const stability=control.onBoat?1-prefs.sway*.01:0
      camera.rotation.set(p.pitch-stability*(boat.rotation.x*Math.cos(p.yaw)-boat.rotation.z*Math.sin(p.yaw)),control.lookOffset,
        -stability*(boat.rotation.z*Math.cos(p.yaw)+boat.rotation.x*Math.sin(p.yaw)))
      player.computeWorldMatrix(true)
      const gesture=control.pose(activities(s,control.task,control.f,control.progress,control.held,t,ocean.height))
      body.update({...gesture,dt,time:t,pitch:p.pitch,speed:control.speed,swim:s.swim&&control.task!=='climb',dive:under&&!inBell,gear:s.gear,seated:seat,moveX:control.moveX,moveZ:control.moveZ})
      torch.setEnabled(s.torch&&s.swim&&s.gear)
      const inside=!s.swim&&(p.y<.2||p.y<2&&Math.abs(p.x)<2.32&&p.z>-6.4&&p.z<5.45)
      audio.mix(s,weather.rain,inside,control.task==='fish'&&control.f.state==='fight'&&control.held)
    }
    chamber(dt,t,drop,b.velocity,control.hatch,inBell&&b.flood,(inBell||control.crossing)&&b.cabin)
    light?.(dt,weather.rain,under&&!inBell,started&&!inBell&&!s.swim&&p.y<2&&Math.abs(p.x)<2.32&&p.z>-6.4&&p.z<5.45,t,depth,s.torch,started?s.lights:true,inBell)
    glazing()
    scene.render()
    first=false
    if(!ready&&scene.getWaitingItemsCount()===0){
      for(let i=0;i<5&&warmup.length;i++)warmup.pop()!()
      if(!warmup.length&&menuTime>.38)reveal()
    }
  }
  // Populate prop visibility before the first menu frame.
  activities(s,'free',control.f,0,false,0,ocean.height)
  if(import.meta.env.DEV&&params.has('qa'))Object.assign(window,{qa:{scene,camera,boat,bell,player,engine,ocean,deck,s,control,audio,prefs,persist}})
  title('Preparing the light')
  engine.runRenderLoop(render)
}
run().catch(error=>{
  console.error(error)
  title('Reload');start.disabled=false;start.onclick=()=>location.reload()
  $('description').textContent='Unable to start the voyage. '+String(error)
})
