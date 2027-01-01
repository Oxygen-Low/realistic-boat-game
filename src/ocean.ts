import type { Camera } from '@babylonjs/core/Cameras/camera.js'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js'
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js'
import { HDRCubeTexture } from '@babylonjs/core/Materials/Textures/hdrCubeTexture.js'
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture.js'
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js'
import { DepthRenderer } from '@babylonjs/core/Rendering/depthRenderer.js'
import { Constants } from '@babylonjs/core/Engines/constants.js'
import { Plane } from '@babylonjs/core/Maths/math.plane.js'
import { Matrix, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector.js'
import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js'
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js'
import { Scene } from '@babylonjs/core/scene.js'
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage.js'
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import { oceanSamplers, oceanSource, oceanUniforms, particleSource } from './oceanShaders'
import { oceanCellCount, oceanBands } from './spectrum'
import { prefetchWaves } from './wavePrefetch'
import { bellDock } from './yachtWalk'
import { cullPass } from './passVisibility'

export interface OceanState {
  time: number
  dt: number
  hour: number
  rain: number
  wind: number
  speed: number
  underwater: boolean
  bell?: boolean
  depth: number
  travelX: number
  travelZ: number
}
const clamp = (n: number) => Math.max(0, Math.min(1,n))
const smooth = (x: number) => {const t = clamp(x); return t*t*(3-2*t)}

// A logarithmic radial grid keeps the smallest triangles around the swimmer.
// Its centre follows the eye but the sampled wave coordinates stay fixed.
function surface(scene: Scene) {
  const mesh = new Mesh('South Pacific • long swell',scene)
  const rings = 216, slices = 300
  const data = new VertexData()
  const vertices = new Float32Array((rings+1)*slices*3)
  const indices = new Uint16Array(rings*slices*6)
  for(let j=0; j<=rings; j++){
    const r = 1.44 * (1.038**j - 1)
    for(let i=0; i<slices; i++){
      const a = i+j*slices, b = (i+1)%slices+j*slices
      vertices[a*3] = r*Math.cos(i*2*Math.PI/slices)
      vertices[a*3+2] = r*Math.sin(i*2*Math.PI/slices)
      if(j<rings) indices.set([a,b,a+slices, b,b+slices,a+slices],a*6)
    }
  }
  data.positions=vertices; data.indices=indices
  data.applyToMesh(mesh)
  return mesh
}

// World-space billboards. The shader wraps seeded positions around the
// current viewer, so the particle count is independent of sailing distance.
function weatherParticles(scene: Scene, gpu: boolean) {
  const mesh = new Mesh('Spindrift and suspended particles',scene)
  const count = 5700
  const data = new VertexData()
  const points = new Float32Array(count*12), uv = new Float32Array(count*8)
  const tri = new Uint16Array(count*6)
  for (let i=0; i<count; i++){
    const x=Math.random(), y=Math.random(), z=Math.random()
    for(let j=0;j<4;j++) points.set([x,y,z],12*i+j*3)
    uv.set([-1,-1,1,-1,1,1,-1,1],8*i)
    const v=i*4
    tri.set([v,v+1,v+2,v,v+2,v+3],i*6)
  }
  data.positions=points; data.indices=tri; data.uvs=uv
  data.applyToMesh(mesh)
  mesh.isPickable=false
  mesh.alwaysSelectAsActiveMesh=true
  const mat = new ShaderMaterial('Wind and suspended particles',scene,{
    vertexSource:particleSource(gpu,true),fragmentSource:particleSource(gpu,false),
  },{
    attributes:['position','uv'],uniforms:['viewProjection','boatInv','weather','solar','eye','windOrigin'],
    shaderLanguage:gpu?ShaderLanguage.WGSL:ShaderLanguage.GLSL,
    needAlphaBlending:true,
  })
  mat.disableDepthWrite=true
  mat.backFaceCulling=false
  mesh.material=mat
  return {mesh,mat}
}

// Consecutive slices of a tileable 3-D noise lattice share the red/green
// channels. A single filtered sample plus a lerp gives trilinear noise.
function weatherNoise(scene: Scene) {
  const cells=new Uint8Array(256*256*4)
  let seed=1314
  for(let i=0;i<cells.length;i+=4) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    cells[i]=seed>>>24
    cells[i+3]=255
  }
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    cells[(y*256+x)*4+1]=cells[(((y+37)&255)*256+((x+17)&255))*4]
  }
  const map=RawTexture.CreateRGBATexture(cells,256,256,scene,false,false,Texture.BILINEAR_SAMPLINGMODE)
  map.wrapU=map.wrapV=Texture.WRAP_ADDRESSMODE
  return map
}

interface Wash {x:number; z:number; dx:number; dz:number; birth:number; power:number}
function buildTrail(scene: Scene, boat: TransformNode) {
  // Preserve the track in ocean coordinates across turns or engine stops.
  const N = 256, size = 192
  const image = new Uint8Array(N*N*4)
  const map = RawTexture.CreateRGBATexture(image,N,N,scene,false,false,Texture.BILINEAR_SAMPLINGMODE)
  map.wrapU = map.wrapV = Texture.CLAMP_ADDRESSMODE
  const path: Wash[] = []
  const uv = new Vector4(.5,.5,0,0)
  let then = -Infinity, centreX = 0, centreZ = 0, hasWake = false
  function stamp(x: number, z:number,r:number, amount:number) {
    const cx = (x-centreX)/size*N + N/2, cz = (z-centreZ)/size*N + N/2
    const radius = r*N/size
    for(let y=Math.max(1, Math.floor(cz-radius)); y<=Math.min(N-2,cz+radius); y++)
      for(let j=Math.max(1,Math.floor(cx-radius)); j<=Math.min(N-2,cx+radius); j++) {
        const strength = 1-((j-cx)**2 + (y-cz)**2)/(radius*radius)
        if(strength>0){
          const k = 4*(y*N+j)
          image[k] = Math.max(image[k], Math.min(255,amount*255*strength))
        }
      }
  }
  function update(p:OceanState) {
    if(p.time<then){ path.length=0; then=-Infinity }
    if (p.time-then > .095) {
      then=p.time
      centreX=p.travelX; centreZ=p.travelZ
      const yaw = boat.rotation.y, sx = Math.sin(yaw), sz = Math.cos(yaw)
      if(Math.abs(p.speed)>.3) path.push({x:centreX-10.6*sx,z:centreZ-10.6*sz,
        dx:sz,dz:-sx,birth:p.time,power:clamp(Math.abs(p.speed)/6)})
      while(path.length && p.time-path[0].birth>18) path.shift()
      // Clear the last trail once when it expires, then leave the empty
      // texture on the GPU until the engines produce another wake.
      if(hasWake || path.length){
        image.fill(0)
        for(const mark of path){
          const age = p.time-mark.birth, fade = mark.power*Math.exp(-age*.18)
          const spread = 2.2+age*1.32, radius = 1.65+age*.14
          stamp(mark.x,mark.z,3.7+age*.24,1.24*fade)
          stamp(mark.x-spread*mark.dx,mark.z-spread*mark.dz,radius,1.7*fade)
          stamp(mark.x+spread*mark.dx,mark.z+spread*mark.dz,radius,1.7*fade)
        }
        map.update(image)
        hasWake = path.length>0
      }
    }
    uv.set(.5+(p.travelX-centreX)/size,.5+(p.travelZ-centreZ)/size,0,0)
  }
  return {map,uv,update}
}

function submergedScene(scene:Scene,camera:Camera,boat:TransformNode){
  // Capture only objects which penetrate the water surface. The accompanying
  // metric view-space depth avoids tinting the hull and fish the same colour.
  const size={width:896,height:504}
  const color=new RenderTargetTexture('Submerged radiance',size,scene,{generateMipMaps:false})
  color.clearColor=new Color4(0,0,0,0)
  const type=Constants.TEXTURETYPE_HALF_FLOAT, nearest=Texture.NEAREST_SAMPLINGMODE
  const depthMap=new RenderTargetTexture('Submerged depth',size,scene,{type,samplingMode:nearest,format:Constants.TEXTUREFORMAT_R})
  const depth=new DepthRenderer(scene,type,camera,false,nearest,true,'Submerged depth',depthMap).getDepthMap()
  const surfacePlane = new Plane(0,1,0,0)
  const passes=[color,depth]
  for(const pass of passes){
    pass.renderParticles=false
    pass.renderList=[]
    pass.wrapU=pass.wrapV=Texture.CLAMP_ADDRESSMODE
    let saved:typeof scene.clipPlane
    pass.onBeforeRenderObservable.add(()=>{
      saved=scene.clipPlane
      surfacePlane.d=-boat.position.y-.12
      scene.clipPlane=surfacePlane
    })
    pass.onAfterRenderObservable.add(()=>{scene.clipPlane=saved})
  }
  cullPass(scene,color,depth)
  let count=-1, active=false
  function update(visible:boolean){
    if(visible && count!==scene.meshes.length){
      count=scene.meshes.length
      const wet=scene.meshes.filter(mesh=>{
        if(!mesh.isDescendantOf(boat))return false
        if(/Atlantic blue hull|Cast bronze|Satin steel|Polished stainless|Ivory gelcoat/i.test(mesh.material?.name??''))return true
        for(let parent=mesh.parent;parent&&parent!==boat;parent=parent.parent){
          if(/^(Wild catch|Pelagic )/.test(parent.name))return true
        }
        return false
      })
      for(const pass of passes) pass.renderList=wet
    }
    if(active===visible)return
    active=visible
    for(const pass of passes){
      if(visible)scene.customRenderTargets.push(pass)
      else{
        const index=scene.customRenderTargets.indexOf(pass)
        if(index!==-1)scene.customRenderTargets.splice(index,1)
      }
    }
  }
  return {color,depth,update}
}

export function buildOcean(scene:Scene,camera:Camera,boat:TransformNode) {
  const gpu = scene.getEngine().isWebGPU
  const sea = surface(scene)
  const sky = CreateBox('Southern sky',{size:2},scene)
  const env = new HDRCubeTexture('./ocean/kloppenheim_03_puresky_2k.hdr',scene,512,false,true,false,false,
    undefined,undefined,false,false,false,64)
  const sunset = new HDRCubeTexture('./ocean/qwantani_sunset_puresky_2k.hdr',scene,512,false,false)
  const turbulence = weatherNoise(scene)
  // The vessel's reflection is relevant from sea level or an exterior
  // viewpoint. Keep the expensive accommodation geometry out of this pass.
  const mirror = new MirrorTexture('Hull reflection',{width:1024,height:576},scene,false)
  mirror.mirrorPlane = new Plane(0,-1,0,0)
  mirror.clearColor = new Color4(0,0,0,0)
  mirror.renderParticles = false
  mirror.renderList = []
  cullPass(scene,mirror)
  mirror.refreshRate = 1
  const through=submergedScene(scene,camera,boat)
  const exterior = /hull|gelcoat|smoked safety|gasket|obsidian|lighting|teak|canvas|upholstery|marine|lining|status|satin steel|polished stainless|safety ochre|gunmetal frame/i
  let reflected=false
  scene.environmentTexture = env
  const light = new HemisphericLight('Sky fill',new Vector3(0,1,0),scene)
  light.groundColor = new Color3(.15,.24,.30)
  light.specular = Color3.Black()
  const sun = new DirectionalLight('Sun and moon',new Vector3(0,-1,-1),scene)
  sun.shadowFrustumSize = 32
  sun.shadowMinZ = 5
  sun.shadowMaxZ = 85
  const [large, small] = oceanBands()
  const ahead = gpu ? prefetchWaves() : undefined
  if (ahead) scene.onDisposeObservable.addOnce(ahead.dispose)
  const makeMap = (data:Uint8Array) => {
    const t = RawTexture.CreateRGBATexture(data,oceanCellCount,oceanCellCount,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE)
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE
    return t
  }
  const macro = large.frames.map(makeMap), micro = small.frames.map(makeMap)
  const trail = buildTrail(scene,boat)
  const particles = weatherParticles(scene,gpu)
  const windOrigin = new Vector4()
  const state = {
    waves:new Vector4(), offsets:new Vector4(), swell:new Vector4(),
    weather:new Vector4(), solar:new Vector4(), eye:new Vector4(),
    tint:new Vector4(), trail:trail.uv, advect:new Vector4(),
  }
  const inv = Matrix.Identity()
  const stateEntries = Object.entries(state)
  const outside = new Vector3(), lightDir = new Vector3()
  const moonlight = new Color3(.60,.76,1), sunlight = new Color3()
  const nightFill = new Color3(.37,.51,.84), dayFill = new Color3(.74,.84,.98)
  const uploadMacro = (i:number,data:Uint8Array)=>macro[i].update(data)
  const uploadMicro = (i:number,data:Uint8Array)=>micro[i].update(data)
  const toUV = (v:number,period:number) => (v%period)/period+.5/oceanCellCount
  const mats = [sky,sea].map(mesh=>{
    mesh.isPickable=false
    mesh.alwaysSelectAsActiveMesh=true
    mesh.doNotSyncBoundingInfo=true
    mesh.receiveShadows=false
    const mat = new ShaderMaterial(mesh.name,scene,{
      vertexSource:oceanSource(gpu,mesh===sky,true),
      fragmentSource:oceanSource(gpu,mesh===sky,false),
    },{
      attributes:['position'],uniforms:[...oceanUniforms],samplers:[...oceanSamplers],
      shaderLanguage:gpu?ShaderLanguage.WGSL:ShaderLanguage.GLSL,
    })
    mat.backFaceCulling=false
    mat.setTexture('cloudMap',env)
    mat.setTexture('duskMap',sunset)
    mat.setTexture('turbulence',turbulence)
    mat.setTexture('macroA',macro[0]); mat.setTexture('macroB',macro[1])
    mat.setTexture('microA',micro[0]); mat.setTexture('microB',micro[1])
    mat.setTexture('trailMap',trail.map)
    mat.setTexture('hullMap',mirror)
    mat.setTexture('submerged',through.color)
    mat.setTexture('metricDepth',through.depth)
    mesh.material=mat
    return mat
  })
  scene.fogMode = Scene.FOGMODE_EXP2
  // Camera pose can be parented to a moving deck. Sample once the scene has
  // resolved that pose, rather than using the previous frame's world eye.
  scene.onBeforeCameraRenderObservable.add(cam=>{
    if(cam!==camera)return
    const pos = cam.globalPosition
    state.eye.set(pos.x,pos.y,pos.z,state.eye.w)
    boat.getWorldMatrix().invertToRef(inv)
    particles.mat.setVector4('eye',state.eye).setMatrix('boatInv',inv)
    for(const mat of mats){
      mat.setVector4('eye',state.eye)
      mat.setMatrix('boatInv',inv)
    }
  })
  let travelX=0, travelZ=0
  function height(x:number,z:number) {
    const {waves,swell} = state
    const a = large.height(x+travelX,z+travelZ)
    const b = small.height(x+travelX,z+travelZ)
    return a*(1+a*.52)*waves.z + b*waves.w
      + Math.sin(x*.127+z*.103+swell.x)*swell.z + Math.sin(x*.238-z*.058+swell.y)*swell.w
  }

  function update(p:OceanState) {
    travelX=p.travelX; travelZ=p.travelZ
    const {rain,wind,hour,time} = p
    // The wave bands sample absolute time, so they can catch up instantly
    // when the bell rises into view of the surface again.
    if(!p.bell||p.depth<420){
      large.update(time,uploadMacro,ahead?.large)
      small.update(time,uploadMicro,ahead?.small)
    }
    trail.update(p)
    // Keep close-range passes active for the side decks and fishing platform.
    Vector3.TransformCoordinatesToRef(camera.globalPosition,inv,outside)
    const visible = !p.underwater && outside.lengthSquared()<6400 &&
      (Math.abs(outside.x)>2.20 || outside.z>5.2 || outside.z< -6.2 || outside.y>4.0)
    through.update(visible)
    if(visible && !mirror.renderList?.length)
      mirror.renderList=boat.getChildMeshes().filter(m=>exterior.test(m.material?.name??''))
    if(visible!==reflected){
      reflected=visible
      if(visible) {
        scene.customRenderTargets.push(mirror)
        mirror.resetRefreshCounter()
      } else {
        const index=scene.customRenderTargets.indexOf(mirror)
        if(index!==-1)scene.customRenderTargets.splice(index,1)
      }
    }
    state.trail.w=visible?1:0
    const solarAngle = (hour-6)*Math.PI/12
    const altitude = Math.sin(solarAngle)
    const elevation = Math.sign(altitude)*Math.abs(altitude)**1.36*.86
    const day = smooth((elevation+.138)/.25), low = 1-smooth((elevation-.045)/.49)
    const direction = elevation<-.075 ? -1:1
    // The outgoing source has faded before the opposite one rises.
    state.trail.z=direction===1?smooth((elevation+.048)/.088):smooth((-elevation-.075)/.112)
    lightDir.set(Math.cos(solarAngle)*.45*direction,Math.max(.022,Math.abs(elevation)),
      -Math.cos(solarAngle)*.88*direction).normalize()
    const storm = 1-.84*rain
    const below = p.underwater ? Math.exp(-p.depth*.035) : 1
    const color = sun.diffuse
    Color3.LerpToRef(moonlight,sunlight.set(1,1-.31*low,1-.61*low),day,color)
    state.solar.set(lightDir.x,lightDir.y,lightDir.z,day)
    state.tint.set(color.r,color.g,color.b,low)
    state.waves.set(large.mix,small.mix,.53+1.97*wind,.083+.157*wind)
    state.offsets.set(toUV(travelX,54),toUV(travelZ,54),toUV(travelX,7),toUV(travelZ,7))
    state.swell.set((travelX*.127+travelZ*.103-time*1.266)%(2*Math.PI),
      (travelX*.238-travelZ*.058-time*1.55)%(2*Math.PI),.13+.48*wind,.07+.27*wind)
    state.weather.set(time,rain,wind,p.speed)
    state.advect.set(travelX%256,travelZ%256,p.bell?bellDock.x:0,p.bell?bellDock.z:0)
    state.eye.w=p.underwater?Math.max(0,p.depth):-1
    particles.mesh.setEnabled(!p.bell&&(p.underwater||rain>.005))
    windOrigin.set(travelX%28,travelZ%28,travelX%12,travelZ%12)
    particles.mat.setVector4('windOrigin',windOrigin).setVector4('weather',state.weather).setVector4('solar',state.solar)
    for(const mat of mats) for(const [key,value] of stateEntries) mat.setVector4(key,value)
    sun.direction.copyFrom(lightDir).scaleInPlace(-1)
    sun.position.copyFrom(lightDir).scaleInPlace(40)
    sun.intensity=(.135+1.95*day)*storm*below*state.trail.z
    sun.specular.copyFrom(color)
    light.intensity=(.085+.37*day)*(1-.40*rain)*below
    Color3.LerpToRef(nightFill,dayFill,day,light.diffuse)
    scene.environmentIntensity = (.037+day*.51)*(1-rain*.6)*below
    scene.fogDensity = p.underwater?.073:.00064+rain*rain*.011
    if(p.underwater) scene.fogColor.set(.012*below,(.067+.17*day)*below,(.12+.23*day)*below)
    else scene.fogColor.set(.085+day*.52,.10+day*.57,.15+day*.61)
    scene.clearColor.set(scene.fogColor.r,scene.fogColor.g,scene.fogColor.b,1)
  }
  update({time:0,dt:0,hour:16.8,rain:0,wind:.32,speed:0,underwater:false,depth:0,travelX:0,travelZ:0})
  return {update,height,sun}
}
