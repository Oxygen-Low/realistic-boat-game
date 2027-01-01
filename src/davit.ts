import { MeshBuilder, Quaternion, Scene, TransformNode, Vector3 as V } from '@babylonjs/core'
import { Joinery, tau, type Point } from './yachtGeometry'
import { bellDock } from './yachtWalk'
import { smooth } from './voyage'

// The deck, the transfer bridge and the pulley share a single docking pose.
// Below the first few metres of swell, the suspended chamber hangs plumb.
export function buildDavit(scene:Scene,boat:TransformNode,bell:TransformNode){
  const g=new Joinery()
  const material=(name:string)=>scene.getMaterialByName(name)!
  const paint=material('Ivory gelcoat'),rim=material('Satin steel'),steel=material('Polished stainless')
  const cable=material('Gasket'),orange=material('Rescue orange')
  const {x,y,z,yaw}=bellDock
  const px=-2.44,pz=-10.34
  g.turn(paint,px,1.43,pz,[[.34,0],[.34,.095],[.31,.12],[.222,.16],[.17,.76],[.19,.79],[.19,.9],[.001,.9]])
  for(let i=0;i<10;i++){
    const a=i*tau/10
    g.turn(rim,px+.284*Math.cos(a),1.526,pz+.284*Math.sin(a),[[.028,0],[.028,.049],[.001,.05]],6)
  }
  for(const h of [1.64,2.18,2.28])g.ring(steel,px,h,pz,h<2?.218:.184,.014,'y')
  for(const side of [-1,1]){
    const foot:Point=[px,2.24,pz+side*.119],elbow:Point=[-2.62,3.62,-10.5+side*.126],tip:Point=[x+.073,4.08,z+side*.103]
    g.tube(paint,[foot,elbow,tip],.088,16)
    g.tube(steel,[[px,2.59,foot[2]],[-3.89,3.923,z+.217+side*.115]],.047,16)
    g.tube(rim,[[px,2.59,foot[2]],[-3.29,3.36,-10.98+side*.115]],.072,16)
    g.box(paint,...tip,.317,.455,.053,.025,0,0,.18)
    // Hydraulic hoses turn around the bearing and run up the inboard spar.
    const hoseZ=foot[2]+side*.081
    g.tube(cable,[[px,2.31,foot[2]],[px+.04,2.37,hoseZ],[px+.043,2.53,hoseZ],
      [px-.09,3.48,hoseZ-.12],[-2.565,3.57,elbow[2]+side*.08],[-2.615,3.62,elbow[2]]],.014)
    for(const h of [2.48,3.42]){
      const f=(h-2.24)/1.38
      g.ring(rim,px-.18*f,h,foot[2]-.16*f,.091,.013,'y')
    }
  }
  const pulleyX=x+.159
  g.tube(rim,[[pulleyX,4.05,z-.17],[pulleyX,4.05,z+.17]],.049,20)
  for(const s of [-1,1])g.ring(steel,pulleyX,4.05,z+s*.036,.159,.027,'z')
  g.tube(rim,[[-2.57,3.60,-10.675],[-2.57,3.60,-10.325]],.064,20)
  for(const s of [-1,1])g.ring(steel,-2.57,3.60,-10.5+s*.034,.146,.026,'z')
  g.tube(cable,[[px+.20,2.88,pz],[-2.42,3.61,-10.5],[-2.44,3.672,-10.5],[-2.51,3.735,-10.5],
    [-2.59,3.75,-10.50],[pulleyX,4.209,z],[x+.047,4.163,z],[x,4.05,z]],.019)
  const drum=new TransformNode('Hoist drum',scene)
  drum.parent=boat;drum.position.set(px,2.88,pz)
  g.tube(steel,[[px,2.88,pz-.25],[px,2.88,pz+.25]],.074,24)
  g.finish(boat,'Bell davit')
  for(let i=-6;i<=6;i++)g.ring(cable,0,0,i*.024,.186,.015,'z',32)
  for(const s of [-1,1]){
    g.tube(orange,[[0,0,s*.165],[0,0,s*.197]],.232,36)
    g.ring(steel,0,0,s*.201,.199,.009,'z')
    for(let i=0;i<6;i++){
      const a=tau*i/6,b=.135*Math.cos(a),c=.135*Math.sin(a)
      g.tube(rim,[[b,c,s*.195],[b,c,s*.213]],.016,6)
    }
  }
  g.finish(drum,'Capstan')
  const bridge=new TransformNode('Sliding threshold',scene)
  bridge.parent=boat;bridge.position.set(-2.73,y,z)
  g.box(rim,-.26,-.05,0,.57,.083,.92,.022)
  for(let i=1;i<10;i++)g.box(cable,-i*.054,-.007,0,.024,.017,.81,.007)
  for(const s of [-1,1])g.box(orange,-.26,-.002,s*.436,.57,.024,.045,.007)
  g.finish(bridge,'Tread plate')

  const line=MeshBuilder.CreateCylinder('Lift cable',{diameter:.038,height:1,tessellation:12},scene)
  line.material=cable;line.isPickable=false;line.rotationQuaternion=Quaternion.Identity()
  const anchor=new V(x,4.05,z),socket=new V(0,2.70,0),dock=new V(x,y,z),up=V.Up()
  const a=new V(),b=new V(),dir=new V(),atSea=new V(),rotation=Quaternion.Identity()
  const facing=Quaternion.RotationYawPitchRoll(yaw,0,0),suspended=Quaternion.Identity()
  bell.parent=boat;bell.position.copyFrom(dock);bell.rotationQuaternion=facing.clone()
  return (drop:number,t:number)=>{
    const world=boat.getWorldMatrix()
    const loose=smooth(drop/8)
    if(drop>0){
      bell.parent=null
      V.TransformCoordinatesToRef(dock,world,bell.position)
      const heading=boat.rotation.y,c=Math.cos(heading),s=Math.sin(heading)
      atSea.set(x*c+z*s+.055*Math.sin(t*.34),0,z*c-x*s+.05*Math.cos(t*.43))
      V.LerpToRef(bell.position,atSea,loose,bell.position)
      bell.position.y-=drop
      Quaternion.FromEulerAnglesToRef(boat.rotation.x,heading,boat.rotation.z,rotation)
      rotation.multiplyInPlace(facing)
      Quaternion.FromEulerAnglesToRef(.009*Math.sin(t*.41),heading+yaw+.011*Math.cos(t*.19),.013*Math.sin(t*.55),suspended)
      Quaternion.SlerpToRef(rotation,suspended,loose,bell.rotationQuaternion!)
    }else if(!bell.parent){
      bell.parent=boat;bell.position.copyFrom(dock);bell.rotationQuaternion!.copyFrom(facing)
    }
    bell.computeWorldMatrix(true)
    bridge.scaling.x=Math.max(.001,1-smooth(drop/.18))
    drum.rotation.z=-drop/.19
    V.TransformCoordinatesToRef(anchor,world,a)
    V.TransformCoordinatesToRef(socket,bell.getWorldMatrix(),b)
    V.LerpToRef(a,b,.5,line.position)
    a.subtractToRef(b,dir)
    line.scaling.y=dir.length()
    Quaternion.FromUnitVectorsToRef(up,dir.normalize(),line.rotationQuaternion!)
  }
}
