import {Color3, Mesh, PBRMaterial, RawTexture, Scene, Texture, TransformNode, VertexBuffer, VertexData} from '@babylonjs/core'
import {clamp, mix, smooth} from './voyage'

const tau=2*Math.PI
const {cos,sin,abs,floor,pow}=Math
const frac=(x:number)=>x-floor(x)
const hash=(x:number,y:number)=>frac(sin(357.14*x+13.9547*y)*2374.12)
function noise(x:number,y:number){
  const i=floor(x),j=floor(y),u=smooth(x-i),v=smooth(y-j)
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v)
}
function heightNormals(scene:Scene,w:number,h:number,height:Float32Array){
  const data=new Uint8Array(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    const a=height[y*w+(x+w-1)%w]-height[y*w+(x+1)%w]
    const b=height[((y+h-1)%h)*w+x]-height[((y+1)%h)*w+x]
    const k=127/Math.sqrt(1+a*a+b*b)
    data.set([128+k*a,128+k*b,128+k,255],4*i)
  }
  const tex=RawTexture.CreateRGBATexture(data,w,h,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE)
  tex.gammaSpace=false
  tex.anisotropicFilteringLevel=8
  return tex
}
// Follow the length and arched lateral line of the animal, independent of
// the scan's packed UV islands. Fade the relief out on its head and fins.
export function wetScales(scene:Scene,mesh:Mesh,material:PBRMaterial){
  const pts=mesh.getVerticesData(VertexBuffer.PositionKind)!
  const uv=[]
  for(let i=0;i<pts.length;i+=3){
    const t=pts[i]/.51+.5
    uv.push(t,.5+pts[i+1]*8.75-.04*sin(t*4.6))
  }
  mesh.setVerticesData(VertexBuffer.UV2Kind,uv)
  const w=1024,h=256,H=new Float32Array(w*h)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/w,v=y/h
    const row=y/9+sin(u*28)*.21
    const a=frac(row)-.5
    const scale=frac(x/8+floor(row)*.5+1.52*a*a+.1*sin(v*12+u*32))
    H[y*w+x]=(.65*scale-.2*a*a+.08*hash(x,y))*smooth((u-.2)*11)*smooth((.85-u)*10)*smooth((.38-abs(v-.5))*13)
  }
  const bump=heightNormals(scene,w,h,H)
  bump.coordinatesIndex=1
  material.bumpTexture=bump
  material.iridescence.isEnabled=true
  material.iridescence.intensity=.19
  material.iridescence.maximumThickness=335
}

// Place a moist cross-cut on one side and a skin with overlapping scales
// on the other. The cooking state alters colour per vertex on each face.
export function prepareFillets(scene:Scene,bench:TransformNode){
  const meat=new PBRMaterial('Sea bream • cut and skin',scene)
  meat.albedoColor=Color3.White()
  meat.metallic=.035
  meat.roughness=.34
  meat.clearCoat.isEnabled=true
  meat.clearCoat.intensity=.27
  meat.clearCoat.roughness=.25
  const w=512,h=384,H=new Float32Array(w*h),albedo=new Uint8ClampedArray(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const row=y/7.34+.15*sin(x*.071)
    const arc=frac(row)-.5
    const scale=frac(x/7.9+.5*floor(row)+1.53*arc*arc)
    const z=cos(y*tau/h)
    const skin=smooth((-sin(y*tau/h)-.18)*3.1)
    const phase=x+abs(z)*28+6*sin(y*.072+x*.025)+1.2*sin(y*.317)
    const a=hash(x,y),b=noise(x/7,y/6),c=noise(x/26,y/19)
    const crease=pow(.5+.5*cos(phase*.174+sin(x*.059)),8)
    const spot=a>.876&&b<.37? .4 : 0
    H[y*w+x]=mix(.26*crease+.041*sin(phase*1.37),.41*scale,skin)+b*.31+a*.11+spot
    const strand=mix(21*crease+6*sin(phase*1.37),32*scale-21*arc*arc,skin)
    const brine=1.11-.23*pow(abs(z),4)-spot
    const value=(184+strand+27*(a-.5)+44*(b-.54)+42*(c-.6))*brine
    albedo.set([value+18,value+9,value,255],(y*w+x)*4)
  }
  const color=RawTexture.CreateRGBATexture(new Uint8Array(albedo.buffer),w,h,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE)
  color.gammaSpace=true
  color.anisotropicFilteringLevel=8
  meat.albedoTexture=color
  meat.bumpTexture=heightNormals(scene,w,h,H)
  const width=144,rings=56
  const parts=[-1,1].map((side,i)=>{
    const mesh=new Mesh('Fillet '+i,scene)
    const positions:number[]=[],indices:number[]=[],normals:number[]=[],uvs:number[]=[],thermal:number[]=[]
    for(let j=0;j<=width;j++)for(let u=0;u<=rings;u++){
      const a=u*tau/rings,t=j/width
      const z=cos(a),h=sin(a)
      const cut=Math.sqrt(clamp(Math.min(t*29,(1-t)*11)))
      const grain=noise(j*.33+side,z*12),fold=noise(j*.096,z*5+side*7)
      const myotome=pow(.5+.5*cos(t*81+abs(z)*6+fold*3),9)
      const thick=(.87+.21*sin(t*4.28)-.29*t*t+.14*(fold-.5))*cut
      const keel=.0075*z*(1-t)-.004*z*z+.006*sin(4*t+side)
      const edge=.057*thick*(1+.064*(grain-.5))+.0045*z*side*cut
      const flake=((grain-.5)*.0023-.0026*myotome)*cut
      positions.push((t-.5)*(.247-.012*i)+z*(.019-.013*t)+keel*.25,
        (h<0?-1:1)*pow(abs(h),.53)*(.017*thick+.004*cut+h*.0019+flake),
        z*edge+keel+side*.009*sin(t*3.4))
      uvs.push(t,u/rings)
      const n=j*(rings+1)+u
      if(j*u)indices.push(n-rings-2,n,n-1,n-rings-2,n-rings-1,n)
      thermal.push(smooth((-h-.24)*2.7),clamp(fold*.63+grain*.41+.28*myotome),z*side)
    }
    VertexData.ComputeNormals(positions,indices,normals)
    const data=new VertexData()
    Object.assign(data,{positions,indices,normals,uvs})
    data.applyToMesh(mesh)
    const colors=new Float32Array(thermal.length/3*4)
    mesh.setVerticesData(VertexBuffer.ColorKind,colors,true)
    mesh.material=meat;mesh.parent=bench;mesh.receiveShadows=true
    return {mesh,colors,thermal}
  })
  let key=-1
  function sear(front:number,back:number,burn:number){
    const skinTemp=clamp(front*1.18),fleshTemp=clamp(back+.38*front),smoke=clamp(burn)
    const next=Math.round(skinTemp*32)+64*Math.round(fleshTemp*32)+4096*Math.round(smoke*32)
    if(key===next)return
    key=next
    meat.roughness=.27+skinTemp*.085
    meat.clearCoat.intensity=.38-skinTemp*.1
    for(const {mesh,colors,thermal} of parts){
      for(let i=0,n=0;i<thermal.length;i+=3,n+=4){
        const skin=thermal[i],mottle=thermal[i+1],lateral=thermal[i+2]
        const toast=smooth((mottle*1.8+skinTemp*.69-1.28)*1.64)
        const roast=skin*skinTemp*toast
        const silver=.54-.29*lateral+.18*mottle
        const dark=clamp(1-smoke*(mottle+.63),.055,1)
        const stripe=1-.13*pow(1-abs(lateral),6)*(1-fleshTemp)
        colors[n]=dark*(mix(1.02,mix(silver*.71,1.04,skinTemp),skin)-roast*.76)
        colors[n+1]=dark*(mix((.46+.43*fleshTemp)*stripe,mix(silver,.675,skinTemp),skin)-roast*.57)
        colors[n+2]=dark*(mix((.36+.38*fleshTemp)*stripe,mix(silver*1.16,.295,skinTemp),skin)-roast*.27)
        colors[n+3]=1
      }
      mesh.updateVerticesData(VertexBuffer.ColorKind,colors)
    }
  }
  sear(0,0,0)
  return {meat,fillets:parts.map(p=>p.mesh),sear}
}
