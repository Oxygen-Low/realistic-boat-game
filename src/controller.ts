import { Vector3 as V, TransformNode, type Scene } from '@babylonjs/core'
import { type Voyage, Fishing, angle, mix, clamp, smooth, recipe, waitReason, completeStep, breathe, cook, sail, type Pose, bellLimit, docked, hoist, walkBell, stopped, waterSteps, waterWaitReason, advanceWater } from './voyage'
import type {Task,Gesture} from './activities'
import type {buildYacht} from './yacht'
import {halfBeam,stations,bellDock} from './yachtWalk'
import {Soundscape} from './audio'

const PI=Math.PI
type Deck=ReturnType<typeof buildYacht>
const el=(s:string)=>document.getElementById(s)!
const names:Record<string,string>={fish:'Take the fishing rod',helm:'Take the helm',dive:'Enter water',ladder:'Enter water',light:'Cabin lights',door:'Sliding door',cabin:'Cabin door',bed:'Rest until dawn',fridge:'Refrigerator',sink:'Sink',pan:'Hob',prep:'Chopping board',eat:'Dining table'}
const destination:Record<string,string>={fish:'Port stern',dive:'Swim platform',sink:'Galley sink',prep:'Chopping board',pan:'Hob',eat:'Dining table',fridge:'Refrigerator'}
names.bell='Board diving bell'
const hatchOpen=2.08,crossEnd=hatchOpen+1.91,transferTime=crossEnd+.97
const cutting=[2,3,4,15]
const waterCues={
  empty:[[.39,'splash',.28]],
  seawater:[[.15,'rinse'],[.36,'pump'],[.49,'pump'],[.62,'pump'],[.75,'pump'],[.88,'pump']],
  fresh:[[.55,'sip'],[.95,'plate']]
} as const
const input=(k:string,s:string)=>'<span><kbd>'+k+'</kbd>'+s+'</span>'
const secs=(n:number)=>Math.floor(n/60)+':'+Math.floor(n%60).toString().padStart(2,'0')
export class Controller {
  task:Task='free'
  f=new Fishing()
  keys=new Set<string>()
  private get forward(){
    return Number(this.keys.has('KeyW')||this.keys.has('ArrowUp'))-Number(this.keys.has('KeyS')||this.keys.has('ArrowDown'))
  }
  private get right(){
    return Number(this.keys.has('KeyD')||this.keys.has('ArrowRight'))-Number(this.keys.has('KeyA')||this.keys.has('ArrowLeft'))
  }
  held=false
  progress=0
  moveX=0;moveZ=0;speed=0;seated=0
  touch='';since=0;walkCycle=0;drag=0
  private jumpFrom?:Pose
  private target?:Pose
  private jumpTo?:Pose
  private lastStep=0;private messageFor=0
  private lastCue=-1
  private hudTime=0
  private faceOffset=0
  private drawStart=0
  private needsRelease=false
  constructor(public s:Voyage,public deck:Deck,public boat:TransformNode,public audio:Soundscape,public height:(x:number,z:number)=>number,public persist:()=>void){}
  notice(m:string,duration=3){el('notice').textContent=m;this.messageFor=duration}
  release(){
    this.keys.clear();this.held=false;this.drag=0;this.needsRelease=false
    if(this.f.state==='ready')this.f.charge=0
  }
  get near(){
    const p=this.s.player
    if(this.s.bell.aboard)return ''
    if(this.s.swim){
      const local=this.ladderDistance()
      return local<2.45&&this.s.depth<.65?'ladder':''
    }
    const k=this.s.kitchen
    const focus=k.stored?'fridge':recipe[k.step][0]
    let closest='',score=1.27
    for(const [key,pos] of Object.entries(stations)){
      if(key==='start'||Math.abs(p.y-pos.y)>.42)continue
      if(['prep','pan','eat'].includes(key)&&key!==focus)continue
      const d=Math.hypot(pos.x-p.x,pos.z-p.z)
      const relative=Math.abs(angle(pos.yaw-p.yaw))
      const bias=key==='door'||key==='cabin'?0:relative*.13
      const q=d+bias-(focus===key?.16:0)
      if(q<score){closest=key;score=q}
    }
    return closest
  }
  ladderDistance(){
    const p=this.s.player,a=stations.ladder
    const w=V.TransformCoordinates(new V(a.x,a.y,a.z),this.boat.getWorldMatrix())
    return Math.hypot(w.x-p.x,w.z-p.z)
  }
  private change(task:Task,key='',pitch=.1){
    this.needsRelease=(task==='meal'||task==='water')&&this.held
    this.task=task;this.since=0;this.progress=0;this.drag=0;this.lastCue=-1;this.held=false;this.faceOffset=0
    this.target=key?{...stations[key],pitch}:undefined
  }
  get canJump(){
    const p=this.s.player
    return !this.s.bell.aboard&&!this.s.swim&&(p.z<-9.76||p.z>10||Math.abs(p.x)>halfBeam(p.z)-.74&&p.y>1.2)
  }
  private jump(){
    const p=this.s.player
    if(this.s.kitchen.step===1&&!this.s.kitchen.stored){this.notice('Stow the catch before swimming');return}
    if(Math.abs(this.s.speed)>.65||this.s.throttle){this.notice('Stop the yacht before leaving the deck');return}
    const a=p.z<-9.76?PI:p.z>10?0:Math.sign(p.x)*PI/2
    this.jumpFrom={...p}
    this.jumpTo={x:p.x+3.5*Math.sin(a),z:p.z+3.5*Math.cos(a),y:-1.38,yaw:a,pitch:.52}
    this.change('jump')
  }
  private climb(){
    const p=this.s.player
    const relative=V.TransformCoordinates(new V(p.x,p.y,p.z),this.boat.getWorldMatrix().clone().invert())
    this.jumpFrom={x:relative.x,z:relative.z,y:relative.y,yaw:p.yaw-this.s.heading,pitch:p.pitch}
    this.jumpTo={...stations.ladder,yaw:0,pitch:.35}
    this.change('climb')
  }
  get crossing(){return this.task==='boardBell'||this.task==='leaveBell'}
  get hatch(){
    if(!this.crossing)return 0
    return smooth((this.since-.76)/(hatchOpen-.76))*smooth((transferTime-this.since)/.95)
  }
  private crossBell(){
    const s=this.s,p=s.player,out=s.bell.aboard
    if(!docked(s.bell)){this.notice('Raise the bell to the platform before opening the hatch');return}
    if(!out){
      if(!stopped(s)){this.notice('Shift to neutral and stop the yacht first');return}
      if(s.kitchen.step===1&&!s.kitchen.stored){this.notice('Stow your catch in the galley first');return}
      s.speed=0;s.engine=false;s.gear=false;s.torch=false
    }
    this.jumpFrom={...p}
    this.change(out?'leaveBell':'boardBell')
    this.audio.cue('hatch')
  }
  private transfer(dt:number){
    const s=this.s,p=s.player,out=this.task==='leaveBell',a=this.jumpFrom!
    const face=out?PI:bellDock.yaw
    const align=smooth(this.since/.74),travel=smooth((this.since-hatchOpen)/(crossEnd-hatchOpen))
    const step=stations.bell
    // Reach the wheel first and clear the outward sweep before walking across.
    const back=smooth((this.since-1.13)/.56)
    const x=out?0:mix(bellDock.x+2.21,step.x,back),z=out?mix(-.68,-.24,back):step.z
    const oldX=p.x,oldZ=p.z
    p.x=mix(mix(a.x,x,align),out?0:bellDock.x+.22,travel)
    p.z=mix(mix(a.z,z,align),out?bellDock.x-step.x:bellDock.z,travel)
    p.yaw=a.yaw+angle(face-a.yaw)*align
    p.pitch=mix(a.pitch,mix(.57,.16,back),align)
    this.walkSound(oldX,oldZ,dt)
    if(this.since>transferTime-.92&&this.lastCue<0){this.lastCue=0;this.audio.cue('hatch')}
    if(this.since<transferTime)return
    s.bell.aboard=!out
    if(out)Object.assign(p,step,{yaw:PI/2,pitch:.15})
    else Object.assign(p,{x:0,y:0,z:-.22,yaw:0,pitch:.16})
    this.change('free')
    this.notice(out?'Back on the swim platform':'Hatch sealed  ·  Press C to lower the bell')
    this.persist()
  }
  private bellKey(code:string){
    const b=this.s.bell
    if(code==='KeyE'||code==='KeyQ'){this.crossBell();return}
    if(code==='KeyC')b.direction=b.depth<bellLimit?1:0
    else if(code==='Space')b.direction=b.depth>0?-1:0
    else if(code==='KeyX')b.direction=0
    else if(code==='KeyF')b.flood=!b.flood
    else if(code==='KeyL')b.cabin=!b.cabin
    else if(code==='KeyR')b.express=!b.express
    else return
    this.audio.cue('switch')
  }
  key(code:string){
    const s=this.s,k=s.kitchen,n=this.near
    if(this.crossing)return
    if(s.bell.aboard){this.bellKey(code);return}
    if(code==='KeyQ'){
      if(this.task==='meal'&&k.step===7)this.deck.interact('fridge')
      if(['fish','meal','water','helm'].includes(this.task)){this.change('free');this.persist()}
      return
    }
    if(this.task==='helm'){
      if(code==='KeyR'){s.engine=!s.engine;this.audio.cue('switch');this.notice(s.engine?'Engines running':'Engines stopped')}
      if(code==='Space')s.throttle=0
      if(code==='KeyL')s.lights=!s.lights
      return
    }
    if(this.task!=='free')return
    if(s.swim){
      if(code==='KeyF'&&s.gear){s.torch=!s.torch;this.audio.cue('switch')}
      if(code==='KeyE'&&n==='ladder')this.climb()
      return
    }
    if(code==='Space'&&this.canJump){this.jump();return}
    if(code==='KeyG'&&s.player.z<-10.85&&s.player.y<.81){this.change('equip');this.audio.cue('grab');return}
    if(code==='KeyF'&&n==='dive'){this.beginWater(n);return}
    if(code!=='KeyE'||!n)return
    if(n==='bell'){this.crossBell();return}
    if(n==='helm'){this.change('helm',n,.247);this.audio.cue('grab');return}
    if(n==='ladder'||n==='dive'){this.jump();return}
    if(n==='fish'){
      if(k.step){this.notice('Finish the catch in the galley first');return}
      if(Math.abs(s.speed)>.65){this.notice('Bring the yacht to a stop to fish');return}
      this.change('fish',n,.46);this.f=new Fishing();this.audio.cue('grab');return
    }
    if(n===recipe[k.step][0]&&!k.stored){
      this.change('meal',n,n==='fridge'?.26:n==='eat'?.69:.835)
      if(n==='fridge')this.deck.interact('fridge')
      return
    }
    if(n==='sink'){this.beginWater(n);return}
    this.touch=n;this.change('touch');this.audio.cue(n==='light'?'switch':'door')
  }
  pointer(down:boolean,time=performance.now()){
    if(this.task==='water'&&this.needsRelease&&down)return
    this.needsRelease=false
    if(!down)this.drag=0
    if(this.held===down)return
    this.held=down
    if(this.task==='meal'||this.task==='water')this.display()
    if(this.task==='fish'){
      if(down){
        this.drawStart=time
        this.f.strike()
      }else if(this.f.state==='ready'){
        // A first-use shader compilation can delay the next game tick until
        // both events have already arrived. Preserve the real hold duration.
        this.f.charge=clamp(Math.max(this.f.charge,(time-this.drawStart)*.00073),.08,1)
        this.f.cast(this.faceOffset)
        this.audio.cue('cast')
      }
      this.display()
    }
  }
  stroke(dx:number,dy:number){
    if(this.held&&cutting.includes(this.s.kitchen.step))
      this.drag=Math.min(72,this.drag+Math.abs(dx)+Math.abs(dy)*.3)
  }
  look(dx:number,dy:number,sensitivity:number){
    const p=this.s.player,delta=dx*sensitivity
    if(this.task==='meal'){this.stroke(dx,dy);return}
    if(this.task==='jump'||this.task==='climb'||this.task==='water'||this.crossing)return
    if(this.target){
      this.faceOffset=clamp(this.faceOffset+delta,this.task==='helm'?-1.45:-.63,this.task==='helm'?1.45:.63)
      this.target.pitch=clamp(this.target.pitch+dy*sensitivity,-1.4,1.48)
    }else{
      p.yaw=angle(p.yaw+delta)
      p.pitch=clamp(p.pitch+dy*sensitivity,-1.36,1.48)
    }
  }
  wheel(delta:number){
    const k=this.s.kitchen
    if(!this.s.bell.aboard&&k.step>=10&&k.step<=16&&(this.task==='meal'||this.near==='pan')){
      k.heat=clamp(k.heat-Math.sign(delta)*.05);this.audio.cue('switch',.28)
    }
  }
  private move(dt:number) {
    const s=this.s,p=s.player
    const z=this.forward
    const x=this.right
    const l=Math.hypot(x,z)||1
    const fast=this.keys.has('ShiftLeft')||this.keys.has('ShiftRight')
    const pace=s.swim?(s.gear?1.94:1.29):1.55
    const rate=s.bell.aboard?.83:pace*(fast?1.65:1)
    this.moveX=x/l;this.moveZ=z/l
    const dx=(x*Math.cos(p.yaw)+z*Math.sin(p.yaw))*rate/l*dt,dz=(z*Math.cos(p.yaw)-x*Math.sin(p.yaw))*rate/l*dt
    if(s.swim){
      const dive=Number(this.keys.has('KeyC')||this.keys.has('ControlLeft'))-Number(this.keys.has('Space'))
      let depth=clamp(s.depth+dive*dt*rate,0,4000)
      const lx=(p.x+dx)*Math.cos(s.heading)-(p.z+dz)*Math.sin(s.heading)
      const lz=(p.z+dz)*Math.cos(s.heading)+(p.x+dx)*Math.sin(s.heading)
      const hull=lz>-12.32&&lz<12.12&&Math.abs(lx)<halfBeam(lz)+.32
      if(hull&&s.depth>2.55)depth=Math.max(depth,2.59)
      const hitBell=depth<.59&&Math.hypot(lx-bellDock.x,lz-bellDock.z)<1.71
      if((!hull||depth>2.55)&&!hitBell){p.x+=dx;p.z+=dz}
      if(hitBell)depth=Math.max(depth,.59)
      s.depth=depth;p.y=this.height(p.x,p.z)*Math.exp(-depth*.24)-1.395-depth
      this.speed=Math.max(Math.abs(dive),Math.hypot(x,z)/l)*rate
      return
    }
    const oldX=p.x,oldZ=p.z
    if(s.bell.aboard){
      Object.assign(p,walkBell(p.x+dx,p.z+dz))
      this.walkSound(oldX,oldZ,dt)
      return
    }
    // Split movement to avoid tunnelling through narrow joinery on slow frames.
    const n=Math.ceil(Math.hypot(dx,dz)/.04)
    for(let j=0;j<n;j++){
      let y=this.deck.walk(p.x+dx/n,p.z,p.y)
      if(y!==null&&Math.abs(y-p.y)<.27){p.x+=dx/n;p.y=y}
      y=this.deck.walk(p.x,p.z+dz/n,p.y)
      if(y!==null&&Math.abs(y-p.y)<.27){p.z+=dz/n;p.y=y}
    }
    this.walkSound(oldX,oldZ,dt)
  }
  private walkSound(oldX:number,oldZ:number,dt:number){
    const p=this.s.player
    this.speed=Math.hypot(p.x-oldX,p.z-oldZ)/Math.max(.001,dt)
    this.walkCycle+=this.speed*dt
    if(this.walkCycle-this.lastStep>.72){
      this.lastStep=this.walkCycle;this.audio.cue('step',.56,Math.sin(this.walkCycle*4)*.18)
    }
  }
  private transition(dt:number){
    const s=this.s,p=s.player,a=this.jumpFrom!,b=this.jumpTo!,jump=this.task==='jump'
    const t=this.progress=clamp(this.since/(jump?.92:1.95))
    const blend=smooth(t)
    p.x=mix(a.x,b.x,blend);p.z=mix(a.z,b.z,blend)
    p.y=mix(a.y,b.y,jump?t*t:blend)+(jump?.53*Math.sin(PI*t):0)
    p.pitch=mix(a.pitch,b.pitch,blend);p.yaw=a.yaw+angle(b.yaw-a.yaw)*blend
    if(t<1)return
    if(jump){
      const world=V.TransformCoordinates(new V(p.x,p.y,p.z),this.boat.getWorldMatrix())
      p.x=world.x;p.z=world.z;p.yaw+=s.heading;s.depth=.92
      p.y=this.height(p.x,p.z)-1.395-s.depth;this.audio.cue('splash')
    }else{s.depth=0;s.torch=false}
    s.swim=jump;this.change('free');this.persist()
  }
  private beginWater(station:'dive'|'sink'){
    const wait=waterWaitReason(this.s,station)
    if(wait){this.notice(wait);return}
    this.change('water',station,station==='dive'?1.07:this.s.water==='seawater'?.72:.64)
    // The pump sits on the draining rack beside the basin used for the catch.
    if(station==='sink')this.target!.z-=.34
  }
  private water(dt:number){
    if(!this.held||this.since<.39)return
    const s=this.s,cues=waterCues[s.water],before=this.progress
    this.progress=advanceWater(s,before,dt)
    for(const [at,cue,volume] of cues){
      if(before<at&&this.progress>=at)this.audio.cue(cue,volume)
    }
    if(this.progress<1)return
    if(s.water==='fresh'){
      this.beginWater('sink')
      this.notice('Fresh water ready')
    }else{
      this.change('free')
      this.notice(s.water==='seawater'?'Seawater collected  ·  Take it to the galley sink':'You drank the fresh water')
    }
    this.persist()
  }
  private meal(dt:number){
    if(!this.held||this.since<.39)return
    const k=this.s.kitchen,i=k.step,r=recipe[i]
    if(waitReason(k))return
    const isCut=cutting.includes(i)
    // Holding alone runs the full stroke animation. Spend the accumulated
    // movement over several simulation steps, even on a slow frame.
    const base=dt/Number(r[3])
    const extra=isCut?Math.min(.6*base,this.drag/540):0
    this.drag=Math.max(0,this.drag-extra*540)
    this.progress=clamp(this.progress+base+extra)
    const mark=Math.floor(this.progress*(isCut?3:i===1?3:1))
    if(this.lastCue!==mark&&this.progress<1){
      this.lastCue=mark;this.audio.cue(isCut?'chop':i===1?'rinse':i===8?'salt':i===17?'sip':i>8?'plate':'grab',.58)
    }
    if(this.progress<1)return
    if(i===7)this.deck.interact('fridge')
    if(i===17)this.notice(k.burn>.54?'A little charred. Supper finished.':'Supper finished')
    completeStep(k)
    const next=recipe[k.step]
    if(next[0]===r[0])this.change('meal',next[0],.835)
    else {this.change('free');if(k.step)this.notice(next[1]+'  ·  '+destination[next[0]],4)}
    this.persist()
  }
  update(dt:number){
    const s=this.s,p=s.player,k=s.kitchen
    const helm=this.task==='helm'
    sail(s,dt,helm,this.right,this.forward)
    cook(k,dt)
    const arrival=hoist(s.bell,dt)
    if(arrival){
      this.audio.cue('hatch',.35)
      this.notice(arrival==='dock'?'Docked  ·  E to step out':'Seabed  ·  Winch stopped')
      this.persist()
    }
    this.since+=dt;this.speed=0;this.moveX=this.moveZ=0
    if(this.target){
      const goal=this.target
      const f=1-Math.exp(-dt*9)
      p.x=mix(p.x,goal.x,f);p.y=mix(p.y,goal.y,f);p.z=mix(p.z,goal.z,f)
      const sip=this.task==='water'&&s.water==='fresh'?smooth((this.progress-.22)/.28)*(1-smooth((this.progress-.69)/.29)):0
      p.pitch=mix(p.pitch,goal.pitch-.37*sip,f);p.yaw+=angle(goal.yaw-p.yaw)*f
    }
    this.seated=mix(this.seated,this.task==='meal'&&k.step===17?1:0,1-Math.exp(-dt*6))
    switch(this.task){
      case 'free':this.move(dt);break
      case 'boardBell':case 'leaveBell':this.transfer(dt);break
      case 'climb':case 'jump':this.transition(dt);break
      case 'fish':{
        const event=this.f.tick(dt,this.held)
        if(event==='caught'){completeStep(k);this.change('free');this.notice('Catch landed  ·  Rinse at the galley sink or store in the refrigerator',5);this.persist()}
        else if(event){this.audio.cue(event==='land'?'splash':event);if(event==='miss'||event==='snap')this.notice(event==='miss'?'The fish got away':'The line snapped')}
        break
      }
      case 'meal':this.meal(dt);break
      case 'water':this.water(dt);break
      case 'touch':
        this.progress=clamp(this.since/.64)
        if(this.progress>=.43&&this.lastCue<0){
          this.lastCue=0
          const key=this.touch
          if(key==='light')s.lights=!s.lights
          else if(key==='bed'){s.hour=6.15;s.lights=false;this.notice('First light')}
          else{
            this.deck.interact(key)
            if(key==='fridge'&&k.step===1){k.stored=!k.stored;this.notice(k.stored?'Catch refrigerated':'Catch retrieved')}
          }
        }
        if(this.progress===1)this.change('free')
        break
      case 'equip':
        this.progress=clamp(this.since/1.25)
        if(this.progress===1){s.gear=!s.gear;this.change('free');this.notice(s.gear?'Scuba equipped':'Scuba stowed  ·  Refilling tank')}
    }
    if(this.task!=='climb')breathe(s,dt,clamp(this.speed*.54))
    this.messageFor-=dt
    if(this.messageFor<=0&&el('notice').textContent)el('notice').textContent=''
    this.hudTime+=dt
    if(this.hudTime>.065){this.hudTime=0;this.display()}
  }
  get lookOffset(){return this.faceOffset}
  get onBoat(){return !this.s.bell.aboard&&(!this.s.swim||this.task==='climb')}
  pose(g:Gesture){
    if(this.crossing&&this.since>.45&&this.since<1.47){
      const t=(this.since-.45)/1.02,out=this.task==='leaveBell'
      const a=1.12-Math.min(1,this.hatch*5)*PI*.89
      const reach=smooth(t/.29)*smooth((1-t)/.28)
      g={action:'grab',phase:t,right:new V(.15*Math.cos(a),1.095+.15*Math.sin(a)*(out?-1:1),mix(.19,out?.55:.59,reach))}
    }else if(this.task==='helm'){
      const a=this.s.steer*1.43
      g={action:'drive',phase:0,left:new V(-.19*Math.cos(a),1.12+.19*Math.sin(a),.545),right:new V(.19*Math.cos(a),1.12-.19*Math.sin(a),.545)}
      if(this.forward)g.right=new V(.68,1.14,.37+.085*this.s.throttle)
    }else if(this.task==='climb'||this.task==='jump')g={action:this.task==='climb'?'climb':'swim',phase:this.progress}
    else if(this.task==='touch'||this.task==='equip')g={action:'grab',phase:this.progress,right:new V(.17,1+.26*Math.sin(this.progress*PI),.14+.46*Math.sin(this.progress*PI))}
    else if(this.s.swim)g={action:'swim',phase:this.s.time*.61%1}
    else if(g.action==='idle'&&this.speed>.02)g={action:'walk',phase:this.walkCycle%1}
    return g
  }
  display(){
    const s=this.s,f=this.f,k=s.kitchen,n=this.near,r=recipe[k.step],p=s.player
    let label='',keys='',info='',gauge=-1,hint=''
    if(this.crossing){
      label=this.since<hatchOpen?'Opening hatch':this.since>crossEnd?'Securing hatch':this.task==='boardBell'?'Boarding diving bell':'Returning to yacht'
    }else if(s.bell.aboard){
      const b=s.bell
      const status=docked(b)?'Docked':b.depth===bellLimit?'Seabed':b.velocity>0?'Descending':b.velocity<0?'Ascending':'Holding'
      info=b.depth.toFixed(1)+' M   '+Math.abs(b.velocity).toFixed(1)+' M/S\n'+status+'   '+(b.express?'Express':'Survey')
      keys=input('C','Lower')+input('Space','Raise')+input('X','Brake')+input('R',b.express?'Survey':'Express')
      if(docked(b))keys+=input('E','Exit')
      hint='F   Floodlights '+(b.flood?'on':'off')+'      ·      L   Cabin lights '+(b.cabin?'on':'off')
    }else if(this.task==='helm'){
      info=(Math.abs(s.speed)*1.94384).toFixed(1)+' KN   '+Math.round((s.heading*180/PI+360)%360)+'°\n'+(s.engine?Math.round(s.throttle*100)+'% THROTTLE':'ENGINE OFF')
      keys=input('R',s.engine?'Stop':'Start')+input('W S / ↑ ↓','Throttle')+input('A D / ← →','Steer')+input('Space','Neutral')+input('Q','Leave')
    }else if(this.task==='fish'){
      const title={ready:'Hold, then release to cast',casting:'Casting',waiting:'Watch the float',bite:'Strike now',fight:f.pulling?'Ease off the reel':'Reel in',land:'Landing the catch',release:'Retrieving line'}
      label=title[f.state]
      if(f.state==='fight'){gauge=f.tension;info=f.distance.toFixed(1)+' M  ·  LINE TENSION '+Math.round(f.tension*100)+'%'}
      if(f.state==='ready'){
        gauge=f.charge
        if(this.held)label='Release to cast  ·  '+Math.round(f.charge*100)+'%'
      }
      if(f.state==='casting'||f.state==='waiting')info=f.distance.toFixed(1)+' M   LINE OUT'
      if(f.state==='waiting')label='Line out  ·  Wait for a bite'
      const action=f.state==='bite'?'Strike':f.state==='ready'?(this.held?'Release':'Hold') :f.state==='waiting'?'Retrieve':f.state==='fight'?'Reel':''
      keys=(action?input('LMB / Space',action):'')+input('Q','Put away')
    }else if(this.task==='meal'||this.task==='water'){
      const meal=this.task==='meal',wait=meal?waitReason(k):''
      label=meal?wait||r[1]:waterSteps[s.water].label
      if(!wait&&(this.held||this.progress>0))label+='  ·  '+Math.floor(this.progress*100)+'%'
      const action=this.needsRelease?'Release, then hold again':meal&&cutting.includes(k.step)?'Hold · Swipe to speed up':'Hold'
      keys=input('LMB / Space',action)
      if(meal&&r[0]==='pan')keys+=input('Scroll','Heat')
      keys+=input('Q','Step away');gauge=this.progress
    }else if(this.task==='free'){
      if(s.swim){
        info=s.depth.toFixed(1)+' M   '+(s.gear?'TANK '+secs(s.tank):'BREATH '+secs(s.air))+'\nHEALTH '+Math.ceil(s.health)+'%   LADDER '+Math.round(this.ladderDistance())+' M'
        if(s.gear&&s.tank<=0)info+='\nRESERVE BREATH '+secs(s.air)
        if(n==='ladder')keys=input('E','Climb aboard')
        else keys=input('Space','Rise')+input('C','Dive')+(s.gear?input('F','Torch'):'')
        if(s.air<12){label='Surface now';gauge=s.air/12}
      }else{
        if(n==='sink'&&(k.stored||r[0]!=='sink'))keys=input('E',s.water==='empty'?'Water filter':waterSteps[s.water].label)
        else if(n)keys=input('E',k.stored&&n==='fridge'?'Retrieve catch':n===r[0]?r[1]:n==='fridge'&&k.step===1?'Refrigerate catch':names[n]||n)
        if(n==='dive'&&s.water==='empty')keys+=input('F',waterSteps.empty.label)
        if(p.z<-10.85&&p.y<.81){
          keys+=input('G',s.gear?'Stow scuba':'Equip scuba')
          if(n!=='bell')hint='Diving bell  ·  Port end of the swim platform'
        }
        else if(this.canJump)keys+=input('Space','Jump')
        if(k.step&&!k.stored)hint=r[1]+'  ·  '+destination[r[0]]
        else if(s.water!=='empty')hint=waterSteps[s.water].label+'  ·  '+destination.sink
        if(this.keys.has('Tab'))hint=Object.entries(stations).filter(([key,a])=>key!=='start'&&Math.abs(p.y-a.y)<.72)
          .map(([key,a])=>{const d=Math.hypot(p.x-a.x,p.z-a.z),ang=angle(Math.atan2(a.x-p.x,a.z-p.z)-p.yaw)
            return {d,str:['↑','↗','→','↘','↓','↙','←','↖'][(Math.round(ang*4/PI)+8)%8]+' '+(destination[key]??names[key])+' '+d.toFixed(1)+'m'}})
          .sort((a,b)=>a.d-b.d).slice(0,5).map(it=>it.str).join('     ')
      }
    }
    if(k.step>=10&&k.step<17&&!s.swim&&!s.bell.aboard){
      info+='\n'+Math.round(k.temperature)+' °C   HEAT '+Math.round(k.heat*100)+'%'
      if(k.step>=12)info+='\n'+(k.burn>.52?'CHARRED':k.burn>.05?'BROWNING FAST':k.step===12?'SKIN DOWN':'FLESH DOWN')
    }
    if(el('keys').innerHTML!==keys)el('keys').innerHTML=keys
    el('activity').textContent=label;el('instruments').textContent=info;el('hint').textContent=hint
    el('gauge').hidden=gauge<0
    const bar=el('gauge').firstElementChild as HTMLElement
    bar.style.width=gauge*100+'%';bar.style.backgroundColor=this.task==='fish'&&f.state==='fight'&&gauge>.77?'#ff765b':'#ffda98'
    el('critical').style.opacity=String(1-s.health*.01)
  }
}
