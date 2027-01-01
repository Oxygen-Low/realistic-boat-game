import {Color3, DynamicTexture, PBRMaterial, PointLight, RawTexture, Scene, Texture, TransformNode, Vector3} from '@babylonjs/core'
import {Joinery, type Point, tau} from './yachtGeometry.ts'

const {sin,cos,PI,sqrt}=Math
const rgb=(s:string)=>Color3.FromHexString('#'+s).toLinearSpace()

// Anodized fittings, powder-coat stipple, salt fretting and directional scuffs.
// The same relief field produces both normal and roughness variations.
function finishes(scene:Scene){
  const n=512, level=new Float32Array(n*n), norm=new Uint8Array(n*n*4), arm=new Uint8Array(n*n*4)
  let seed=71243
  const rand=()=> (seed=seed*16807%2147483647)/2147483647
  for(let y=0;y<n;y++){
    const streak=(rand()-.5)*.024
    for(let x=0;x<n;x++)level[x+y*n]=rand()*.19+streak+.044*sin(x*.061+sin(y*.037))*sin(y*.11)
  }
  for(let i=0;i<420;i++){
    const x=rand()*n,y=rand()*n,d=(rand()-.5)*.37,span=4+rand()**3*91
    for(let j=0;j<span;j++)level[((x+j)&511)+n*((y+d*j+rand()*.26)&511)]-=.32*rand()
  }
  for(let i=0;i<level.length;i++){
    const k=i*4, v=level[i]
    norm[k]=127+(level[(i+level.length-1)%level.length]-v)*59
    norm[k+1]=127+(level[(i+level.length-n)%level.length]-v)*59
    norm[k+2]=254;norm[k+3]=255
    arm[k]=arm[k+3]=255
    arm[k+1]=Math.min(255,188+v*139)
    arm[k+2]=Math.min(255,224-v*66)
  }
  const map=(data:Uint8Array)=>{
    const t=RawTexture.CreateRGBATexture(data,n,n,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE)
    t.gammaSpace=false;t.anisotropicFilteringLevel=8;return t
  }
  const normal=map(norm),metal=map(arm)
  return (name:string,color:string,rough=.54,metallic=.12,texture=true)=>{
    const m=new PBRMaterial('Bathysphere / '+name,scene)
    m.albedoColor=rgb(color)
    m.roughness=rough;m.metallic=metallic
    m.fogEnabled=false
    if(texture){
      m.bumpTexture=normal;m.metallicTexture=metal
      m.useMetallnessFromMetallicTextureBlue=true
      m.useRoughnessFromMetallicTextureAlpha=false
      m.useRoughnessFromMetallicTextureGreen=true
    }
    return m
  }
}

function buildMeter(scene:Scene,screen:PBRMaterial){
  screen.unlit=true
  if(typeof document==='undefined')return (_t:number,_d:number,_v:number,_h:number,_f:boolean,_c:boolean)=>{}
  const tex=new DynamicTexture('Depth recorder',{width:1024,height:256},scene,true)
  const ctx=tex.getContext() as CanvasRenderingContext2D
  screen.albedoTexture=tex
  const amber='#ffc17d',white='#e5f1eb',teal='#72dcc9',muted='#89a4a7'
  const label=(text:string,x:number,y:number,px:number,color=white)=>{
    ctx.fillStyle=color;ctx.font='bold '+px+'px Consolas,monospace';ctx.fillText(text,x,y)
  }
  let last='',tick=-1
  return (time:number,depth:number,velocity:number,hatch:number,flood:boolean,cabin:boolean)=>{
    const frame=Math.floor(time*10)
    if(frame===tick)return
    tick=frame
    const key=[depth.toFixed(1),velocity.toFixed(1),hatch>0,flood,cabin].join()
    if(key===last)return
    last=key
    ctx.fillStyle='#071319';ctx.fillRect(0,0,1024,256)
    ctx.fillStyle='#355054'
    ctx.fillRect(24,177,976,2)
    for(const x of [451,753])ctx.fillRect(x,22,2,134)
    ctx.textAlign='left'
    label('DEPTH    /    M',28,49,29,teal)
    label('WINCH   M/S',482,49,29,teal)
    label('BAR  EXT',782,49,29,teal)
    label(depth.toFixed(1).padStart(6,'0'),20,145,106)
    label((velocity>0?'+':'')+velocity.toFixed(1),474,143,77,amber)
    label(String(Math.round(1+depth*.1)),782,143,77)
    const indicators=[hatch>0?'HATCH OPEN':'SEALED',flood?'FLOOD':'STANDBY',cabin?'CABIN':'NIGHT',Math.abs(velocity)<.05?'BRAKE':velocity>0?'DESCENT':'ASCENT']
    indicators.forEach((s,i)=>{
      const x=[28,331,565,771][i],active=[!hatch,flood,cabin,true][i]
      ctx.fillStyle=i===0&&hatch?amber:active?teal:'#37484d'
      ctx.beginPath();ctx.arc(x+11,214,9,0,tau);ctx.fill()
      label(s,x+36,225,29,active||i===0?white:muted)
    })
    tex.update()
  }
}

export function buildBellModel(scene:Scene,root:TransformNode){
  const make=finishes(scene)
  // Smooth baked enamel on the rolled shell. The turned metalwork and
  // seals keep their brushed texture independent of the cutout seams.
  const paint=make('Safety ochre','ed9226',.42,.20,false)
  const liner=make('Vitreous enamel','a4b4b2',.43,.12,false)
  const frame=make('Gunmetal frame','364247',.54,.52)
  const alloy=make('Machined nickel','bec7ca',.37,.83)
  const bronze=make('Marine brass','d8a758',.37,.66)
  const gasket=make('Vulcanized rubber','10191c',.76,.03)
  const valve=make('Isolation valve','b83721',.39,.29)
  const lit=make('Protected lighting','ffe5bb',.35,.05,false)
  const lamps=make('Quartz floodlamps','d8f0ff',.34,.27,false)
  const switches:TransformNode[]=[]
  const hoistLed=make('Hoist indicators','25534d',.3,0,false)
  const floodLed=make('Flood indicator','25534d',.3,0,false)
  const cabinLed=make('Cabin indicator','25534d',.3,0,false)
  const glass=make('Pressure acrylic','7fc3ce',.19,.025,false)
  glass.alpha=.057;glass.transparencyMode=PBRMaterial.PBRMATERIAL_ALPHABLEND
  glass.directIntensity=.1;glass.specularIntensity=.15;glass.backFaceCulling=true
  const screen=make('Depth recorder','ffffff',.5,0,false)
  const meter=buildMeter(scene,screen)
  const g=new Joinery()
  // Revolved upper and lower ends of the pressure vessel, including the
  // inside ellipse of the crown, lower coaming, shear flanges and ballast.
  const spin=(m:PBRMaterial,...p:[number,number][])=>g.turn(m,0,0,0,p,96)
  spin(frame,[.001,-.28],[1.22,-.28],[1.41,-.2],[1.49,-.145],[1.49,-.028],[1.455,.012],[1.369,.012],[1.33,-.013],[.001,-.013])
  spin(paint,[1.41,2.24],[1.477,2.274],[1.48,2.313],[1.46,2.362],[1.36,2.407],[1.19,2.465],[.82,2.52],[.51,2.56],[.001,2.576])
  spin(liner,[.001,2.46],[.45,2.446],[.91,2.411],[1.215,2.348],[1.39,2.26],[1.39,2.23])
  spin(frame,[.001,2.552],[.32,2.552],[.31,2.592],[.158,2.626],[.155,2.658],[.001,2.658])
  g.ring(alloy,0,2.651,0,.087,.033,'z')
  for(const y of [-.096,2.298]){
    g.ring(gasket,0,y,0,1.47,.046,'y',96)
    g.ring(alloy,0,y+.041,0,1.467,.012,'y',96)
  }
  // Radial deck grooves, inspection lid and anti-slip chequer plate.
  spin(gasket,[1.355,-.013],[1.355,-.005],[.001,-.005])
  for(const r of [.47,.5,1.24,1.32])g.ring(frame,0,-.003,0,r,.009,'y',72)
  for(let i=-13;i<=13;i++)for(let j=-13;j<=13;j++){
    const r=Math.hypot(i,j)*.09
    if(r<1.234&&Math.abs(r-.49)>.043)g.box(frame,i*.09,-.003,j*.09,.065,.006,.011,0,0,(i+j)%2?-.785:.785)
  }
  for(let i=0;i<20;i++){
    const a=tau*i/20
    g.turn(alloy,.485*cos(a),0,.485*sin(a),[[.011,0],[.011,.005],[.009,.007],[0,.007]],6)
  }
  const arc=(radius:number,y:number,from:number,to:number):Point[]=>Array.from({length:33},(_,i)=>{
    const a=from+(to-from)*i/32
    return [radius*sin(a),y,radius*cos(a)]
  })
  const span=(m:PBRMaterial,r:number,low:number,high:number,a:number,b:number)=>g.strip(m,arc(r,low,a,b),arc(r,high,a,b))
  // Vertical ribs around the cutouts keep wall normals radial all the way
  // to the circular edge. Both sweeps share their edges with the end caps.
  for(const az of [-PI/2,0,PI/2]){
    const front=az===0
    const port=(u:number,y:number,z:number):Point=>[sin(az)*z+cos(az)*u,y,cos(az)*z-sin(az)*u]
    const h=1.548,r=front?.632:.444, lip=r+.093
    const inner=front?1.14:1.247
    const circle=(rr:number,z:number):Point[]=>Array.from({length:97},(_,i)=>port(rr*cos(i*tau/96),h+rr*sin(i*tau/96),z))
    const edge=(m:PBRMaterial,rr:number,z:number,rad:number)=>g.tube(m,circle(rr,z),rad,12)
    const flange=(m:PBRMaterial,r1:number,z1:number,r2:number,z2:number)=>g.strip(m,circle(r1,z1),circle(r2,z2))
    for(const [mat,radius,inward] of [[paint,1.46,false],[liner,1.38,true]] as const){
      const rim=r+.049, extent=radius/Math.SQRT2
      const base:Point[]=[],lower:Point[]=[],upper:Point[]=[],roof:Point[]=[]
      for(let i=-36;i<=36;i++){
        const u=(inward?-1:1)*(Math.abs(i)<=24?rim*sin(i*PI/48):
          Math.sign(i)*(rim+(extent-rim)*(Math.abs(i)-24)/12))
        const dy=sqrt(Math.max(0,rim*rim-u*u)),z=sqrt(radius*radius-u*u)
        base.push(port(u,-.018,z));lower.push(port(u,h-dy,z))
        upper.push(port(u,h+dy,z));roof.push(port(u,2.31,z))
      }
      g.strip(mat,base,lower)
      g.strip(mat,upper,roof)
    }
    // Flared interior rim, deep black compression gasket and polished collar.
    flange(frame,r+.018,inner+.023,lip-.007,inner+.003)
    flange(frame,lip-.007,inner+.003,lip,inner+.012)
    flange(frame,lip,inner+.012,lip,1.404)
    flange(frame,r,inner+.047,r+.018,inner+.023)
    flange(alloy,r-.019,inner+.117,r,inner+.047)
    flange(gasket,r-.019,1.448,r-.019,inner+.117)
    flange(alloy,r+.008,1.497,r-.019,1.448)
    flange(frame,lip,1.5,r,1.5)
    flange(frame,lip,1.33,lip,1.5)
    edge(bronze,r+.009,inner+.035,.009)
    edge(alloy,lip-.008,inner+.005,.006)
    edge(gasket,lip+.002,inner+.046,.012)
    edge(alloy,r+.01,1.495,.009)
    edge(gasket,r-.024,inner+.126,.011)
    g.tube(glass,[port(0,h,inner+.127),port(0,h,inner+.153)],r-.019,96)
    const count=front?24:20
    for(let i=0;i<count;i++){
      const a=tau*(i+.5)/count,x=cos(a)*(r+.056),y=h+sin(a)*(r+.056)
      for(const [z,sign] of [[inner+.012,-1],[1.5,1]]){
        g.tube(gasket,[port(x,y,z),port(x,y,z+sign*.011)],.021,12)
        g.tube(alloy,[port(x,y,z+sign*.01),port(x,y,z+sign*.027)],.016,6)
        g.tube(frame,[port(x,y,z+sign*.027),port(x,y,z+sign*.0278)],.0065,6)
      }
    }
    if(!front){
      for(const y of [.36,.82,2.205]){
        g.tube(frame,arc(1.343,y,az-.64,az+.64),.026,12)
        for(const side of [-1,1]){
          const a=az+side*.64
          const post=(r:number):Point=>[sin(a)*r,y,cos(a)*r]
          g.tube(frame,[post(1.39),post(1.337)],.034,12)
          g.tube(alloy,[post(1.378),post(1.36)],.049,16)
          g.tube(alloy,[post(1.338),post(1.325)],.021,6)
        }
      }
      g.tube(alloy,arc(1.278,.837,az-.45,az+.45),.023,14)
      for(const side of [-1,1]){
        const a=az+side*.45
        g.tube(frame,[[sin(a)*1.36,.816,cos(a)*1.36],[sin(a)*1.278,.837,cos(a)*1.278]],.022)
      }
    }
  }
  // Transom entrance and swing-out dogged hatch.
  for(const [m,R] of [[paint,1.46],[liner,1.38]] as const){
    const end=Math.asin(.5/R)
    for(const limits of [[PI*.75,PI-end],[PI+end,PI*1.25],[PI-end,PI+end]]){
      const [a,b]=limits
      span(m,R,a===PI-end?2.04:0,2.29,m===paint?a:b,m===paint?b:a)
    }
  }
  const hatchNode=new TransformNode('Pressure door',scene)
  hatchNode.parent=root;hatchNode.position.set(-.535,0,-1.43)
  const pane=new Joinery()
  pane.box(paint,.535,1.033,0,1.049,2.036,.087,.042)
  for(const side of [-1,1]){
    g.box(frame,side*.533,1.018,-1.347,.08,2.076,.163,.018)
    g.tube(alloy,[[side*.66,.694,-1.227],[side*.6,.748,-1.151],[side*.6,1.594,-1.151],[side*.66,1.648,-1.227]],.024,16)
    pane.box(frame,.535,1.03,side*.051,.923,1.927,.057,.026)
    pane.box(paint,.535,1.03,side*.073,.854,1.861,.048,.023)
    pane.tube(alloy,[[.535,1.095,side*.077],[.535,1.095,side*.161]],.083,32)
    for(const y of [.21,.37,.55,.724,1.38,1.55,1.731,1.912]){
      pane.tube(alloy,[[.535+side*.396,y,-.112],[.535+side*.396,y,.112]],.013,6)
    }
    for(const y of [.225,.356,1.77,1.902])pane.box(paint,.535,y,side*.101,.777,.043,.034,.017)
    for(const y of [.67,1.49])pane.tube(alloy,[[.133,y,.121],[.937,y,.121]],.022,12)
  }
  g.box(frame,0,2.093,-1.368,1.094,.121,.241,.026)
  g.box(gasket,0,2.036,-1.366,1.02,.039,.088,.009)
  g.box(frame,0,.004,-1.37,1.07,.042,.164,.012)
  for(const y of [.34,1.7])g.tube(alloy,[[-.535,y-.113,-1.43],[-.535,y+.113,-1.43]],.055,16)
  if(typeof document!=='undefined'){
    // The badge is fixed to the moving door, with a backing plate on the
    // opposite side. Its enamel picks up the same light as the coaming.
    const badge=make('Builder plate','ffffff',.52,.18,false)
    const tex=new DynamicTexture('Bell identification',{width:1024,height:256},scene,true)
    const ctx=tex.getContext() as CanvasRenderingContext2D
    ctx.fillStyle='#213136';ctx.fillRect(0,0,1024,256)
    ctx.fillStyle='#f7e5c9';ctx.font='bold 98px Arial';ctx.textAlign='center'
    ctx.fillText('D I V I N G   B E L L',515,115)
    ctx.fillRect(64,149,896,3)
    ctx.font='bold 44px Consolas,monospace';ctx.fillStyle='#ebbf75'
    ctx.fillText('ADRIFT     /     01     /     6000 M',512,217)
    tex.update();badge.albedoTexture=tex
    pane.box(bronze,.535,1.642,-.102,.698,.188,.018,.008)
    pane.display(badge,.535,1.642,-.112,.68,.17,0)
    for(const x of [.22,.85])for(const y of [1.579,1.705])
      pane.tube(alloy,[[x,y,-.11],[x,y,-.115]],.008,8)
  }
  pane.finish(hatchNode,'Hatch')
  const wheel=new TransformNode('Hatch lock',scene)
  wheel.parent=hatchNode;wheel.position.set(.535,1.095,0)
  for(const side of [-1,1]){
    const z=.17*side
    pane.ring(valve,0,0,z,.226,.021,'z',56)
    pane.tube(bronze,[[0,0,z-.025],[0,0,z+.025]],.052,16)
    for(let i=0;i<6;i++)pane.tube(valve,[[0,0,z],[.222*cos(i*tau/6),.222*sin(i*tau/6),z]],.011,10)
  }
  pane.finish(wheel,'Wheel')
  // Curved cylinder racks and supply pipes, overhead service loops.
  for(const side of [-1,1]){
    for(let i=0;i<2;i++){
      const x=(1.087-.181*i)*side,z=-.588-.264*i
      g.turn(i?liner:paint,x,0,z,[[0,.041],[.14,.041],[.149,.088],[.149,1.289],[.13,1.351],[.093,1.406],[.034,1.43],[.034,1.485],[0,1.485]])
      for(const y of [.14,.57,1.175,1.25])g.turn(y===1.25?alloy:frame,x,y,z,[[.145,0],[.156,.005],[.156,.04],[.145,.046]])
      g.tube(bronze,[[x,1.442,z],[x,1.53,z]],.044,6)
      g.tube(bronze,[[x,1.481,z],[x-side*.131,1.481,z]],.023,12)
      g.ring(valve,x,1.549,z,.064,.012)
      for(let j=0;j<3;j++)g.tube(valve,[[x,1.548,z],[x+.063*sin(j*tau/3),1.548,z+.063*cos(j*tau/3)]],.007,8)
      g.tube(gasket,[[x-side*.124,1.481,z],[x-side*.17,1.486,z],[x-side*.19,1.514,z],[x-side*.19,1.58,z],[x-side*.12,1.643,z],[x,1.72,z],[x,2.14,z],[x*.93,2.215,z*.93],[x*.82,2.305,z*.82],[x*.5,2.355,z*.5]],.016)
    }
    for(const i of [-1,0,1]){
      const a=side*(.775+.046*i)
      const line=(r:number,y:number):Point=>[sin(a)*r,y,cos(a)*r]
      g.tube(i===0?bronze:gasket,[line(1.31,0),line(1.31,2.143),line(1.27,2.259),line(1.11,2.344),line(.24,2.394)],i===0?.031:.024,14)
      for(const y of [.43,1.06,1.94])g.tube(alloy,[line(1.31,y),line(1.31,y+.034)],.035,12)
    }
    g.tube(alloy,[[side*.879,.718,1.073],[side*.783,.756,.867],[side*.766,.792,.826],[side*.766,1.772,.826],[side*.792,1.84,.928],[side*.861,1.885,1.09]],.024,14)
    for(const y of [.725,1.88])g.tube(frame,[[side*.827,y,1.025],[side*.878,y,1.086]],.047,14)
    for(const end of [-1,1]){
      const x=1.065*side,z=1.065*end
      g.tube(frame,[[x,-.176,z],[x,2.248,z],[x*.95,2.351,z*.95],[x*.76,2.458,z*.76],[x*.26,2.58,z*.26]],.052,16)
      for(const y of [.139,.722,1.76,2.19])g.tube(alloy,[[x,y,z],[x,y+.044,z]],.061,16)
    }
    const x=side*1.10
    g.tube(frame,[[x,2.234,.993],[x,2.177,1.181]],.137,28)
    g.tube(alloy,[[x,2.198,1.117],[x,2.174,1.196]],.141,28)
    g.tube(lamps,[[x,2.181,1.171],[x,2.171,1.207]],.118,32)
    // Caged task lights on either side, recessed below the roof.
    g.box(frame,side*.66,2.198,.754,.293,.083,.151,.04,0,side*.73)
    g.box(lit,side*.66,2.161,.754,.237,.046,.091,.022,0,side*.73)
    g.tube(frame,[[side*.66,2.219,.754],[side*.66,2.4,.754]],.036,16)
  }
  for(const y of [2.267,2.316])g.ring(frame,0,y,0,1.218,.025,'y',80)
  g.ring(bronze,0,2.336,0,.816,.018,'y',72)
  spin(frame,[.001,2.343],[.244,2.343],[.258,2.361],[.258,2.442])
  spin(lit,[.001,2.323],[.201,2.323],[.222,2.343])
  // Inclined instrument table. Metal switch guards flank the live readout.
  const angle=.745
  const table=(x:number,y:number,z:number):Point=>[x,.812+y*cos(angle)-z*sin(angle),1.082+y*sin(angle)+z*cos(angle)]
  g.box(frame,0,.354,1.087,.943,.683,.29,.047)
  g.box(frame,0,.812,1.082,1.176,.36,.143,.041,angle)
  g.box(gasket,...table(0,0,-.07),.771,.225,.047,.018,angle)
  g.display(screen,...table(0,0,-.098),.719,.18,angle)
  for(const s of [-1,1]){
    for(const i of [-1,1]){
      const x=s*(.472+i*.039),y=.039
      g.tube(alloy,[table(x,y,-.073),table(x,y,-.095)],.028,16)
      g.tube(gasket,[table(x,y,-.094),table(x,y,-.097)],.019,12)
      const pivot=new TransformNode('Toggle',scene)
      pivot.parent=root;pivot.position.set(...table(x,y,-.095));pivot.rotation.x=angle
      const metal=i===1?valve:alloy
      pane.tube(metal,[[0,0,.005],[0,0,-.057]],.0095,12)
      pane.tube(metal,[[0,0,-.036],[0,0,-.066]],.012,14)
      pane.finish(pivot,'Lever');switches.push(pivot)
      g.tube(gasket,[table(x,-.066,-.069),table(x,-.066,-.085)],.016,16)
      g.tube(s<0?hoistLed:i<0?floodLed:cabinLed,[table(x,-.066,-.083),table(x,-.066,-.09)],.011,16)
    }
    for(const x of [.397,.547]){
      g.tube(bronze,[table(s*x,-.011,-.068),table(s*x,-.011,-.131),table(s*x,.004,-.14),table(s*x,.088,-.14),table(s*x,.102,-.131),table(s*x,.102,-.068)],.006,8)
    }
    g.tube(bronze,[[s*.311,.089,.939],[s*.311,.511,.939],[s*.359,.628,.939]],.019)
    for(let i=0;i<5;i++)g.box(gasket,s*.122,.245+i*.049,.936,.216,.022,.031,.009)
    for(const i of [-1,1])g.tube(alloy,[table(s*.544,i*.129,-.07),table(s*.544,i*.129,-.08)],.01,6)
  }
  g.finish(root,'Diving bell')
  const parts=root.getChildMeshes()
  const light=(name:string,p:Point,c:string)=>{
    const lamp=new PointLight(name,new Vector3(...p),scene)
    lamp.parent=root;lamp.diffuse=rgb(c);lamp.specular=lamp.diffuse;lamp.radius=.118
    lamp.range=3.3;lamp.includedOnlyMeshes=parts.slice();lamp.renderPriority=4
    return lamp
  }
  const ceiling=light('Bell overhead',[0,2.185,-.119],'ffdaa0')
  const panel=light('Recorder light',[0,1.246,.791],'89deff')
  let brightness=1,aboard=false
  return (dt:number,time:number,depth:number,velocity:number,hatch:number,flood:boolean,cabin:boolean)=>{
    const player=scene.getTransformNodeByName('Foot position')
    if(player&&player.isDescendantOf(root)!==aboard){
      aboard=!aboard
      for(const l of [ceiling,panel])l.includedOnlyMeshes=aboard?parts.concat(player.getChildMeshes()):parts.slice()
    }
    brightness+=((cabin?1:0)-brightness)*(1-Math.exp(-12*dt))
    const moving=Math.abs(velocity)>.05
    // Port pair selects travel direction. Starboard pair controls the lights.
    const states=[velocity>.05,velocity<-.05,flood,cabin]
    for(let i=0;i<switches.length;i++){
      const lever=switches[i].rotation
      lever.x+=(angle+(states[i]?.54:-.54)-lever.x)*(1-Math.exp(-22*dt))
    }
    const pulse=moving?.7+.3*sin(time*10):0
    hoistLed.emissiveColor.set(1.94*pulse,.91*pulse,.16*pulse)
    floodLed.emissiveColor.set(flood?.14:0,flood?.94:0,flood?1.25:0)
    cabinLed.emissiveColor.set(.14*brightness,1.03*brightness,.64*brightness)
    ceiling.intensity=.046+brightness*3.26
    panel.intensity=.26+brightness*.26
    lit.emissiveColor.set(1.95*brightness,1.53*brightness,.86*brightness)
    lamps.emissiveColor.set(flood?2.8:0,flood?3:0,flood?3.2:0)
    wheel.rotation.z=-Math.min(1,hatch*5)*PI*.89
    const swing=Math.max(0,(hatch-.2)/.8)
    hatchNode.rotation.y=swing*swing*(3-2*swing)*1.685
    meter(time,depth,velocity,hatch,flood,cabin)
  }
}
