import { Constants, Mesh, MeshBuilder, RawTexture, Scene, ShaderMaterial, Texture, TransformNode, Vector4, VertexData } from '@babylonjs/core'

// Work in chamber coordinates. At 6 km absolute depth a small particle can
// otherwise jump by a sizeable fraction of its width as the camera moves.
const common = `
precision highp float;
uniform vec4 dive;
vec2 beams(vec3 p) {
  vec3 q = vec3(p.x,p.y-2.18,p.z-1.18);
  float along = q.z*.961-q.y*.276;
  float dy = q.y*.961+q.z*.276;
  vec2 dx = vec2(q.x-1.10,q.x+1.10);
  float spread = .085+.42*max(0.,along);
  vec2 r2 = (dx*dx+dy*dy)/(spread*spread);
  vec2 spot = .43*exp(-.31*r2)+.57*exp(-2.05*r2);
  return spot*smoothstep(.08,.43,along)*dive.w;
}
`

const scatter = `
// A stratified ray integral. Short segments at the window resolve the
// individual beams before they combine into a diffuse forward glow.
vec3 scatter(vec3 eye,vec3 p){
  vec3 dir = normalize(p-eye);
  float endD = min(28.,length(p-eye));
  float power = 0.;
  if(dir.z>0.&&dive.w>.001){
    for(int i=0;i<15;i++){
      float f=(float(i)+.5)/15.;
      float d=1.+(endD-1.)*f*f;
      vec3 q=eye+d*dir;
      float intensity=dot(beams(q),vec2(1.));
      float s=max(.0,q.z-1.);
      power+=intensity*exp(-.158*s)*f/(2.+s*s);
    }
    power*=2.*(endD-1.)/15.;
  }
  float depthFade=smoothstep(2.,22.,dive.y);
  vec3 veil=vec3(.001,.008,.017)*smoothstep(40.,170.,dive.y);
  return veil+depthFade*vec3(.092,.215,.285)*pow(max(0.,power),.64);
}
`
const objectVertex=`
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
uniform mat4 worldView;
varying vec3 eye;
varying vec3 pos;
`
const seaVertex=objectVertex+`
void main(){
  eye=-transpose(mat3(worldView))*worldView[3].xyz;
  pos=position;
  gl_Position=worldViewProjection*vec4(position,1.);
}`
const seaFragment=common+scatter+`
varying vec3 eye;
varying vec3 pos;
void main(){gl_FragColor=vec4(scatter(eye,pos),1.);}
`
const snowVertex=common+`
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
uniform mat4 worldView;
varying vec2 corner;
varying vec4 radiance;
void main(){
  vec3 seed=position;
  float t=dive.x;
  float delta=dive.y-t*(.011+.046*seed.x);
  vec3 p=vec3(26.*(seed.x-.5),21.*fract(seed.y+delta/21.)-9.,26.*(seed.z-.32));
  p.x+=.21*sin(t*.29+p.z*1.35)+.31*sin(dive.y*.07+p.y*.11);
  p.z+=.24*cos(t*.16+p.x*1.2);
  float random=fract(38.52*seed.z+17.21*seed.y);
  float d=length(p-vec3(0.,1.64,0.));
  float visible=smoothstep(1.73,2.1,length(p.xz))*(1.-smoothstep(7.,11.,d));
  visible*=smoothstep(.1,1.1,p.y+6000.8-dive.y)*smoothstep(1.,6.,dive.y);
  float light=dot(beams(p),vec2(1.))*exp(-.116*d)+.091*dive.w+.24*exp(-.047*dive.y);
  float flash=step(.977,random)*smoothstep(130.,470.,dive.y)*pow(.5+.5*sin(t*2.1+seed.x*624.),5.);
  vec3 tint=vec3(.72,.88,.93)*light*(.16+.83*random*random);
  tint+=flash*mix(vec3(.04,.39,.84),vec3(.09,.98,.82),seed.y);
  float size=.004+.019*random*random+.045*flash;
  float stretch=min(.048,abs(dive.z)*.0014);
  vec3 axis=normalize(vec3(worldView[0].x,worldView[1].x,worldView[2].x));
  p+=size*axis*uv.x+vec3(.001,size+stretch,0.)*uv.y;
  radiance=vec4(tint*visible*sqrt(size/(size+stretch)),flash);
  corner=uv;
  gl_Position=worldViewProjection*vec4(p,1.);
}`
const snowFragment=`
precision highp float;
varying vec2 corner;
varying vec4 radiance;
void main(){
  float r2=dot(corner,corner);
  float intensity=.76*exp(-r2*7.)+.24*(1.-smoothstep(0.,1.,r2));
  gl_FragColor=vec4(radiance.rgb*intensity,1.);
}`

const bottomVertex=objectVertex+`
uniform vec4 dive;
attribute vec3 normal;
attribute vec2 uv;
varying vec3 n;
varying vec2 rock;
void main(){
  eye=-transpose(mat3(worldView))*worldView[3].xyz;
  pos=position+vec3(0.,dive.y-6000.,0.);
  n=normal;
  rock=uv;
  gl_Position=worldViewProjection*vec4(pos,1.);
}`
const bottomFragment=common+scatter+`
varying vec3 eye;
varying vec3 pos;
varying vec3 n;
varying vec2 rock;
uniform sampler2D relief;
// The height atlas includes the stones, so the penumbrae follow the
// moving lamps as the capsule closes the last few metres.
float occlusion(vec3 p, vec3 toLamp){
  float penumbra=1.;
  for(int i=0;i<16;i++){
    float k=(float(i)+.9)/17.;
    vec3 q=p+toLamp*(k*k+.048*rock.x);
    float alt=textureLod(relief,.5+q.xz/32.,0.).r*10.-3.+(dive.y-6000.);
    penumbra=min(penumbra,smoothstep(-.051-.27*rock.x,.033+k*.24,q.y-alt+.047));
  }
  return .056+.944*penumbra;
}
void main(){
  vec3 surface=normalize(n);
  if(dot(surface,eye-pos)<0.)surface=-surface;
  vec3 stable=pos-vec3(0.,dive.y-6000.,0.);
  vec2 st=stable.xz+vec2(.625,.842)*stable.y;
  vec2 cut=stable.xz+vec2(-.92,-.72)*stable.y;
  vec3 grains=texture2D(relief,st*.228).gba;
  vec3 grit=texture2D(relief,cut*.103).abg;
  vec3 sand=texture2D(relief,st*.041).bga;
  vec3 silt=texture2D(relief,cut*.012).gba;
  vec3 oxide=texture2D(relief,st*.0025).abg;
  float stone=max(rock.x,1.-smoothstep(.42,.86,surface.y));
  float seam=abs(fract(3.8*stable.y+.72*stable.x-.31*stable.z+.22*silt.x+.12*sand.y)-.5);
  float strata=smoothstep(.01,.11,seam);
  vec3 detail=grains+grit+.74*sand+.61*silt-vec3(1.675);
  vec3 normal=normalize(surface+(.16+.26*stone)*detail);
  vec3 mud=mix(vec3(.29,.203,.123),vec3(.78,.608,.386),oxide.z);
  vec3 basalt=mix(vec3(.118,.094,.07),vec3(.374,.267,.178),silt.z)*rock.y;
  basalt*=.47+.53*strata;
  vec3 albedo=mix(mud,basalt,stone);
  albedo*=.26+.32*silt.y+.41*sand.y+.47*grains.z+.31*grit.x;
  vec3 L=vec3(0.,2.18,1.18)-pos;
  float d=length(L);
  vec3 l=L/d;
  vec3 h=normalize(l+normalize(eye-pos));
  float lambert=max(.0,dot(l,normal));
  float spec=pow(max(.0,dot(h,normal)),41.)*.05;
  vec2 spots=beams(pos);
  float power=dive.w*.016+dot(spots,vec2(1.));
  vec3 transmittance=exp(-vec3(.217,.146,.113)*d);
  vec3 lit=(albedo*(.044+.96*lambert)+spec)*transmittance*power;
  lit*=occlusion(pos,L)*51./(d*d+2.);
  gl_FragColor=vec4(sqrt(lit/(1.+lit))+scatter(eye,pos),1.);
}`

function randomStream(){
  let state=127009
  return ()=>{state=Math.imul(1664525,state)+1013904223|0;return (state>>>0)/4294967296}
}

function particles(mesh:Mesh){
  const count=5800, random=randomStream()
  const data=new VertexData(), p=new Float32Array(count*12), uv=new Float32Array(count*8), ix=new Uint16Array(count*6)
  for(let i=0;i<count;i++){
    const seed=[random(),random(),random()]
    for(let k=0;k<4;k++)p.set(seed,12*i+3*k)
    uv.set([-1,-1,1,-1,1,1,-1,1],i*8)
    const a=i*4
    ix.set([a,a+1,a+2,a,a+2,a+3],6*i)
  }
  data.positions=p;data.uvs=uv;data.indices=ix;data.applyToMesh(mesh)
}

// Build terrain in slices during the descent, away from the busy deck.
function* terrain(mesh:Mesh,material:ShaderMaterial){
  const random=randomStream()
  const size=512, W=192, texels=new Uint8Array(size*size*4)
  for(let i=0;i<texels.length;i+=4){
    if(i%262144===0)yield
    texels[i+1]=random()*256
    texels[i+2]=random()*256
    texels[i+3]=random()*256
  }
  const get=(x:number,z:number)=>texels[4*((x&511)+(z&511)*size)+1]/255
  const noise=(x:number,z:number)=>{
    const i=Math.floor(x),j=Math.floor(z)
    let u=x-i,v=z-j
    u=u*u*(3-2*u); v=v*v*(3-2*v)
    return (get(i,j)*(1-u)+get(i+1,j)*u)*(1-v)+(get(i,j+1)*(1-u)+get(i+1,j+1)*u)*v
  }
  function height(x:number,z:number){
    const bank=.72*Math.exp(-((x+4.7)**2*.14+(z-7.2)**2*.135))
      +.43*Math.exp(-((x-5)**2*.25+(z-6)**2*.094))
      +.96*Math.exp(-((z-12.8+.31*x)**2*.12))
      +.38*Math.exp(-((x+9-.25*z)**2*.17))
    const a=noise(x*.39,z*.39), b=noise(x*1.42,z*1.42), c=noise(x*4.9,z*4.9)
    return -.99+.32*a+.112*b+.048*c+.015*Math.sin(x*10+z*2+4*a)
       +bank*(.68+.56*a+.23*b+.07*c)
  }
  yield
  const large=34,small=1347
  const maxVertices=(W+1)**2+large*18*10+small*8*5
  const points=new Float32Array(maxVertices*3), norm=new Float32Array(maxVertices*3)
  const uv=new Float32Array(maxVertices*2)
  const ix=new Uint32Array(6*(W*W+large*18*9+small*8*4))
  let count=0, used=0
  function vertex(x:number,y:number,z:number,stone:number,shade:number){
    points[count*3]=x;points[count*3+1]=y;points[count*3+2]=z
    uv[count*2]=stone;uv[count*2+1]=shade
    count++
  }
  function quad(a:number,b:number,c:number,d:number){
    ix[used++]=a;ix[used++]=b;ix[used++]=c
    ix[used++]=a;ix[used++]=c;ix[used++]=d
  }
  for(let j=0;j<=W;j++){
    for(let i=0;i<=W;i++){
      const x=i*32/W-16,z=j*32/W-16
      vertex(x,height(x,z),z,0,1)
      const a=j*(W+1)+i
      if(i*j)quad(a-W-2,a-W-1,a,a-1)
    }
    if(j%32===0)yield
  }
  // Eroded, fractured outcrops interspersed with small manganese nodules.
  for(let s=0;s<large+small;s++){
    let x=random()*21-10.5,z=random()*16-4
    if(s<large){
      x=(s%2===0?-1:1)*(1.85+3.5*random());z=5.8+random()*4.6
      if(s<8){x=.42+2.4*random();z=8.+random()*1.6}
    }
    if(x*x+z*z<6)continue
    const y=height(x,z), r=s<large?.38+random()**2*.94:.023+random()**5*.22
    const m=s<large?18:8, rows=m/2, gain=.55+random()*.73
    const sy=.39+random()*.79, sz=.58+random()*.78
    const tilt=(random()-.5)*.76
    const exponent=.53+random()*.45, azimuth=random()*Math.PI
    const cos=Math.cos(azimuth),sin=Math.sin(azimuth)
    const bevel=(v:number)=>Math.sign(v)*Math.abs(v)**exponent
    const start=count
    for(let j=0;j<=rows;j++)for(let i=0;i<m;i++){
      const a=i/m*Math.PI*2,b=(j/rows-.5)*Math.PI
      const X=bevel(Math.cos(a)*Math.cos(b)), Y=bevel(Math.sin(b)), Z=bevel(Math.sin(a)*Math.cos(b))
      const h=.63+noise(2.42*X+1.71*Y+s,1.91*Z+.47*Y)*.49+noise(5.7*X+3.7*Y,6.2*Z+Y)*.18
      const dx=(X+Y*tilt)*h*r, dz=Z*h*r*sz
      vertex(x+dx*cos+dz*sin,y+(Y*h-.18)*r*sy,z+dz*cos-dx*sin,1,gain)
      const p=start+j*m+i,q=start+j*m+(i+1)%m
      if(j)quad(p-m,q-m,q,p)
    }
    if(s%200===0)yield
  }
  // Top projection of the actual triangles, including overhanging rocks.
  for(let t=0;t<used;t+=3){
    if(t%18000===0)yield
    const a=ix[t]*3,b=ix[t+1]*3,c=ix[t+2]*3
    const dx=points[c]-points[a],dy=points[c+1]-points[a+1],dz=points[c+2]-points[a+2]
    const ex=points[b]-points[a],ey=points[b+1]-points[a+1],ez=points[b+2]-points[a+2]
    const nx=dy*ez-dz*ey,ny=dz*ex-dx*ez,nz=dx*ey-dy*ex
    for(let k=t;k<t+3;k++){
      const l=ix[k]*3
      norm[l]+=nx;norm[l+1]+=ny;norm[l+2]+=nz
    }
    const x0=points[a]*16+255.5,y0=points[a+2]*16+255.5
    const x1=points[b]*16+255.5,y1=points[b+2]*16+255.5
    const x2=points[c]*16+255.5,y2=points[c+2]*16+255.5
    const det=(y2-y0)*(x1-x0)-(x2-x0)*(y1-y0)
    if(Math.abs(det)<.000001)continue
    for(let j=Math.ceil(Math.min(y0,y1,y2));j<=Math.max(y0,y1,y2);j++){
      for(let i=Math.ceil(Math.min(x0,x1,x2));i<=Math.max(x0,x1,x2);i++){
        const u=((i-x0)*(y2-y0)-(j-y0)*(x2-x0))/det
        const v=((j-y0)*(x1-x0)-(i-x0)*(y1-y0))/det
        if(u<0||v<0||u+v>1)continue
        const k=4*(j*size+i)
        const h=points[a+1]*(1-u-v)+points[b+1]*u+points[c+1]*v
        texels[k]=Math.max(texels[k],Math.min(255,(h+3)*25.5))
      }
    }
  }
  for(let i=0;i<3*count;i+=3){
    if(i%96000===0)yield
    const len=Math.sqrt(norm[i]**2+norm[i+1]**2+norm[i+2]**2)
    if(len===0){norm[i+1]=1;continue}
    norm[i]/=len;norm[i+1]/=len;norm[i+2]/=len
  }
  const atlas=RawTexture.CreateRGBATexture(texels,size,size,mesh.getScene(),true,false,Texture.TRILINEAR_SAMPLINGMODE)
  atlas.wrapU=atlas.wrapV=Texture.WRAP_ADDRESSMODE
  atlas.gammaSpace=false
  material.setTexture('relief',atlas)
  yield
  const data=new VertexData()
  data.positions=points.subarray(0,3*count);data.uvs=uv.subarray(0,2*count)
  data.normals=norm.subarray(0,3*count);data.indices=ix.subarray(0,used)
  data.applyToMesh(mesh)
}

export function buildBellAbyss(scene:Scene,root:TransformNode){
  const volume=MeshBuilder.CreateBox('Abyss / Backscatter',{size:62},scene)
  const snow=new Mesh('Abyss / Marine snow',scene)
  const bed=new Mesh('Abyss / Pelagic sediment',scene)
  const data=new Vector4()
  function assign(mesh:Mesh,vertexSource:string,fragmentSource:string,attributes:string[],blend=true){
    const mat=new ShaderMaterial(mesh.name,scene,{vertexSource,fragmentSource},{
      attributes,uniforms:['worldViewProjection','worldView','dive'],
      samplers:blend?[]:['relief'],needAlphaBlending:blend
    })
    mat.backFaceCulling=false
    mat.disableDepthWrite=blend
    if(blend)mat.alphaMode=Constants.ALPHA_ONEONE
    mesh.isPickable=false;mesh.applyFog=false;mesh.alwaysSelectAsActiveMesh=true
    mesh.parent=root;mesh.material=mat;mesh.alphaIndex=-5
    mesh.setEnabled(false)
    mat.setVector4('dive',data)
    return mat
  }
  const haze=assign(volume,seaVertex,seaFragment,['position'])
  const motes=assign(snow,snowVertex,snowFragment,['position','uv'])
  const stone=assign(bed,bottomVertex,bottomFragment,['position','uv','normal'],false)
  particles(snow)
  const build=terrain(bed,stone)
  let ready=false, enabled=false
  return (time:number,depth:number,velocity:number,flood:boolean,active:boolean)=>{
    if(active!==enabled){
      enabled=active;volume.setEnabled(active);snow.setEnabled(active)
      if(!active)bed.setEnabled(false)
    }
    if(!active)return
    if(!ready&&depth>90){
      // A save may resume at the bottom, so complete the geometry before
      // the first abyssal frame in that case.
      do{ready=!!build.next().done}while(!ready&&depth>5940)
    }
    bed.setEnabled(ready&&depth>5940)
    data.set(time,depth,velocity,flood?1:0)
    haze.setVector4('dive',data)
    motes.setVector4('dive',data)
    stone.setVector4('dive',data)
  }
}
