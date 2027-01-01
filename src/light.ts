import {Scene, Camera, PostProcess, Effect, Texture, Matrix, TransformNode, DirectionalLight, ShadowGenerator, Vector3, Constants} from '@babylonjs/core'
import {refractedLight} from './caustics'
import {cameraDepthList} from './passVisibility'

// Camera-space depth is measured in metres. Only solid geometry contributes:
// a glass wall admits sunbeams and the ocean has its own scattering integral.
const medium = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D distanceMap;
uniform sampler2D visibilityMap;
uniform sampler2D photonMap;
uniform vec4 dive;
uniform vec2 fixtures;
uniform mat4 cameraWorld;
uniform mat4 toSun;
uniform mat4 deckSpace;
uniform vec2 lens;
uniform vec2 pixel;
uniform vec3 source;
uniform vec3 sunlight;
uniform vec4 condition;
float noise(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 eyePoint(vec2 uv,float z){return vec3((uv*2.-1.)*lens,1.)*z;}
vec3 deltaTo(vec2 uv,vec3 pos){
  uv=(floor(uv/pixel)+.5)*pixel;
  return eyePoint(uv,textureLod(distanceMap,uv,0.).x)-pos;
}
vec3 shorter(vec3 a, vec3 b){return abs(a.z)<abs(b.z)?a:b;}
float occlusion(float z,float seed) {
  if(z<=.01||z>55.)return 1.;
  vec2 uv=(floor(vUV/pixel)+.5)*pixel;
  vec3 pos=eyePoint(uv,textureLod(distanceMap,uv,0.).x);
  vec2 stepX=vec2(pixel.x*2.,0.),stepY=vec2(0.,pixel.y*2.);
  vec3 dx=shorter(deltaTo(uv+stepX,pos),-deltaTo(uv-stepX,pos));
  vec3 dy=shorter(deltaTo(uv+stepY,pos),-deltaTo(uv-stepY,pos));
  vec3 n=normalize(cross(dy,dx)+vec3(0.,0.,-.00000001));
  vec2 d=vec2(cos(seed*6.28),sin(seed*6.28));
  float occ=0.;
  float radius=clamp(.20+.035*z,.20,.75);
  vec2 extent=min(vec2(.16),vec2(radius)/(2.*lens*z));
  for(int i=0;i<18;i++){
    float f=(float(i)+.6)/18.;
    vec2 sampleUV=vUV+d*(f*f+.035)*extent;
    vec3 w=deltaTo(sampleUV,pos);
    float len=length(w);
    occ+=max(0.,dot(w,n)/max(.001,len)-.069)*(1.-smoothstep(.01,radius,len));
    d=mat2(-.73737,.67549,-.67549,-.73737)*d;
  }
  return max(.28,1.-occ*.164);
}
float visibility(vec3 clip){
  if(max(abs(clip.x),abs(clip.y))>.997)return 1.;
  vec2 coord=clip.xy*.5+.5;
  float depth=textureLod(visibilityMap,coord,0.).r;
  float expected=mix(clip.z*.5+.5,clip.z,condition.x);
  return smoothstep(-.00075,.00075,depth-expected+.00035);
}
float lit(vec3 p){return visibility((toSun*vec4(p,1.)).xyz);}
// Refract the solar direction by the air/water boundary. Project the
// submerged hull onto that ray, so rays are occluded by its actual motion.
float seaLight(vec3 pt, vec3 sunRay, float lod) {
  vec3 hit=pt-sunRay*(pt.y/sunRay.y);
  vec3 local=(deckSpace*vec4(hit,1.)).xyz;
  float nose=1.-.80*smoothstep(4.,12.,local.z);
  float side=abs(local.x)/max(.19,nose);
  float edge=max(side-2.75,abs(local.z-.38)-11.42);
  float openWater=smoothstep(-.71,.34,edge);
  vec2 uv=hit.xz/10.8+vec2(.009,.014)*dive.z;
  float caustic=textureLod(photonMap,uv,lod).r;
  float bounce=textureLod(photonMap,vec2(uv.y,-uv.x)*1.28+vec2(.17,.19),lod+.3).r;
  return (.11+openWater*.89)*(caustic*.87+.48*bounce);
}
float lamp(vec3 p,vec3 center){
  vec3 v=p-center;
  if(v.y>=0.)return 0.;
  float r=max(.035,-v.y*.81+.04);
  if(dot(v.xz,v.xz)>=r*r)return 0.;
  return (1.-smoothstep(.04,r,length(v.xz)))*exp(-abs(v.y)*2.3)*smoothstep(0.,.07,-v.y);
}
void main(){
  float z=texture2D(distanceMap,vUV).x;
  float jitter=noise(gl_FragCoord.xy);
  vec3 eye=cameraWorld[3].xyz;
  vec3 r=eyePoint(vUV,1.);
  vec3 ray=normalize(mat3(cameraWorld)*r);
  float rayScale=length(r);
  float limit=z>.01?min(z*rayScale,24.):24.;
  // The ocean shades submerged objects seen from above. This mask used
  // to overwrite the result of both occlusion and direct shadows.
  bool throughWater=dive.x<.5&&eye.y>.2&&z>.0&&(eye+ray*z*rayScale).y<-.18;
  float ao=1.;
  if(!throughWater)ao=occlusion(z,jitter);
  vec3 scatter=vec3(0.);
  if(dive.x>.5){
    float path=ray.y>.001?min(limit,max(.001,-eye.y/ray.y)):limit;
    if(condition.y>.01&&dive.w<100.){
      vec3 sunRay=-refract(-source,vec3(0.,1.,0.),.7502);
      float alpha=max(.0,dot(ray,sunRay));
      float beam=0.;
      for(int i=0;i<26;i++){
        float d=(float(i)+jitter)*path/26.;
        vec3 point=eye+ray*d;
        float focus=seaLight(point,sunRay,.86+.08*d);
        beam+=pow(focus,2.)*exp(.096*point.y-.067*d);
      }
      beam*=path/26.;
      scatter+=vec3(.10,.66,.84)*beam*(.032+.15*pow(alpha,6.))*condition.y;
      if(z>.01){
        vec3 point=eye+ray*limit;
        float focus=seaLight(point,sunRay,.02);
        float reflection=seaLight(point,normalize(vec3(-.4,.82,.17)),.21);
        float flux=pow(focus+.42*reflection,2.05)*exp(min(0.,point.y*.15)-.091*limit);
        scatter+=vec3(.29,1.02,1.27)*flux*.86*condition.y;
      }
    }
    if(dive.y>.5){
      float radius=length(r.xy-vec2(.035,-.052));
      float cone=(1.-smoothstep(.042,.385,radius));
      float distanceGlow=(1.-exp(-path*.35));
      scatter+=vec3(.27,.74,1.)*(.044*cone+.009*exp(-radius*3.0))*distanceGlow;
    }
  }else if((condition.y>.001||fixtures.x>.02) && condition.w>.5){
    // Clip to the volume occupied by the boat. A short ray from the galley
    // gets the same number of samples as a wide view along the saloon.
    vec3 origin=(deckSpace*vec4(eye,1.)).xyz;
    vec3 dir=mat3(deckSpace)*ray;
    vec3 inv=1./(dir+vec3(.000001));
    vec3 b0=(vec3(-3.8,.05,-11.8)-origin)*inv;
    vec3 b1=(vec3(3.8,5.3,11.6)-origin)*inv;
    vec3 nearB=min(b0,b1),farB=max(b0,b1);
    float entry=max(0.,max(max(nearB.x,nearB.y),nearB.z));
    float exitD=min(limit,min(min(farB.x,farB.y),farB.z));
    float stride=max(0.,exitD-entry)/42.;
    if(stride>.001){
      float forward=pow(max(dot(ray,source),0.),5.);
      vec3 startShadow=(toSun*vec4(eye,1.)).xyz;
      vec3 shadowRay=mat3(toSun)*ray;
      float extinction=1.;
      float ambientDensity=.002+condition.z*.008;
      float sunIntegral=0.;
      float lampIntegral=0.;
      for(int i=0;i<42;i++){
        float d=entry+(float(i)+jitter)*stride;
        vec3 q=origin+dir*d;
        float room=(1.-smoothstep(2.18,2.46,abs(q.x)))*(1.-smoothstep(5.83,6.15,abs(q.z+.49)))*smoothstep(1.38,1.65,q.y)*(1.-smoothstep(3.6,4.,q.y));
        if(fixtures.x>.02&&room>.02&&q.y<3.525){
          float cone=lamp(q,vec3(-.477,3.525,1.027))+lamp(q,vec3(.172,3.525,-4.233));
          lampIntegral+=cone;
        }
        if(condition.y>0.){
          float density=ambientDensity+room*.062;
          float trans=exp(-stride*density);
          sunIntegral+=extinction*(1.-trans)*visibility(startShadow+shadowRay*d);
          extinction*=trans;
        }
      }
      scatter+=vec3(.079,.047,.018)*lampIntegral*stride*fixtures.x;
      scatter+=sunIntegral*sunlight*(.48+forward*3.2)*condition.y;
    }
  }
  if(!throughWater && condition.w>.5 && z>.01 && z<42. && condition.y>.1){
    vec3 point=eye+ray*(z*rayScale-.012);
    vec3 local=(deckSpace*vec4(point,1.)).xyz;
    vec3 x=vec3(.036,0.,.012);
    vec3 y=vec3(-.013,.032,.012);
    float direct=.25*(lit(point+x)+lit(point-x)+lit(point+y)+lit(point-y));
    float cabin=(1.-smoothstep(2.15,2.35,abs(local.x)))*(1.-smoothstep(5.85,6.12,abs(local.z+.45)))*(1.-smoothstep(3.62,3.95,local.y));
    float shade=mix(.86,.61,cabin);
    ao*=mix(1.,mix(shade,1.,direct),smoothstep(.1,1.,condition.y));
  }
  vec3 color=texture2D(textureSampler,vUV).rgb;
  float glow=smoothstep(.76,1.,dot(color,vec3(.25,.6,.15)));
  gl_FragColor=vec4(scatter+color*glow*.17,ao);
}`
const finish = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D original;
uniform sampler2D depthMap;
uniform vec2 pixel;
uniform vec4 mood;
void main(){
  vec3 base=texture2D(original,vUV).rgb;
  float z=texture2D(depthMap,vUV).r;
  vec4 center=texture2D(textureSampler,vUV);
  vec3 haze=center.rgb*2.;
  float occlusion=center.a*3.;
  float sum=3.;
  for(int i=0;i<8;i++){
    float a=float(i)*.785398;
    vec2 d=vec2(cos(a),sin(a));
    vec2 uv=vUV+pixel*d*2.5;
    vec4 nearTap=texture2D(textureSampler,uv);
    // Clear depth has zero AO weight. Keep all haze taps unconditional,
    // and use explicit LOD for the single-level depth map in this branch.
    if(z>0.){
      float dz=abs(textureLod(depthMap,uv,0.).r-z);
      float weight=1.-smoothstep(.006,.038+.013*z,dz);
      occlusion+=nearTap.a*weight;
      sum+=weight;
    }
    haze+=nearTap.rgb*.65;
    haze+=texture2D(textureSampler,vUV+pixel*d*8.).rgb*.24;
    haze+=texture2D(textureSampler,vUV+pixel*d*21.).rgb*.11;
  }
  haze*=.1;
  float ao=mix(1.,occlusion/sum,smoothstep(.0,.04,z));
  float objectMask=step(.01,z);
  vec3 rgb=base*base*ao*ao;
  // Sunlight is added in linear space, retaining cool ambient in deep shade.
  float luma=dot(rgb,vec3(.24,.68,.08));
  float shade=1.-smoothstep(.016,.41,luma);
  vec3 tint=mix(vec3(1.),mix(vec3(1.13,1.018,.89),vec3(.82,.93,1.035),shade),mood.y*objectMask);
  rgb*=tint*mix(1.,mood.x*(1.+.18*smoothstep(.8,1.,ao)*mood.y),objectMask);
  rgb+=mix(haze,.52*haze+.48*center.rgb,mood.z)*(.31+.30*shade)*mood.w;
  rgb*=mix(vec3(1.),vec3(.6,.94,1.09),mood.z*objectMask);
  vec2 p=vUV*2.-1.;
  rgb*=1.-.092*dot(p,p);
  rgb=max(rgb,vec3(.0));
  rgb=pow(rgb,vec3(.5));
  vec3 film=rgb*(1.+.34*rgb)/(1.+.34*rgb*rgb);
  vec3 outColor=mix(rgb,film,.72);
  outColor=mix(outColor,(outColor-.37)*1.085+.349,objectMask);
  float y=dot(outColor,vec3(.23,.67,.1));
  gl_FragColor=vec4(mix(vec3(y),outColor,1.085),1.);
}`
export function buildLight(scene:Scene,camera:Camera,boat:TransformNode,sun:DirectionalLight,shadow:()=>ShadowGenerator|undefined){
  const engine=scene.getEngine()
  // Full float Z avoids quantization bands on gently sloped surfaces.
  const depth=scene.enableDepthRenderer(camera,false,true,Texture.NEAREST_SAMPLINGMODE,true).getDepthMap()
  const caustics=refractedLight(scene)
  const player=scene.getTransformNodeByName('Foot position')
  cameraDepthList(depth,scene.meshes.filter(m=>(m.layerMask & camera.layerMask)!==0&&(m.isDescendantOf(boat)||player&&m.isDescendantOf(player))&&!m.material?.needAlphaBlending()))
  Effect.ShadersStore['adriftMediumFragmentShader']=medium
  Effect.ShadersStore['adriftGradeFragmentShader']=finish
  const rays=new PostProcess('Light transport','adriftMedium',['cameraWorld','toSun','deckSpace','lens','pixel','source','sunlight','condition','dive','fixtures'],['distanceMap','visibilityMap','photonMap'],1,camera,Texture.BILINEAR_SAMPLINGMODE,engine,false,undefined,Constants.TEXTURETYPE_UNSIGNED_BYTE)
  rays.samples=4
  const precision=engine.getCaps().textureHalfFloatRender&&engine.getCaps().textureHalfFloatLinearFiltering?Constants.TEXTURETYPE_HALF_FLOAT:Constants.TEXTURETYPE_UNSIGNED_BYTE
  const grade=new PostProcess('Film','adriftGrade',['pixel','mood'],['original','depthMap'],.5,camera,Texture.BILINEAR_SAMPLINGMODE,engine,false,undefined,precision)
  const inverse=Matrix.Identity(),sunDirection=new Vector3()
  let mist=0,water=false,inside=false,sealed=false,late=0,lightLevel=1,exposure=1,elapsed=0,lampOn=false,diveDepth=0,glow=0
  rays.onApply=e=>{
    const caster=shadow()
    const lens=Math.tan(camera.fov*.5)
    boat.getWorldMatrix().invertToRef(inverse)
    sun.direction.scaleToRef(-1,sunDirection)
    e.setTexture('distanceMap',depth)
    e.setTexture('photonMap',caustics.tex)
    e.setFloat4('dive',water?1:0,lampOn?1:0,elapsed,diveDepth)
    e.setFloat2('fixtures',glow,0)
    e.setTexture('visibilityMap',caster?.getShadowMap()??depth)
    e.setMatrix('cameraWorld',camera.getWorldMatrix())
    e.setMatrix('deckSpace',inverse)
    e.setMatrix('toSun',caster?.getTransformMatrix()??Matrix.IdentityReadOnly)
    e.setVector3('source',sunDirection)
    e.setFloat3('sunlight',1.08,.95-late*.25,.78-late*.45)
    e.setFloat2('lens',lens*engine.getAspectRatio(camera),lens)
    e.setFloat2('pixel',1/engine.getRenderWidth(),1/engine.getRenderHeight())
    e.setFloat4('condition',engine.isNDCHalfZRange?1:0,lightLevel,mist,caster&&!water&&!sealed?1:0)
  }
  grade.onApply=e=>{
    e.setTextureFromPostProcess('original',rays)
    e.setTexture('depthMap',depth)
    e.setFloat2('pixel',1/engine.getRenderWidth(),1/engine.getRenderHeight())
    e.setFloat4('mood',exposure,water?0:.54+late*.42,water?1:0,water?.83:1)
  }
  return (dt:number,rain:number,submerged:boolean,cabin:boolean,time:number,depth:number,torch:boolean,lights:boolean,bell=false)=>{
    mist=rain;water=submerged;inside=cabin;sealed=bell
    elapsed=time;lampOn=torch;diveDepth=depth
    glow+=((lights?1:0)-glow)*(1-Math.exp(-dt*6.2))
    late=Math.min(1,Math.max(0,(.61+sun.direction.y)*2.25))
    lightLevel=Math.max(0,sun.intensity-.16)*.65
    // Match the float uniforms used by the underwater light pass.
    if(water&&depth<100)caustics.update(time,Math.fround(lightLevel)>Math.fround(.01)&&Math.fround(depth)<100)
    const target=water?1:inside?1.02:.96
    exposure+=(target-exposure)*(1-Math.exp(-dt*1.62))
  }
}
