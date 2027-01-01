import {prepareFillets,wetScales} from './seafood'
import {
 Scene, TransformNode, MeshBuilder as M, Mesh, Vector3 as V, Color3 as C, PBRMaterial, StandardMaterial,
 ImportMeshAsync, Texture, DynamicTexture, Matrix, ParticleSystem, Color4, VertexData
} from '@babylonjs/core'
import '@babylonjs/loaders/glTF'
import {type Voyage, type Fishing, clamp, smooth, mix,recipe} from './voyage'
import {buildWater} from './water'

const PI=Math.PI, tau=2*PI
const v=(x:number,y:number,z:number)=>new V(x,y,z)
export type Task='free'|'helm'|'fish'|'meal'|'water'|'climb'|'jump'|'equip'|'touch'|'boardBell'|'leaveBell'
export type Gesture={action:string,phase:number,left?:V,right?:V}
export type ActivityProps=ReturnType<typeof activityProps>
function activityProps(scene:Scene){
  function mat(name:string,color:string,metal=0,rough=.44){
    const m=new PBRMaterial(name,scene);m.albedoColor=C.FromHexString(color).toLinearSpace()
    m.metallic=metal;m.roughness=rough;return m
  }
  const steel=mat('brushed steel','#c5cbcd',.85,.23),black=mat('nylon','#17252a',.14,.34)
  const brass=mat('brass','#b9974d',.74,.28), teak=mat('end grain','#be8456',0,.59)
  const enamel=mat('porcelain','#e8efee',.05,.19)
  function node(parent:TransformNode,name:string,x=0,y=0,z=0){
    const n=new TransformNode(name,scene);n.parent=parent;n.position.set(x,y,z);return n
  }
  function mount(m:Mesh,p:TransformNode,material:PBRMaterial,x:number,y:number,z:number) {
    m.parent=p;m.position.set(x,y,z);m.material=material;m.isPickable=false;m.receiveShadows=true
    return m
  }
  // Bake only rigid, opaque fittings that always move and hide together.
  // Copy the buffers before transforming them: the rack and held rod share geometry.
  function batch(root:TransformNode,...materials:PBRMaterial[]){
    const local=root.computeWorldMatrix(true).clone().invert()
    for(const material of materials){
      const parts=root.getChildMeshes(false,(m):m is Mesh=>m instanceof Mesh &&
        m.material===material&&!m.isVertexBufferUpdatable('position'))
      if(parts.length<2)continue
      const [first,...rest]=parts.map(m=>VertexData.ExtractFromMesh(m,false,true)
        .transform(m.computeWorldMatrix(true).multiply(local)))
      const mesh=mount(new Mesh(root.name+' / '+material.name,scene),root,material,0,0,0)
      first.merge(rest).applyToMesh(mesh)
      for(const part of parts)part.dispose()
    }
  }
  function box(p:TransformNode,m:PBRMaterial,x:number,y:number,z:number,w:number,h:number,d:number) {
    return mount(M.CreateBox(m.name,{width:w,height:h,depth:d},scene),p,m,x,y,z)
  }
  function cyl(p:TransformNode,m:PBRMaterial,x:number,y:number,z:number,d:number,h:number,top=d) {
    return mount(M.CreateCylinder(m.name,{diameterBottom:d,diameterTop:top,height:h,tessellation:40},scene),p,m,x,y,z)
  }
  function oval(p:TransformNode,m:PBRMaterial,x:number,y:number,z:number,w:number,h:number,d:number) {
    return mount(M.CreateSphere(m.name,{diameterX:w,diameterY:h,diameterZ:d,segments:12},scene),p,m,x,y,z)
  }
  function ring(p:TransformNode,m:PBRMaterial,x:number,y:number,z:number,d:number,t:number){
    return mount(M.CreateTorus(m.name,{diameter:d,thickness:t,tessellation:54},scene),p,m,x,y,z)
  }
  function between(p:TransformNode,m:PBRMaterial,path:V[],r:number){
    const mesh=M.CreateTube(m.name,{path,radius:r,tessellation:9,cap:3},scene)
    return mount(mesh,p,m,0,0,0)
  }
  function vessel(p:TransformNode,m:PBRMaterial,profile:number[][]){
    const path=profile.map(([x,y])=>v(x,y,0))
    return mount(M.CreateLathe(m.name,{shape:path,tessellation:64,sideOrientation:Mesh.DOUBLESIDE},scene),p,m,0,0,0)
  }
  return {mat,steel,black,brass,teak,enamel,node,mount,batch,box,cyl,oval,ring,between,vessel}
}
export async function buildActivities(scene:Scene,boat:TransformNode,body:TransformNode){
  const props=activityProps(scene)
  const {mat,steel,black,brass,teak,enamel,node,mount,batch,box,cyl,oval,ring,between,vessel}=props
  const butter=mat('butter','#ffdb79',0,.39),yellow=mat('lemon rind','#f2b518')
  const herb=mat('thyme','#577d27'),oil=mat('hot oil','#a78c37',.13,.1)
  oil.alpha=.48
  const [load,cuttingBoard,citrus,paringKnife]=await Promise.all([
    '/fish/ocean.glb','/galley/wooden_cutting_board/wooden_cutting_board.gltf',
    '/galley/lemon/lemon.gltf','/galley/fish_knife/fish_knife.gltf'
  ].map(url=>ImportMeshAsync(url,scene)))
  for(const asset of [cuttingBoard,citrus,paringKnife])for(const part of asset.meshes){
    part.isPickable=false
    part.receiveShadows=true
  }
  const catchRoot=node(boat,'Wild catch')
  load.meshes[0].parent=catchRoot
  for(const mesh of load.meshes){
    if(mesh.material instanceof PBRMaterial){
      mesh.material.roughness=.33;mesh.material.metallic=.15
      mesh.material.clearCoat.isEnabled=true;mesh.material.clearCoat.intensity=.46
      mesh.material.clearCoat.roughness=.20
      if(mesh instanceof Mesh) wetScales(scene,mesh,mesh.material)
    }
    mesh.isPickable=false
  }
  const fishManagers=load.meshes.flatMap(mesh=>mesh instanceof Mesh && mesh.morphTargetManager?[mesh.morphTargetManager]:[])
  // A set of independent fish circles the shade under the stern.
  const shoal=Array.from({length:4},(_,i)=>{
    const fish=catchRoot.clone('Pelagic '+i,boat)!
    fish.scaling.setAll(.65+.08*i)
    return fish
  })
  const rod=node(body,'Spinning rod',.205,1.16,.445)
  const spar=Array.from({length:25},(_,n)=>v(0,n*.081,0))
  const blank=mount(M.CreateTube('Carbon blank',{path:spar,tessellation:12,updatable:true,radiusFunction:n=>.011-.0087*n/24},scene),rod,black,0,0,0)
  cyl(rod,teak,0,-.08,0,.033,.43,.032)
  const guides:TransformNode[]=[]
  for(let i=0;i<6;i++){
    const guide=node(rod,'Ceramic line guide',0,spar[4+4*i].y,0)
    guides.push(guide)
    cyl(guide,brass,0,0,0,.023-i*.003,.017)
    ring(guide,steel,0,0,-.021+i*.002,.035-i*.004,.003)
  }
  cyl(rod,black,0,-.035,-.038,.02,.084).rotation.x=PI/2
  cyl(rod,steel,0,-.04,-.082,.067,.1)
  cyl(rod,brass,0,-.025,-.082,.07,.05)
  const crank=node(rod,'Reel handle',-.045,-.05,-.082)
  cyl(crank,steel,0,0,0,.011,.092).rotation.z=PI/2
  box(crank,steel,0,.032,0,.008,.075,.012)
  cyl(crank,black,-.025,.065,0,.017,.051).rotation.z=PI/2
  const rack=rod.clone('Rod in deck holder',boat)!
  rack.position.set(-1.64,2.29,-10.59);rack.rotation.set(-.24,.06,.06)
  batch(rack,steel,brass,black)
  batch(crank,steel)
  cyl(boat,steel,-1.64,1.991,-10.53,.062,.29).rotation.x=-.24
  const flexTip=v(0,0,0)
  let winding=0
  function bend(curve:number){
    for(let n=1;n<spar.length;n++){
      const a=curve*(n/24)**1.6
      spar[n].set(0,spar[n-1].y+.081*Math.cos(a),spar[n-1].z+.081*Math.sin(a))
      if(n%4===0){
        const guide=guides[n/4-1];guide.position.copyFrom(spar[n]);guide.rotation.x=a
      }
    }
    flexTip.copyFrom(spar[24])
    M.CreateTube('Carbon blank',{path:spar,radiusFunction:n=>.011-.0087*n/24,instance:blank},scene)
  }
  const line=M.CreateLines('Monofilament',{points:Array.from({length:26},()=>V.Zero()),updatable:true},scene)
  line.color=C.FromHexString('#e3ebd7');line.alpha=.68;line.alwaysSelectAsActiveMesh=true
  const float=node(boat,'Float')
  const signal=mat('Float tip','#fc5013',0,.24)
  signal.emissiveColor=new C(.56,.054,.004)
  cyl(float,signal,0,.117,0,.061,.181,.035)
  oval(float,enamel,0,.028,0,.075,.13,.075)
  ring(float,black,0,.102,0,.053,.006)
  const rings=[0,1,2].map(()=>ring(boat,mat('Surface ripple','#d5efff',.14,.19),0,0,0,1,.020))
  for(const m of rings){m.material!.alpha=.45;m.receiveShadows=false}
  const net=node(body,'Landing net')
  ring(net,steel,0,0,.31,.52,.013)
  between(net,teak,[v(0,0,-.56),v(0,0,.05)],.018)
  for(let i=0;i<12;i++){
    const a=i*PI/12, end=v(.26*Math.cos(a),0,.26*Math.sin(a))
    between(net,black,[v(end.x,0,.31+end.z),v(0,-.24,.31),v(-end.x,0,.31-end.z)],.0014)
  }
  for(let j=1;j<6;j++)ring(net,black,0,-.24+j*.04,.31,j*.087,.002)
  batch(net,black)

  // Galley local +Z points toward the port window. Moving tools share this space.
  const bench=node(boat,'Galley work surface',-1.05,2.35,-.18)
  bench.rotation.y=-PI/2
  const board=node(bench,'Knife-marked board',0,.001,.725)
  cuttingBoard.meshes[0].parent=board
  board.scaling.set(1.49,.94,1.55)
  const wood=new DynamicTexture('edge-grain',{width:768,height:512},scene)
  const wc=wood.getContext()
  for(let i=0;i<512;i++){
    const q=12*Math.sin(i*.039)+Math.random()*23
    wc.fillStyle='rgb('+(161+q)+','+(110+q)+','+(67+q)+')';wc.fillRect(0,i,768,1)
    for(let j=0;j<4;j++){wc.fillStyle='rgba(47,26,12,.07)';wc.fillRect(Math.random()*768,i,120,1)}
  }
  wood.update();teak.albedoTexture=wood;teak.albedoColor=C.White()
  const wok=node(bench,'Saute pan',1.21,.016,.736)
  vessel(wok,steel,[[0,0],[.13,0],[.15,.009],[.177,.059],[.173,.063],[.149,.018],[.129,.011],[0,.011]])
  cyl(wok,black,0,.012,0,.284,.006)
  ring(wok,steel,0,.061,0,.351,.006)
  between(wok,steel,[v(.105,.02,-.124),v(.155,.062,-.17),v(.27,.108,-.3)],.012)
  between(wok,black,[v(.17,.068,-.188),v(.27,.108,-.3)],.018)
  batch(wok,steel,black)
  const sheen=cyl(wok,oil,0,.016,0,.28,.001)
  const pat=box(wok,butter,.084,.036,-.036,.043,.035,.039)
  const thyme=node(wok,'Fresh thyme')
  for(let i=0;i<14;i++){
    const a=i*2.4
    oval(thyme,herb,.115*Math.sin(a),.034,.115*Math.cos(a),.008,.004,.025).rotation.y=a
  }
  batch(thyme,herb)
  const dish=node(bench,'Supper')
  vessel(dish,enamel,[[0,0],[.098,0],[.145,.019],[.161,.027],[.16,.033],[.134,.026],[.092,.012],[0,.012]])
  ring(dish,mat('glaze','#28515b'),0,.031,0,.31,.002)
  ring(dish,brass,0,.0324,0,.318,.001)
  const finished=node(dish,'Lemon butter sauce')
  const sauce=mat('Brown butter','#cb7a22',0,.18)
  sauce.alpha=.87
  for(let n=0;n<20;n++){
    const a=n*2.4,r=.089+.032*Math.abs(Math.sin(n*1.6)),size=.002+.011*(n%5)/5
    oval(finished,sauce,r*Math.cos(a),.014+.37*(r-.09),r*Math.sin(a),size,.002,size*.86)
  }
  oval(finished,sauce,0,.014,.001,.228,.005,.195)
  const lemon=node(bench,'Lemon',.162,.079,.717)
  const rind=node(lemon,'Citrus skin')
  rind.rotation.z=PI/2
  rind.scaling.setAll(1.09)
  citrus.meshes[0].parent=rind
  const pulp=mat('Citrus flesh','#f7bd2e',0,.22)
  const pith=mat('Citrus pith','#fff2bd')
  const slices=[0,1,2].map(i=>{
    const piece=node(bench,'Lemon wheel '+i)
    cyl(piece,yellow,0,0,0,.069,.01)
    cyl(piece,pith,0,.0051,0,.063,.001)
    cyl(piece,pulp,0,.0057,0,.058,.001)
    for(let k=0;k<5;k++)box(piece,pith,0,.0063,0,.00075,.0006,.059).rotation.y=(k+.13*Math.sin(k))*PI/5
    oval(piece,pith,0,.0063,0,.006,.002,.006)
    batch(piece,pith)
    return piece
  })
  const garnish=node(dish,'Fresh thyme sprigs')
  for(let j=0;j<3;j++){
    const sprig=node(garnish,'Sprig',(j-1)*.026,.047,(j-1)*.022)
    sprig.rotation.y=(j-1)*.56+.82
    between(sprig,herb,[v(.003,0,-.05),v(-.004,.002,0),v(.003,0,.051)],.0009)
    for(let h=0;h<10;h++){
      const side=h%2?1:-1
      const leaf=oval(sprig,herb,side*.005-.002,.004,.009*h-.032,.009,.004,.019)
      leaf.rotation.set(-.24,side*.7,.2*side)
    }
  }
  batch(garnish,herb)
  const {meat,fillets,sear}=prepareFillets(scene,bench)
  const tool=node(bench,'Galley utensil')
  const knife=node(tool,'Chef knife')
  const gutting=node(tool,'Detail knife',0,0,.068)
  gutting.rotation.x=PI/2
  gutting.scaling.set(1.25,1.24,1.21)
  paringKnife.meshes[0].parent=gutting
  const bladeSteel=mat('Satin knife steel','#e5e9e8',.58,.29)
  const bolster=mat('Knife bolster','#a3abac',.82,.18)
  between(knife,black,[v(0,-.004,-.074),v(0,0,-.051),v(0,0,.042),v(0,.002,.059)],.016)
  between(knife,bolster,[v(0,0,.051),v(0,0,.067)],.017)
  for(let i=0;i<3;i++)cyl(knife,steel,0,0,-.047+i*.038,.005,.033).rotation.z=PI/2
  const spine=[v(0,.015,.064),v(0,.015,.17),v(0,.013,.236),v(0,.008,.281)]
  const edge=[v(0,-.043,.064),v(0,-.042,.17),v(0,-.029,.236),v(0,.008,.281)]
  const bevel=edge.map((p,i)=>V.Lerp(p,spine[i],.13))
  for(const [a,b,m] of [[spine,bevel,bladeSteel],[bevel,edge,bolster]] as const){
    const blade=M.CreateRibbon('Ground blade',{pathArray:[a,b],sideOrientation:Mesh.DOUBLESIDE},scene)
    mount(blade,knife,m,0,0,0)
  }
  between(knife,steel,spine,.0014)
  const tweezers=node(tool,'Pin bone tweezers')
  for(const s of [-1,1])between(tweezers,steel,[v(0,0,-.055),v(s*.009,0,.01),v(.003*s,-.008,.085)],.0026)
  const spoon=node(tool,'Spoon')
  cyl(spoon,steel,0,0,0,.011,.233).rotation.x=PI/2
  oval(spoon,steel,0,0,.144,.058,.014,.086)
  const fork=node(tool,'Table fork')
  between(fork,bladeSteel,[v(0,-.005,-.079),v(0,0,-.043),v(0,.003,.038),v(0,0,.074)],.0075)
  oval(fork,bladeSteel,0,0,.078,.029,.006,.026)
  for(let n=0;n<4;n++){
    const x=(n-1.5)*.0073
    between(fork,bladeSteel,[v(x,0,.079),v(x,-.003,.1),v(x,.001,.133)],.0017)
  }
  const morsel=node(fork,'Forkful',0,.003,.116)
  for(let n=0;n<4;n++)oval(morsel,meat,(n-1.5)*.008,.002*Math.cos(n),0,.017,.019,.031).rotation.y=.24
  const spatula=node(tool,'Fish slice')
  cyl(spatula,black,0,0,0,.021,.131).rotation.x=PI/2
  between(spatula,steel,[v(0,0,.04),v(0,-.038,.134),v(0,-.04,.198)],.006)
  for(let i=-3;i<=3;i++)box(spatula,steel,.011*i,-.04,.16,.008,.003,.11)
  box(spatula,steel,0,-.04,.21,.074,.003,.012)
  const pour=node(tool,'Oil cruet')
  cyl(pour,mat('Olive glass','#4c561b',.06,.18),0,0,0,.062,.156,.054)
  cyl(pour,brass,0,.093,0,.04,.031,.018);cyl(pour,steel,0,.124,0,.012,.034,.008)
  const shaker=node(tool,'Salt mill')
  vessel(shaker,teak,[[0,-.066],[.024,-.066],[.027,-.061],[.023,-.048],[.017,-.018],[.025,.033],[.024,.04],[0,.04]])
  cyl(shaker,steel,0,.045,0,.048,.01)
  oval(shaker,teak,0,.06,0,.053,.037,.053)
  batch(knife,steel)
  batch(tweezers,steel)
  batch(spoon,steel)
  batch(fork,bladeSteel)
  batch(morsel,meat)
  batch(spatula,steel)
  batch(shaker,teak)
  const salt=node(bench,'Sea salt')
  const grains=Array.from({length:18},()=>box(salt,pith,0,0,0,.002,.003,.002))
  const kitchenCloth=box(tool,enamel,0,0,0,.133,.028,.134)
  const water=mat('flowing water','#bbdcec',.14,.11);water.alpha=.57
  const stream=cyl(bench,water,-1.27,-.007,.788,.016,.45,.021)
  const liquid=cyl(bench,oil,0,0,0,.004,1,.006)
  const haze=new DynamicTexture('vapour',64,scene)
  const gc=haze.getContext()
  for(let n=30;n>0;n--){gc.fillStyle='rgba(255,255,255,.033)';gc.beginPath();gc.arc(32,32,n,0,tau);gc.fill()}
  haze.hasAlpha=true;haze.update()
  const steam=new ParticleSystem('steam',70,scene)
  steam.particleTexture=haze;steam.emitter=sheen;steam.minEmitBox=v(-.09,0,-.09);steam.maxEmitBox=v(.09,0,.09)
  steam.color1=new Color4(1,1,1,.16);steam.color2=new Color4(.88,.89,1,.11);steam.colorDead=new Color4(1,1,1,0)
  steam.minSize=.064;steam.maxSize=.19;steam.minLifeTime=.45;steam.maxLifeTime=1.2
  steam.direction1=v(-.07,.24,0);steam.direction2=v(.038,.55,.04)
  steam.blendMode=ParticleSystem.BLENDMODE_STANDARD;steam.updateSpeed=.016;steam.emitRate=0;steam.start()

  const film=new DynamicTexture('Butter bubbles',64,scene)
  const fb=film.getContext()
  for(let i=0;i<17;i++){
    fb.beginPath();fb.arc(32,32,28-i,0,tau)
    fb.strokeStyle='rgba(255,240,191,'+(.71/(i+1))+')';fb.lineWidth=1.4;fb.stroke()
  }
  fb.fillStyle='rgba(255,251,221,.88)'
  fb.beginPath();fb.arc(19,18,5,0,tau);fb.fill()
  film.hasAlpha=true;film.update()
  const foam=new ParticleSystem('Bubbling butter',230,scene)
  foam.particleTexture=film;foam.emitter=sheen
  foam.minEmitBox=v(-.103,.001,-.09);foam.maxEmitBox=v(.103,.004,.09)
  foam.direction1=v(-.025,0,-.028);foam.direction2=v(.031,.002,.022)
  foam.color1=new Color4(.94,.76,.43,.64);foam.color2=new Color4(.86,.65,.37,.44)
  foam.colorDead=new Color4(.71,.52,.25,0)
  foam.minSize=.0024;foam.maxSize=.011;foam.minLifeTime=.12;foam.maxLifeTime=.56
  // Particle size gradients use metres, including the peak of the curve.
  foam.addSizeGradient(0,.0004,.001);foam.addSizeGradient(.82,.003,.011);foam.addSizeGradient(1,.0002)
  foam.blendMode=ParticleSystem.BLENDMODE_STANDARD;foam.updateSpeed=.016;foam.emitRate=0;foam.start()
  const inverse=Matrix.Identity()
  function toBody(n:TransformNode,local=V.Zero()){
    n.computeWorldMatrix(true)
    return V.TransformCoordinates(V.TransformCoordinates(local,n.getWorldMatrix()),inverse)
  }
  const updateWater=buildWater(props,body,bench,toBody)
  return function update(s:Voyage,task:Task,f:Fishing,progress:number,held:boolean,t:number,waterHeight:(x:number,z:number)=>number):Gesture{
    body.computeWorldMatrix(true).invertToRef(inverse)
    const k=s.kitchen,i=k.step
    const active=task==='meal',fishing=task==='fish',step=recipe[i][2]
    const p=active?progress:0,loop=Math.sin(p*PI*6),lift=Math.sin(PI*p)
    const boatWater=(x:number,z:number)=>{
      const point=V.TransformCoordinates(v(x,0,z),boat.getWorldMatrix())
      return waterHeight(point.x,point.z)-point.y
    }
    const fishMoving=fishing&&(f.state==='fight'||f.state==='land'||f.state==='bite')
    for(let n=0;n<shoal.length;n++){
      const a=t*.19+n*1.46
      const fish=shoal[n];fish.setEnabled(s.swim||s.player.z< -6||Math.abs(s.player.x)>2.35||fishing)
      fish.position.set(5*Math.cos(a),-3.7+Math.sin(a*1.37)*.6-n*.82,-11+6*Math.sin(a))
      fish.rotation.y=a-PI/2
    }
    for(const manager of fishManagers){
      if(manager.numTargets>=3){
        manager.getTarget(0).influence=(fishMoving?.84:s.swim?.46:0)*Math.sin(t*(fishMoving?18:6))
        manager.getTarget(1).influence=.5+.49*Math.sin(t*3)
        manager.getTarget(2).influence=.5+.49*Math.cos(t*4)
      }
    }
    rod.setEnabled(fishing);rack.setEnabled(!fishing);line.setEnabled(fishing&&f.state!=='ready')
    float.setEnabled(line.isEnabled()&&!fishMoving)
    for(const m of rings)m.setEnabled(fishing&&f.state==='waiting'&&f.phase<1.6)
    net.setEnabled(fishing&&f.state==='land')
    catchRoot.setEnabled(fishMoving||(!k.stored&&i>0&&i<5))
    let gesture:Gesture={action:'idle',phase:0}
    if(fishing){
      const cast=f.state==='casting',landing=f.state==='land',l=landing?smooth(f.phase/2.55):0
      const draw=f.state==='ready'?f.charge:cast?f.charge*(1-smooth(f.phase*3.2)):0
      const flex=cast?Math.sin(Math.PI*smooth(f.phase*2.6)):0
      rod.position.set(.205+.098*draw,1.16+.21*draw+.11*flex,.445-.18*draw+.092*flex)
      rod.rotation.x=f.state==='ready'?.58-draw*1.06:cast?mix(.58-f.charge*1.06,1.26,smooth(f.phase*3.2))+.157*flex:1.25-.42*f.tension+.08*Math.sin(t*3)-l
      rod.rotation.y=f.aim*.4
      rod.rotation.z=-.16-.08*draw+l*.36
      const strain=f.state==='fight'?f.tension*.82+(f.pulling?.21:0):f.state==='bite'?.23+.2*Math.sin(t*18):0
      bend(.044+strain+(cast?.42*Math.sin(f.phase*17)*Math.exp(-f.phase*3):0))
      if(f.state==='fight'&&held)winding=(winding+Math.min(.06,scene.getEngine().getDeltaTime()/1000)*11)%tau
      crank.rotation.x=winding
      const x=-1.37-Math.sin(f.aim-.115)*f.distance+Math.sin(t*2.9)*f.tension*.88
      const z=-12.42-Math.cos(f.aim-.115)*f.distance
      const flight=clamp(f.phase/.94)
      const y=boatWater(x,z)+(cast?(1-flight)*(2.9+flight*6.9):f.state==='bite'?-.13+.09*Math.sin(t*22):.04)
      float.position.set(x,y,z)
      float.rotation.z=.13*Math.sin(t*4)+flex*.61
      if(f.state==='waiting'&&f.phase<1.6)rings.forEach((m,i)=>{
        const age=clamp((f.phase-i*.17)/1.26)
        m.position.set(x,y-.004,z)
        m.rotation.set(Math.atan((boatWater(x,z-.2)-boatWater(x,z+.2))/.4),0,Math.atan((boatWater(x+.2,z)-boatWater(x-.2,z))/.4))
        const radius=.14+1.4*age
        m.scaling.set(radius,.54,radius)
        m.material!.alpha=age===0?0:.72*(1-age)**2
      })
      net.position.set(-.17,.84-(1-l)*1.48,.35+(1-l)*1.22)
      rod.computeWorldMatrix(true)
      const tip=V.TransformCoordinates(flexTip,rod.getWorldMatrix())
      if(fishMoving){
        catchRoot.parent=boat;catchRoot.position.set(mix(x,-1.13,l),mix(y-.145,2.27,l),mix(z,-10.86,l))
        catchRoot.rotation.set(0,.26*Math.cos(t*10),.14*Math.sin(t*19))
      }
      const hook=V.TransformCoordinates(fishMoving?catchRoot.position:float.position,boat.getWorldMatrix())
      if(line.isEnabled())M.CreateLines('line',{points:Array.from({length:26},(_,n)=>{
        const q=n/25,r=V.Lerp(tip,hook,q);r.y-=Math.sin(q*PI)*(1-f.tension)*.29;return r
      }),instance:line})
      gesture={action:'fish',phase:t*1.6%1,right:toBody(rod),left:landing?toBody(net,v(0,0,-.32)):toBody(crank,v(-.025,.065,0))}
    }else if(i>=1&&i<5&&!k.stored){
      if(i===1&&!active){
        const height=1.16+.005*Math.sin(t*2)
        catchRoot.parent=body;catchRoot.position.set(-.005,height,.405);catchRoot.rotation.set(4.11,-.035,.012)
        gesture={action:'carry',phase:0,left:v(-.13,height-.048,.404),right:v(.144,height-.038,.415)}
      }else{
        catchRoot.parent=bench
        catchRoot.position.set(i===1?-1.27+.104*loop:0,i===1?.067:.083,i===1?.74:.696)
        catchRoot.rotation.set(i===1?4+.62*Math.cos(p*6*PI):4,i===1?0:-.078,0)
        if(i===4&&p>.89)catchRoot.setEnabled(false)
      }
    }
    const onPan=i>=12&&i<17
    wok.setEnabled(i>9||i===9&&active)
    wok.position.y=.016+(i===9?(1-p)*.22:0)
    pat.setEnabled(i>=13&&i<17)
    pat.position.set(.082,.047+(i===13?.17*(1-smooth(p*1.65)):0),-.019)
    pat.scaling.setAll(Math.max(.04,1-k.back*1.24))
    thyme.setEnabled(i>13&&i<17||i===13&&p>.49)
    thyme.position.y=i===13?.1*(1-smooth((p-.49)*2)):0
    sheen.setEnabled(i>10||i===10&&p>.09)
    sheen.scaling.setAll(i===10?smooth(p):1)
    dish.setEnabled(i===17||i===16&&active)
    dish.parent=i===17?boat:bench
    if(i===17)dish.position.set(1.577,2.217,-.35)
    else dish.position.set(.902,.01,.546)
    dish.rotation.y=i===17?PI/2:0
    finished.setEnabled(i===17||i===16&&p>.26)
    garnish.setEnabled((i===17&&p<.81)||i===16&&p>.79)
    garnish.position.y=i===16?.14*(1-smooth((p-.79)*5)):-.015*smooth((p-.5)*4)
    lemon.setEnabled(i>=8&&i<=15)
    lemon.scaling.x=i===15?1-.72*p:1
    lemon.position.x=i===15?.162-.035*p:.162
    slices.forEach((slice,n)=>{
      const ready=i===17||i===16&&p>.63
      slice.setEnabled(i===15&&p*3>n+.69||i>=16)
      slice.parent=ready?dish:bench
      if(ready){
        const hold=i===16&&n===0?1-smooth((p-.827)/.157):0
        const squeeze=i===16&&n===0?Math.sin(PI*smooth((p-.65)/.19)):0
        slice.position.set(.091-n*.028+hold*.065,.027+n*.005+hold*.2,.079+n*.008-.079*hold)
        slice.rotation.set(hold*1.29,.28*n,.21)
        slice.scaling.y=1-.52*squeeze
      }else{
        slice.position.set(.236+n*.018,.048+n*.005,.713)
        slice.rotation.set(.08,0,.32)
        slice.scaling.y=1
      }
    })
    foam.emitRate=onPan?clamp((k.temperature-96)/80)*(i>=13?485:154):0
    steam.emitRate=onPan?clamp((k.temperature-86)/110)*36:0
    sear(i===17?1:k.front,i===17?1:k.back,k.burn)
    const bites=Math.min(4,Math.floor(p*4+.28))
    fillets.forEach((m,n)=>{
      const eaten=i===17?clamp((bites-n*2)*.5):0
      const fillet=i===4?smooth((p-.64-.2*n)/.15):1
      m.setEnabled((i>=5||i===4&&fillet>0)&&eaten<1)
      m.parent=i===17?dish:bench
      const side=n-.5
      const turn=i===12?clamp(p*2-n):0
      const plate=i===16?smooth((p-.27*n)*3.2):0
      m.position.set(i===17?.027*side-.088*eaten:onPan?1.21:0,
        i===17?.029+n*.005:onPan?.052:.06,(i===17?-.009:onPan?.736:.712)+side*(i===17?.079:.098))
      if(i===4){m.position.z=.696+fillet*side*.105;m.position.y+=.061*(1-fillet)}
      if(i===11){m.position.x=1.21*smooth(p);m.position.y+=lift*.19}
      if(i===16){
        m.position.x-=.308*plate;m.position.z-=.19*plate
        m.position.y+=Math.sin(PI*plate)*.118-.013*plate
      }
      m.rotation.set(i===12?smooth(turn)*PI:i>12?PI:0,i===17?-.24+side*.28:.04*side,i===17?.054*side:0)
      if(i===12)m.position.y+=Math.sin(turn*PI)*.106
      m.scaling.setAll(i===17?.82:onPan?.91:.99)
      m.scaling.x*=(1-eaten)*fillet
      if(i===17)m.scaling.x*=.88
    })
    stream.setEnabled(i===1&&active&&held)
    const cutting=[2,3,4,15].includes(i)
    tool.setEnabled(active&&[2,3,4,5,6,8,10,12,14,15,16,17].includes(i)&&!(i===16&&p>.63))
    knife.setEnabled(cutting&&i!==3);gutting.setEnabled(i===3);spoon.setEnabled(i===14);fork.setEnabled(i===17)
    spatula.setEnabled([12,16].includes(i));pour.setEnabled(i===10);kitchenCloth.setEnabled(i===6)
    shaker.setEnabled(i===8);tweezers.setEnabled(i===5)
    salt.setEnabled(active&&i===8&&p>.02&&p<.98)
    liquid.setEnabled(active&&(i===10&&p>.1&&p<.91||i===16&&p>.69&&p<.91))
    if(active){
      // Position the contact point first. A grip follows the handle as the
      // blade rotates, the spatula lifts and the fork approaches the mouth.
      tool.parent=i===17?body:bench
      const place=(at:V,tip:V,pitch:number,yaw:number,roll=0)=>{
        tool.rotation.set(pitch,yaw,roll)
        tool.position.copyFrom(at.subtract(V.TransformNormal(tip,Matrix.RotationYawPitchRoll(yaw,pitch,roll))))
      }
      const drip=(start:V,end:number)=>{
        liquid.position.copyFrom(start);liquid.position.y=(start.y+end)/2
        liquid.scaling.y=Math.max(.001,start.y-end)
      }
      const stroke=.5+.5*Math.cos(p*PI*6)
      let left=v(-.182,1.052,.513),right=v(.153+.05*loop,1.07+.15*lift,.493)
      if(i===1){
        left=v(-.134+.101*loop,.99,.606);right=v(.133+.101*loop,.99,.606)
      }else if(cutting){
        const citrus=i===15
        const x=citrus?.182-.068*p:i===2?.122-.222*(1-stroke):-.11+.245*p+.019*loop
        const y=citrus?.041+stroke*.096:i===2?.126+.024*stroke:.089+.027*stroke
        const z=citrus?.717:i===3?.662:.693+.018*loop
        place(v(x,y,z),v(0,-.042,.213),.16+.078*loop,citrus?-.31:-.775-.083*loop,
          citrus?-.25:i===4?-1.04:-.65)
        left=citrus?v(.053,1.024,.556):v(-.169,1.053,.595)
      }else if(i===5){
        place(v(-.084+.16*p,.08+.064*stroke,.658),v(0,-.008,.085),.53,-.41)
      }else if(i===6){
        place(v(.105*loop,.095+.015*stroke,.662+.072*p),V.Zero(),0,-.1)
      }else if(i===8){
        place(v(.1*loop,.258+.013*stroke,.606),V.Zero(),.25,-.1,.28*loop)
        grains.forEach((grain,n)=>{
          const r=(p*7+n*.619)%1
          grain.position.set(tool.position.x+.045*r*Math.cos(n),.193-.108*r*r,.614+.13*r*(1+Math.sin(n))*.75)
          grain.rotation.set(r*6,n,n*.36)
        })
      }else if(i===9){
        right=toBody(wok,v(.222,.084,-.236))
      }else if(i===10){
        const spout=v(1.21+.061*loop,.156+.03*stroke,.711)
        place(spout,v(0,.141,0),2.03+.38*lift,-.67)
        liquid.scaling.x=liquid.scaling.z=1
        drip(spout,.032)
      }else if(i===11){
        left=v(-.118,1.08+.11*lift,.501);right=v(.114,1.073+.12*lift,.498)
      }else if(i===12||i===16){
        const n=p<(i===12?.5:.27)?0:1
        const u=i===12?clamp(p*2-n):clamp((p-.27*n)*3.2)
        const tip=fillets[n].position.clone();tip.y-=.022
        place(tip,v(0,-.04,.182),.212,-.64,i===12?-.96*Math.sin(PI*u):0)
        if(i===16&&p>.63){
          right=toBody(slices[0],v(.004,-.014,-.017))
          drip(slices[0].position.add(dish.position),.059)
          liquid.scaling.x=liquid.scaling.z=.46
        }else liquid.scaling.x=liquid.scaling.z=1
        if(i===16)left=v(-.37,1.03,.391)
      }else if(i===13){
        right=toBody(pat,v(.015,.05,-.053))
      }else if(i===14){
        place(v(1.21+.077*loop,.05+.106*(1-stroke),.71+.044*Math.cos(PI*p*6)),v(0,0,.144),.3,-.46,.6*loop)
      }else if(i===17){
        const n=Math.min(3,Math.floor(p*4)),u=p*4-n
        const bite=smooth((u-.16)/.52)*(1-smooth((u-.75)/.25))
        const start=toBody(dish,v(n%2?-.053:.028,.052,n<2?-.052:.036))
        const tip=V.Lerp(start,v(.008,1.538,.06),bite)
        tip.y+=.062*(1-smooth(u*7))+.041*Math.sin(PI*bite)
        place(tip,v(0,0,.122),.43-.65*bite,-.77-1.72*bite,.12*Math.sin(u*PI))
        morsel.setEnabled(u>.15&&u<.72)
        left=v(-.202,1.043,.461)
      }
      gesture={action:i===17?'eat':i===1?'carry':cutting?'cut':'cook',
        phase:p,left,right:tool.isEnabled()?toBody(tool):right}
    }
    return updateWater(s,task,progress,held,t,boatWater) ?? gesture
  }
}
