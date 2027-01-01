export type Location = {x:number,y:number,z:number,yaw:number}
export type Pose = Location & {pitch:number}
export type Galley = {step:number,heat:number,temperature:number,front:number,back:number,burn:number,stored:boolean,meals:number}
export const clamp=(v:number,min=0,max=1)=>Math.min(max,Math.max(min,v))
export const mix=(a:number,b:number,t:number)=>a+(b-a)*t
export const angle=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a))
export const smooth=(v:number)=>clamp(v)**2*(3-2*clamp(v))
export const bellLimit=6000
export const newBell=()=>({
  aboard:false,depth:0,velocity:0,direction:0,express:false,flood:true,cabin:true
})
export type BellState=ReturnType<typeof newBell>
export const docked=(b:BellState)=>b.depth===0&&b.velocity===0&&b.direction===0
// A latched winch lets the occupant leave the console to explore. Slow down
// at either stop, independent of the selected travel speed.
export function hoist(b:BellState,dt:number){
  if(!b.aboard||(!b.direction&&!b.velocity))return
  const range=b.direction>0?bellLimit-b.depth:b.depth
  const accel=b.express||Math.abs(b.velocity)>5?18:3.8
  const approach=Math.sqrt(1.74*accel*Math.max(0,range))
  const target=b.direction*Math.min(b.express?56:5,Math.max(.28,approach))
  const initial=b.velocity
  b.velocity+=clamp(target-initial,-dt*accel,dt*accel)
  b.depth=clamp(b.depth+(initial+b.velocity)*.5*dt,0,bellLimit)
  if((b.depth===0&&b.velocity<=0)||(b.depth===bellLimit&&b.velocity>=0)){
    b.velocity=0
    if((b.depth===0&&b.direction<=0)||(b.depth===bellLimit&&b.direction>=0))b.direction=0
    return b.depth===0?'dock':'bottom'
  }
}
export function walkBell(x:number,z:number){
  const ratio=.735/Math.max(.735,Math.hypot(x,z))
  return {x:x*ratio,z:z*ratio}
}
// Only a completed step changes the contents saved with the voyage.
export const waterSteps={
  empty:{station:'dive',label:'Collect seawater',seconds:2,next:'seawater'},
  seawater:{station:'sink',label:'Filter seawater',seconds:4,next:'fresh'},
  fresh:{station:'sink',label:'Drink fresh water',seconds:2,next:'empty'}
} as const
export type Water=keyof typeof waterSteps
export const createVoyage=(start:Location)=>({
  id:crypto.randomUUID(), version:1, time:0, hour:16.8, seed:Math.random()*10,
  travelX:0,travelZ:0,heading:0,throttle:0,speed:0,steer:0,engine:false,
  lights:false,gear:false,torch:false,swim:false,depth:0,health:100,air:60,tank:1200,bell:newBell(),
  water:'empty' as Water,
  player:{...start,pitch:.028}, kitchen:{step:0,heat:0,temperature:21,front:0,back:0,burn:0,stored:false,meals:0}
})
export type Voyage=ReturnType<typeof createVoyage>
export const stopped=(s:Voyage)=>Math.abs(s.speed)<=.12&&s.throttle===0
export function waterWaitReason(s:Voyage,station:'dive'|'sink'){
  if(s.kitchen.step===1&&!s.kitchen.stored)return 'Rinse or refrigerate the catch first'
  const step=waterSteps[s.water]
  if(station!==step.station)return step.label+'  ·  '+(step.station==='dive'?'Swim platform':'Galley sink')
  if(station==='dive'&&!stopped(s))return 'Shift to neutral and stop the yacht first'
  return ''
}
export function advanceWater(s:Voyage,progress:number,dt:number){
  const step=waterSteps[s.water],next=progress+dt/step.seconds
  // A full hold at 60 Hz can finish a few rounding errors short of 1.
  if(next<1-1e-9)return next
  s.water=step.next
  return 1
}
export const weatherAt=(time:number,seed:number)=>{
  const phase=time/410+seed*.08
  const front=Math.sin(phase*2.4-1.9)*.5+.5
  const breeze=clamp(.17+front*.34+.08*Math.sin(phase*5)+.36*smooth((front-.55)/.4))
  return {wind:breeze,rain:smooth((front-.64)*3.3)*clamp(.66+.38*Math.sin(phase*7))}
}
export function sail(s:Voyage,dt:number,atHelm:boolean,turn:number,thrust:number) {
  s.time+=dt
  s.hour=(s.hour+dt/180)%24
  if(atHelm && s.engine) s.throttle=clamp(s.throttle+thrust*dt*.42,-.34,1)
  if(!s.engine)s.throttle=0
  s.steer=mix(s.steer,atHelm?turn:0,1-Math.exp(-dt*2.5))
  const target=s.throttle*10.3
  s.speed+=clamp((target-s.speed)*.3,-1.3,1.1)*dt
  if(Math.abs(s.speed)<.007 && !s.throttle)s.speed=0
  s.heading=angle(s.heading+s.steer*.255*Math.tanh(s.speed*.42)*dt)
  const dx=Math.sin(s.heading)*s.speed*dt,dz=Math.cos(s.heading)*s.speed*dt
  s.travelX+=dx; s.travelZ+=dz
  // Swimmers retain their world position while the boat travels across the floating origin.
  if(s.swim){s.player.x-=dx;s.player.z-=dz}
  if(s.hour>19.45&&s.hour-dt/180<=19.45)s.lights=true
  if(s.hour>6.3&&s.hour-dt/180<=6.3)s.lights=false
}
export function breathe(s:Voyage,dt:number,exertion:number) {
  if(s.health<=0)return
  if(!s.swim||s.depth<.19) {
    s.air=clamp(s.air+dt*9,0,60)
    s.health=clamp(s.health+dt*6,0,100)
    if(!s.swim&&!s.gear)s.tank=clamp(s.tank+dt*15,0,1200)
    return
  }
  const rate=1+exertion*.32
  if(s.gear&&s.tank>0) s.tank=Math.max(0,s.tank-dt*rate*(1+s.depth/10))
  else if(s.air>0) s.air=Math.max(0,s.air-dt*rate)
  else s.health=Math.max(0,s.health-dt*7.5)
}
export const recipe=[
  ['fish','Cast a line','cast',0],
  ['sink','Rinse the catch','rinse',2.8],
  ['prep','Scale towards the head','scale',3.6],
  ['prep','Clean the belly','clean',2.4],
  ['prep','Fillet along the backbone','cut',4],
  ['prep','Remove pin bones','pinch',2.4],
  ['prep','Pat the fillets dry','dry',2.1],
  ['fridge','Take lemon, butter and herbs','grab',1.8],
  ['prep','Season both sides','salt',2.2],
  ['pan','Set the pan on the hob','pan',1.8],
  ['pan','Add olive oil','pour',2.2],
  ['pan','Lay the fillets skin-side down','place',1.6],
  ['pan','Turn the fillets','flip',1.4],
  ['pan','Add butter and herbs','butter',1.7],
  ['pan','Baste with the pan juices','baste',3.2],
  ['prep','Slice the lemon','lemon',2.5],
  ['pan','Plate with lemon and herbs','plate',2.4],
  ['eat','Sit and eat','eat',5.8]
] as const
export function cook(k:Galley,dt:number){
  k.temperature=mix(k.temperature,21+k.heat*242,1-Math.exp(-dt*(k.heat?.19:.10)))
  if(k.step<12||k.step>16)return
  const hot=clamp((k.temperature-80)/94,0,1.9)
  const side=k.step===12?'front':'back'
  k[side]+=dt*hot/14
  k.burn+=dt*(Math.max(0,k[side]-1.5)*hot*.13+Math.max(0,k.temperature-211)*.0018)
}
export function waitReason(k:Galley) {
  if(k.step===11&&k.temperature<130)return 'Preheat the oil to 130 °C'
  if(k.step===12&&k.front<.74)return 'Let the skin crisp'
  if(k.step===16&&k.back<.68)return 'Finish the second side'
  return ''
}
export function completeStep(k:Galley){
  if(waitReason(k))return
  k.step++
  if(k.step===10)k.heat=.66
  if(k.step===17)k.heat=0
  if(k.step===recipe.length)Object.assign(k,{step:0,heat:0,burn:0,front:0,back:0,stored:false,meals:k.meals+1})
}

export class Fishing {
  state:'ready'|'casting'|'waiting'|'bite'|'fight'|'land'|'release'='ready'
  phase=0; tension=0; distance=0; charge=0; wait=0; fight=0; pulling=false
  aim=0
  cast(aim=0){
    if(this.state!=='ready'||this.charge<.08)return
    this.aim=aim
    this.state='casting';this.phase=0;this.wait=3.5+Math.random()*6
  }
  strike(){
    if(this.state==='bite'){this.state='fight';this.phase=0;this.tension=.33;this.fight=0}
    else if(this.state==='waiting'){this.state='release';this.phase=0}
  }
  tick(dt:number,held:boolean) {
    this.phase+=dt
    switch(this.state){
      case 'ready':if(held)this.charge=clamp(this.charge+dt*.73);break
      case 'casting':
        this.distance=(4+this.charge*17)*smooth(this.phase/.94)
        if(this.phase>=.94){this.phase=0;this.state='waiting';return 'splash'}
        break
      case 'waiting':if(this.phase>this.wait){this.state='bite';this.phase=0;return 'bite'}break
      case 'bite':if(this.phase>3.5){this.state='release';this.phase=0;return 'miss'}break
      case 'fight':{
        this.fight+=dt
        this.pulling=Math.sin(3*this.fight)+.4*Math.sin(this.fight*4.8)>.32
        this.tension=clamp(this.tension+dt*((held?.21:-.43)+(this.pulling?.26:-.1)))
        if(this.tension>=1){this.state='release';this.phase=0;return 'snap'}
        this.distance=Math.max(.65,this.distance+dt*(held?(this.pulling?-.32:-2.55):.51))
        if(this.distance>32){this.state='release';this.phase=0;return 'miss'}
        if(this.distance<=.67){this.state='land';this.phase=0;return 'land'}
        break
      }
      case 'land':if(this.phase>=2.8){return 'caught'}break
      case 'release':
        this.distance=Math.max(0,this.distance-dt*24)
        if(this.phase>1.3)Object.assign(this,new Fishing())
        break
    }
  }
}
