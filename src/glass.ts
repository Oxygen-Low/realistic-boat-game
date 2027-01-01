import { Camera, Color4, DirectionalLight, Matrix, MirrorTexture, PBRMaterial, Plane, Scene, ShaderMaterial, Texture, TransformNode, Vector3 as V, Vector4 } from '@babylonjs/core'
import { cullPass } from './passVisibility'

// Each broad sheet has a separate reflection camera. Reproject in the yacht's
// frame so a previously captured view follows both roll and changes in course.
const vertexSource=`
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform mat4 localFromWorld;
varying vec3 wp;
varying vec3 deck;
varying vec3 n;
void main(){
  vec4 p=world*vec4(position,1.);
  wp=p.xyz;
  deck=(localFromWorld*p).xyz;
  n=normalize(mat3(world)*normal);
  gl_Position=viewProjection*p;
}`
const fragmentSource=`
precision highp float;
varying vec3 wp;
varying vec3 deck;
varying vec3 n;
uniform mat4 capture0;
uniform mat4 capture1;
uniform mat4 capture2;
uniform mat4 capture3;
uniform sampler2D portSide;
uniform sampler2D starboard;
uniform sampler2D bow;
uniform sampler2D stern;
uniform sampler2D water;
uniform samplerCube environment;
uniform vec3 eye;
uniform vec3 solar;
uniform vec3 lightColor;
uniform vec4 state;
#define laminate(sheet,uv) (.25*(textureLod(sheet,uv+px,0.)+textureLod(sheet,uv-px,0.)+textureLod(sheet,uv+vec2(px.x,-px.y),0.)+textureLod(sheet,uv+vec2(-px.x,px.y),0.)))
void main(){
  vec3 v=normalize(eye-wp);
  vec3 normal=normalize(n);
  if(dot(normal,v)<0.) normal=-normal;
  float incidence=clamp(dot(normal,v),0.,1.);
  float fresnel=pow(1.-incidence,4.);
  bool side=abs(deck.x)>2.15 && deck.z>-6.32;
  bool cabin=deck.y<3.61 && deck.y>1.47;
  vec2 uv=vec2(side?deck.z:deck.x,deck.y);
  vec2 bead=texture2D(water,uv*vec2(.62,.87)+vec2(.2,state.z)).xy*2.-1.;
  float rain=state.y*float(cabin);
  float wet=dot(bead,bead)*rain;
  // The second laminated surface and faint glass waviness offset the image.
  vec2 offset=bead*.027*rain+.00047*sin(uv*vec2(6.,11.)+sin(uv.yx*13.));
  vec3 reflection;
  float strength;
  if(cabin && state.x>.5){
    int wall=side?(deck.x<0.?0:1):(deck.z>0.?2:3);
    vec4 q=vec4(deck,1.);
    vec4 p=wall==0?capture0*q:wall==1?capture1*q:wall==2?capture2*q:capture3*q;
    vec2 coord=p.xy/max(.001,p.w)*.5+.5+offset;
    vec2 px=vec2(.67/768.,.67/432.);
    vec4 sampleColor;
    if(wall==0) sampleColor=laminate(portSide,coord);
    else if(wall==1) sampleColor=laminate(starboard,coord);
    else if(wall==2) sampleColor=laminate(bow,coord);
    else sampleColor=laminate(stern,coord);
    vec2 edges=min(coord,1.-coord);
    float coverage=smoothstep(.0,.028,min(edges.x,edges.y))*step(.001,p.w)*sampleColor.a;
    reflection=sampleColor.rgb*vec3(.88,.97,1.)*1.13+vec3(.013,.021,.024);
    strength=.028+coverage*(mix(.41,.065,state.w)+.37*fresnel);
  }else{
    vec3 r=reflect(-v,normal);
    r.xy+=offset;
    float horizon=smoothstep(-.017,.012,r.y);
    vec3 sky=textureLod(environment,vec3(r.x,abs(r.y),r.z),.7).rgb;
    sky=pow(max(sky,vec3(0.)),vec3(.455))*mix(vec3(.045,.077,.135),vec3(.86,.92,1.),state.w);
    reflection=sky*mix(vec3(.18,.33,.43),vec3(.92,.98,1.),horizon);
    reflection+=lightColor*pow(max(0.,dot(r,solar)),680.)*1.9;
    strength=.10+.56*fresnel;
    if(deck.y<1.4) strength*=.42;
  }
  float sparkle=wet*(.26+.65*smoothstep(.2,.81,bead.y));
  gl_FragColor=vec4(reflection+sparkle*lightColor,clamp(strength+.42*wet,.03,.86));
}`

export function buildGlazing(scene:Scene,camera:Camera,boat:TransformNode,player:TransformNode,sun:DirectionalLight){
  const glass=scene.getMaterialByName('Smoked safety glass') as PBRMaterial
  const rain=glass.bumpTexture as Texture
  const names=['portSide','starboard','bow','stern']
  const mat=new ShaderMaterial('Laminated glazing',scene,{vertexSource,fragmentSource},{
    attributes:['position','normal'],needAlphaBlending:true,
    uniforms:['world','viewProjection','localFromWorld','eye','solar','lightColor','state',...names.map((_,i)=>'capture'+i)],
    samplers:[...names,'water','environment']
  })
  mat.backFaceCulling=false
  mat.disableDepthWrite=true
  mat.setTexture('water',rain).setTexture('environment',scene.environmentTexture!)
  for(const mesh of boat.getChildMeshes())if(mesh.material===glass)mesh.material=mat
  const candidates=scene.meshes.filter(m=>(m.isDescendantOf(boat)||m.isDescendantOf(player))
    &&m.material&&!m.material.needAlphaBlending()&&m.getTotalVertices()>16&&!m.name.includes('Pelagic'))
  const sheets=[
    [new V(-2.284,2.376,0),new V(-1,.082,0)],
    [new V(2.284,2.376,0),new V(1,.082,0)],
    [new V(0,2.349,5.376),new V(0,.3745,1)],
    [new V(0,2.55,-6.41),new V(0,0,-1)]
  ].map(([point,normal],i)=>{
    const target=new MirrorTexture('Reflection / '+names[i],{width:768,height:432},scene,false)
    target.updateSamplingMode(Texture.BILINEAR_SAMPLINGMODE)
    target.clearColor=new Color4(0,0,0,0)
    target.renderList=candidates
    cullPass(scene,target)
    target.renderParticles=false
    target.wrapU=target.wrapV=Texture.CLAMP_ADDRESSMODE
    const capture=Matrix.Identity()
    mat.setTexture(names[i],target)
    mat.setMatrix('capture'+i,capture)
    target.onBeforeRenderObservable.add(()=>{
      boat.getWorldMatrix().multiplyToRef(scene.getTransformMatrix(),capture)
      mat.setMatrix('capture'+i,capture)
    })
    return {target,point,normal}
  })
  const inv=Matrix.Identity()
  let index=0
  return ()=>{
    camera.getViewMatrix(true)
    const world=boat.getWorldMatrix()
    world.invertToRef(inv)
    const eye=V.TransformCoordinates(camera.globalPosition,inv)
    const inside=eye.y>1.28&&eye.y<3.82&&Math.abs(eye.x)<2.34&&eye.z>-6.47&&eye.z<5.45
    mat.setVector3('eye',camera.globalPosition).setMatrix('localFromWorld',inv)
      .setVector3('solar',sun.direction.negate()).setColor3('lightColor',sun.diffuse.scale(Math.min(1,sun.intensity)))
      .setVector4('state',new Vector4(inside?1:0,rain.level,rain.vOffset,Math.min(1,Math.max(0,(scene.environmentIntensity-.037)*2))))
    // Render one sheet per frame. Ignore panes that are entirely behind us.
    const forward=V.TransformNormal(camera.getForwardRay().direction,inv)
    const visible=sheets.filter(({target},i)=>{
      const k=scene.customRenderTargets.indexOf(target)
      if(k>=0)scene.customRenderTargets.splice(k,1)
      if(!inside)return false
      const x=i<2?(i===0?-2.24:2.24):Math.sign(forward.x)*2.3
      const z=i<2?(forward.z>0?5.37:-6.4):(i===2?5.16:-6.41)
      return (x-eye.x)*forward.x+(z-eye.z)*forward.z>-.35
    })
    if(!visible.length)return
    const {target,point,normal}=visible[index++%visible.length]
    target.mirrorPlane=Plane.FromPositionAndNormal(V.TransformCoordinates(point,world),V.TransformNormal(normal,world).normalize())
    scene.customRenderTargets.push(target)
  }
}
