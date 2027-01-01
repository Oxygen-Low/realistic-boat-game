import {Mesh, MeshBuilder, Matrix, TransformNode, Vector3 as V} from '@babylonjs/core'
import type {ActivityProps, Gesture, Task} from './activities'
import {clamp, mix, smooth, type Voyage} from './voyage'
import {stations} from './yachtWalk'

const v=(x:number,y:number,z:number)=>new V(x,y,z)
const tau=Math.PI*2

// Work in the same counter coordinates as the kitchen tools. The drainboard
// lies to the left of the bowl, with its bars 15 mm above the worktop.
export function buildWater(props:ActivityProps,body:TransformNode,bench:TransformNode,
  toBody:(node:TransformNode,point?:V)=>V){
  const {node,mat,mount,batch,cyl,ring,box,between,vessel,steel,black,teak,brass,enamel}=props
  const scene=bench.getScene()
  const blue=mat('Marine enamel','#15616b',.31,.21)
  const glass=mat('Tumbler','#cae6ed',.13,.09)
  glass.alpha=.24
  const water=mat('Drinking water','#79c6d9',.16,.12)
  water.alpha=.66
  const pump=node(bench,'Reverse osmosis watermaker',stations.sink.z-stations.prep.z,.016,0)
  const frame=node(pump,'Desalination unit')
  box(frame,black,-.496,.005,.86,.283,.01,.358)
  box(frame,steel,-.496,.016,.86,.279,.015,.354)
  // Inlet, membrane housing and high-pressure piston.
  vessel(frame,steel,[[0,.025],[.061,.025],[.066,.037],[.066,.183],[.073,.211],
    [.072,.217],[.068,.217],[.061,.184],[.061,.04],[0,.04]]).position.set(-.558,0,.83)
  vessel(frame,blue,[[.067,.037],[.067,.173]]).position.set(-.558,0,.83)
  for(const y of [.042,.17,.214])ring(frame,brass,-.558,y,.83,y===.214?.142:.135,.004)
  const inlet=cyl(pump,water,-.558,.04,.83,.121,1)
  cyl(frame,enamel,-.508,.156,.978,.095,.238)
  for(const y of [.052,.26]){
    cyl(frame,blue,-.508,y,.978,.102,.042)
    ring(frame,steel,-.508,y,.978,.101,.005)
  }
  cyl(frame,brass,-.508,.288,.978,.054,.019)
  between(frame,steel,[v(-.508,.29,.978),v(-.508,.314,.978),v(-.496,.325,.978),
    v(-.414,.325,.978),v(-.399,.308,.978),v(-.399,.191,.978),v(-.399,.19,.918)],.006)
  cyl(frame,blue,-.395,.092,.786,.071,.135)
  cyl(frame,brass,-.395,.156,.786,.083,.025)
  cyl(frame,black,-.395,.171,.786,.048,.011)
  ring(frame,steel,-.395,.048,.786,.073,.007)
  for(const x of [-.418,-.372])box(frame,steel,x,.139,.92,.012,.24,.041)
  cyl(frame,brass,-.395,.253,.92,.042,.08).rotation.z=Math.PI/2
  between(frame,brass,[v(-.49,.055,.978),v(-.456,.055,.91),v(-.456,.055,.769),
    v(-.456,.063,.75),v(-.456,.201,.75),v(-.456,.218,.734),v(-.479,.218,.634),
    v(-.487,.213,.62),v(-.487,.196,.62)],.008)
  cyl(frame,steel,-.487,.193,.62,.022,.019)
  // Brine return terminates over the basin, separate from the fresh outlet.
  between(frame,steel,[v(-.393,.066,.8),v(-.315,.066,.8),v(-.292,.055,.8),v(-.278,.014,.8)],.007)
  cyl(frame,black,-.487,.006,.62,.137,.012)
  ring(frame,steel,-.487,.011,.62,.132,.005)
  for(const z of [.709,1.007])for(const x of [-.609,-.38])cyl(frame,brass,x,.024,z,.011,.005)
  batch(frame,steel,black,brass,blue)

  const lever=node(pump,'Pump lever',-.395,.253,.92)
  box(lever,steel,0,0,-.193,.023,.021,.39)
  cyl(lever,brass,.083,0,-.385,.021,.215).rotation.z=Math.PI/2
  cyl(lever,teak,.105,0,-.385,.037,.155).rotation.z=Math.PI/2
  for(const x of [.03,.183])cyl(lever,brass,x,0,-.385,.039,.01).rotation.z=Math.PI/2
  batch(lever,brass)
  const piston=cyl(pump,steel,-.395,.2,.786,.023,1)
  const grip=v(.11,0,-.385)

  // Keep the liquid surface horizontal in the tilted pail and glass. Clip
  // each vertical edge against the free surface in the vessel's own space.
  function contents(parent:TransformNode,r:number,h:number){
    const base:V[]=[],top:V[]=[],center:V[]=[]
    for(let i=0;i<=32;i++){
      base.push(v(r*Math.cos(tau*i/32),.006,r*Math.sin(tau*i/32)))
      top.push(base[i].clone())
      center.push(V.Zero())
    }
    const pathArray=[base,top,center]
    const mesh=mount(MeshBuilder.CreateRibbon('Water level',{pathArray,updatable:true,
      sideOrientation:Mesh.DOUBLESIDE},scene),parent,water,0,0,0)
    mesh.receiveShadows=false
    let last=-1,angle=0
    return (fill:number)=>{
      const a=parent.rotation.x
      if(fill===last&&a===angle)return
      last=fill;angle=a
      mesh.setEnabled(fill>.001)
      if(!mesh.isEnabled(false))return
      const slope=Math.tan(clamp(a,-1.5,1.5))
      const level=Math.min(h*fill,h-r*Math.abs(slope))
      for(let i=0;i<top.length;i++){
        top[i].y=clamp(level+top[i].z*slope,.006,h)
        center[i].set(0,Math.max(.006,level),0)
      }
      MeshBuilder.CreateRibbon('Water level',{pathArray,instance:mesh},scene)
    }
  }
  const cup=node(pump,'Drinking glass')
  const wall=vessel(cup,glass,[[0,0],[.04,0],[.043,.005],[.043,.124],[.042,.126],
    [.04,.126],[.04,.01],[0,.01]])
  wall.alphaIndex=2
  ring(cup,glass,0,.004,0,.082,.005).alphaIndex=2
  ring(cup,steel,0,.125,0,.083,.0016)
  const fillCup=contents(cup,.04,.122)
  const coaster=v(-.487,.012,.62)

  const pail=node(body,'Seawater pail')
  vessel(pail,blue,[[0,0],[.071,0],[.078,.01],[.084,.16],[.081,.166],
    [.078,.157],[.073,.01],[0,.01]])
  ring(pail,steel,0,.162,0,.164,.008)
  ring(pail,steel,0,.007,0,.15,.006)
  for(const y of [.024,.032,.136])ring(pail,enamel,0,y,0,.156+.077*y,.003)
  for(const side of [-1,1])cyl(pail,brass,.085*side,.133,0,.026,.018).rotation.z=Math.PI/2
  batch(pail,steel,enamel,brass)
  const fillPail=contents(pail,.075,.156)
  const bail=node(pail,'Swing handle',0,.133,0)
  between(bail,steel,[v(-.091,0,0),v(-.085,.106,0),v(-.061,.136,0),
    v(-.039,.141,0),v(.039,.141,0),v(.061,.136,0),v(.085,.106,0),v(.091,0,0)],.004)
  cyl(bail,teak,0,.141,0,.023,.099).rotation.z=Math.PI/2
  const knot=v(0,.141,0)
  const cord=cyl(body,enamel,0,0,0,.005,1)
  const feed=v(-.558,.393,.803)
  const pour=cyl(pump,water,feed.x,0,feed.z,.018,1,.024)
  pour.name='Seawater stream'
  const stream=cyl(pump,water,-.487,0,.62,.006,1,.009)
  for(const flow of [inlet,pour,stream])flow.receiveShadows=false
  const carry=v(.225,.817,.427)
  const lip=v(0,.161,.08)
  const rim=v(0,.125,-.041)

  return function updateWater(s:Voyage,task:Task,p:number,held:boolean,t:number,
    boatWater:(x:number,z:number)=>number):Gesture|undefined{
    const active=task==='water'
    const collecting=active&&s.water==='empty',pumping=active&&s.water==='seawater'
    const drinking=active&&s.water==='fresh'
    const carrying=s.water==='seawater'&&task==='free'&&!s.swim&&!s.bell.aboard&&
      !(s.kitchen.step===1&&!s.kitchen.stored)
    const transfer=pumping?smooth((p-.113)/.11):0
    const stroke=pumping?clamp((p-.295)/.65)*5:0
    const pressure=.5-.5*Math.cos(stroke*tau)
    const filled=(Math.floor(stroke)+smooth((stroke%1)*1.9))*.2
    lever.rotation.x=.28-.55*pressure
    piston.scaling.y=.088+.134*Math.tan(lever.rotation.x)
    piston.position.y=.165+piston.scaling.y/2
    inlet.setEnabled(transfer>0&&filled<1)
    inlet.scaling.y=Math.max(.001,.142*transfer*(1-filled))
    inlet.position.y=.04+inlet.scaling.y/2
    stream.setEnabled(held&&stroke>0&&stroke<5&&stroke%1<.67)
    stream.scaling.y=.17-filled*.099
    stream.position.y=.186-stream.scaling.y/2
    if(!drinking){
      cup.parent=pump;cup.position.copyFrom(coaster);cup.rotation.x=0
      fillCup(s.water==='fresh'?.83:filled*.83)
    }
    cord.setEnabled(collecting)
    pour.setEnabled(held&&transfer>0&&transfer<1)
    pour.scaling.y=feed.y-inlet.position.y-inlet.scaling.y/2
    pour.position.y=feed.y-pour.scaling.y/2
    pail.setEnabled(collecting||carrying||pumping&&p<.315)
    if(collecting||carrying){
      const reach=collecting?smooth(p/.22)*(1-smooth((p-.76)/.24)):0
      const dip=collecting?smooth((p-.13)/.35)*(1-smooth((p-.54)/.32)):0
      pail.position.copyFrom(carry)
      pail.position.z+=reach*.492
      pail.position.x-=reach*(.09+.036*Math.sin(t*2.8))
      const sea=collecting?boatWater(stations.dive.x-pail.position.x,stations.dive.z-pail.position.z)-stations.dive.y:0
      pail.position.y=mix(carry.y+.047*reach,sea-.17,dip)
      pail.rotation.set(.035*Math.sin(3*t)+.48*dip*(1-smooth((p-.43)/.18)),0,0)
      bail.rotation.x=-pail.rotation.x
      fillPail(carrying?.73:.73*smooth((p-.4)/.17))
      const hook=toBody(bail,knot)
      const right=V.Lerp(hook,v(.19,1.115-.188*dip,.575),reach)
      if(collecting){
        const line=right.subtract(hook)
        cord.position.copyFrom(V.Center(right,hook))
        cord.scaling.y=Math.max(.001,line.length())
        cord.rotation.set(Math.atan2(line.z,line.y),0,-Math.atan2(line.x,Math.hypot(line.z,line.y)))
      }
      return {action:'water',phase:collecting?p:0,right}
    }
    if(pumping){
      const left=v(-.275,.926,.462)
      const right=toBody(lever,grip)
      if(p>=.315)return {action:'water',phase:stroke%1,left,right}
      // Tip the pail sideways, holding its lip above the feed cup.
      const lift=smooth(p/.113)*(1-smooth((p-.223)/.085))
      pail.rotation.set(lift*(.67+1.17*transfer),-Math.PI/2*lift,0)
      bail.rotation.x=-1.85*lift
      const target=toBody(pump,feed)
      const tip=V.TransformNormal(lip,Matrix.RotationYawPitchRoll(pail.rotation.y,pail.rotation.x,0))
      V.LerpToRef(carry,target.subtract(tip),lift,pail.position)
      pail.position.y+=.127*Math.sin(lift*Math.PI)-.46*smooth((p-.269)/.046)
      fillPail(.73*(1-transfer))
      const release=smooth((p-.23)/.065)
      const hand=toBody(bail,v(-.043*lift,.141,0))
      return {action:'pour',phase:lift*(1-release),left,right:V.Lerp(hand,right,release)}
    }
    if(drinking){
      const raised=smooth(p/.45)*(1-smooth((p-.68)/.29))
      const tilt=smooth((p-.34)/.32)*(1-smooth((p-.67)/.22))
      cup.parent=body
      cup.rotation.x=-tilt*1.32
      const bottom=v(-.016,1.526,.055).subtract(V.TransformNormal(rim,Matrix.RotationX(cup.rotation.x)))
      V.LerpToRef(toBody(pump,coaster),bottom,raised,cup.position)
      // Pull clear of the spout before raising the rim to the mouth.
      cup.position.z-=.087*Math.sin(raised*Math.PI)
      cup.position.y+=.027*Math.sin(raised*Math.PI)
      fillCup(.83*(1-smooth((p-.43)/.22)))
      return {action:'drink',phase:tilt,left:toBody(cup,v(-.071,.044,-.004))}
    }
  }
}
