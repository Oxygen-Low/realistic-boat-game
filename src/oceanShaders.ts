/** Shared source for the native WebGPU shader and the small WebGL2 fallback. */
const atmosphere = `
fn cloudNoise(p: vec3f) -> f32 {
  var i: vec3f = floor(p);
  var f: vec3f = fract(p);
  f = f*f*(vec3f(3.0)-2.0*f);
  var uv: vec2f = i.xy + vec2f(17.0,37.0)*i.z + f.xy + vec2f(0.5);
  var pair: vec2f = textureSampleLevel(turbulence,turbulenceSampler,uv/256.0,0.0).rg;
  return mix(pair.x,pair.y,f.z);
}
fn windFlow() -> vec3f {
  return vec3f(-0.009,-0.0008,0.004)*uniforms.weather.x+vec3f(24.5,16.2,9.8);
}
fn cloudMass(p: vec3f) -> f32 {
  var q: vec3f = p*vec3f(1.6,3.7,1.6)+windFlow();
  return cloudNoise(q)*0.605+cloudNoise(q*2.14)*0.26+cloudNoise(q*4.10)*0.135;
}
fn twilight(d: vec3f, level: f32) -> vec3f {
  // The second panorama provides the high-altitude dusk clouds. Match
  // its solar meridian and elevation with the live disc.
  var s: vec3f = uniforms.solar.xyz;
  var axis: vec2f = normalize(s.xz+vec2f(0.00001));
  var q: vec2f = vec2f(d.x*axis.y-d.z*axis.x,dot(d.xz,axis));
  var u: vec3f = vec3f(q.x*0.810+q.y*0.587,max(0.003,d.y)*clamp(0.107/s.y,0.42,1.65),q.y*0.810-q.x*0.587);
  var high: vec3f = textureSampleLevel(duskMap,duskMapSampler,u,level).rgb;
  return min(high,vec3f(6.5,4.2,1.95))*vec3f(0.185,0.146,0.147);
}
fn photo(d: vec3f, level: f32) -> vec3f {
  // Spectral colour grading of the real HDR cloud layer with a slow drift
  // across the sky. The disc and the dynamic lighting are added separately.
  var drift: f32 = uniforms.weather.x * 0.0017 - 0.70;
  var u: vec3f = vec3f(d.x * cos(drift) + d.z * sin(drift), max(d.y*1.48, 0.01),
                    d.z * cos(drift) - d.x * sin(drift));
  return min(textureSampleLevel(cloudMap, cloudMapSampler, u, level).rgb, vec3f(1.5));
}
fn sky(d: vec3f, level: f32) -> vec3f {
  var day: f32 = uniforms.solar.w;
  var rain: f32 = uniforms.weather.y;
  var low: f32 = uniforms.tint.w*day;
  var alt: f32 = max(d.y,0.0);
  var s: f32 = max(dot(d,uniforms.solar.xyz),0.0);
  var nearSun: f32 = exp((s-1.0)*6.5);
  var source: vec3f = photo(d,level);
  var cloud: f32 = smoothstep(0.48,0.98,source.r / max(source.b,0.01));
  var density: f32 = clamp((source.g-0.19)*0.95,0.0,1.0);
  var horizon: vec3f = mix(vec3f(0.53,0.73,0.85), vec3f(0.99,0.43,0.14),low*(0.23+0.77*nearSun));
  var zenith: vec3f = mix(vec3f(0.016,0.142,0.41), vec3f(0.029,0.084,0.22),low);
  var air: vec3f = mix(zenith,horizon,exp(-alt*4.6));
  var clouds: vec3f = mix(vec3f(0.19,0.255,0.37),vec3f(1.26,1.24,1.17),density);
  clouds = mix(clouds,clouds*vec3f(1.05,0.67,0.47),low*(0.46+0.54*nearSun));
  var base: vec3f = mix(air,clouds,cloud * smoothstep(0.003,0.092,alt)*0.88);
  var dusk: f32 = smoothstep(0.1,0.85,low)*0.79;
  if(dusk>0.0){ base = mix(base,twilight(d,level),dusk); }
  var veil: vec3f = mix(vec3f(0.23,0.29,0.36),vec3f(0.026,0.044,0.073),sqrt(alt));
  base = mix(base,veil*(0.45+0.96*density),rain);
  base = mix(vec3f(0.0016,0.0045,0.014) + base * 0.014, base,day);
  var glare: f32 = exp(70.0*(s-1.0))*0.18 + nearSun*0.11 + exp(1400.0*(s-1.0))*0.48;
  base += uniforms.tint.rgb*glare*(0.065+0.935*day)*(1.0-rain)*uniforms.trail.z;
  return base;
}
fn cumulus(d: vec3f, behind: vec3f) -> vec3f {
  var coverage: f32 = 0.91*smoothstep(0.018,0.127,d.y);
  if(coverage==0.0){ return behind; }
  var sunPos: vec3f = uniforms.solar.xyz;
  var day: f32 = uniforms.solar.w;
  var wet: f32 = uniforms.weather.y;
  var low: f32 = uniforms.tint.w*day;
  var forwardScatter: f32 = exp((dot(sunPos,d)-1.0)*18.0);
  var cutoff: f32 = 0.518-wet*0.176;
  var shadowColor: vec3f = mix(vec3f(0.17,0.202,0.265),vec3f(0.059,0.053,0.092),low);
  var lightColor: vec3f = mix(vec3f(1.21,1.18,1.13),vec3f(1.19,0.50,0.23),low);
  var remaining: f32 = 1.0;
  var result: vec3f = vec3f(0.0);
  var view: vec3f = d*(1.32/(d.y+0.14));
  for(var c: i32=0; c<8; c++){
    var t: f32 = (f32(c)+0.5)*0.125;
    var pos: vec3f = view*(0.976+t*0.048) + vec3f(0.0,(t-0.5)*0.268,0.0);
    var density: f32 = cloudMass(pos) - cutoff - 0.48*(t-0.47)*(t-0.47);
    if(density>-0.12){
      var q: vec3f = pos*vec3f(1.6,3.7,1.6)+windFlow();
      density += (cloudNoise(q*9.1)-0.5)*0.127+(cloudNoise(q*19.1)-0.5)*0.072+(cloudNoise(q*49.0)-0.5)*0.047;
      var opacity: f32 = 1.0-exp(-max(0.0,density)*5.75);
      if(opacity==0.0){ continue; }
      var shadow: f32 = cloudMass(pos+sunPos*0.15)-cutoff;
      var edge: f32 = clamp(0.63-4.4*shadow+0.38*t-1.15*density,0.0,1.0);
      var c0: vec3f = mix(shadowColor,lightColor,edge*edge*(1.0-wet*0.92));
      c0 += uniforms.tint.rgb*(forwardScatter*1.32*edge)*(1.0-wet);
      c0 *= (0.033+0.967*day)*(1.0-0.4*wet);
      result += remaining*opacity*c0;
      remaining *= 1.0-opacity;
    }
  }
  return mix(behind,result+behind*remaining,coverage);
}
fn haze(d: vec3f) -> vec3f {
  if(uniforms.solar.w==0.0 || uniforms.weather.y==1.0 || uniforms.trail.z==0.0){ return vec3f(0.0); }
  // Single scattering through a layer of marine haze below the clouds.
  // Trace a light ray from each sample towards the sun to find its cloud
  // occlusion, then integrate in-scattering and optical depth front to back.
  var ray: vec3f = uniforms.solar.xyz;
  var mu: f32 = clamp(dot(ray,d),0.0,1.0);
  var lengthScale: f32 = 1.0/max(0.176,d.y);
  var transmission: f32 = 1.0;
  var radiance: f32 = 0.0;
  for(var stepIndex: i32=0; stepIndex<12; stepIndex++){
    var samplePoint: vec3f = d * ((f32(stepIndex)+0.5) /12.0 * lengthScale);
    var path: vec3f = normalize(samplePoint + ray * ((1.0-samplePoint.y)/max(0.026,ray.y)));
    var cover: f32 = cloudMass(path*(1.32/(0.14+path.y)));
    var shadow: f32 = smoothstep(0.473,0.558,cover);
    var opacity: f32 = exp(-samplePoint.y*1.2) * lengthScale * 0.030;
    radiance += transmission*opacity*(1.0-shadow*0.93);
    transmission *= 1.0-opacity;
  }
  // Small gaps in the distant cloud layer cast angularly coherent rays.
  // Fade out this approximation right at the disc to keep it anti-aliased.
  var fraction: f32 = smoothstep(0.65,0.93,mu)*(1.0-smoothstep(0.993,1.0,mu));
  var rays: f32 = 1.0;
  if(fraction>0.0){
    var tangent: vec3f = normalize(d-mu*ray+vec3f(0.000001));
    var gap: f32 = 0.76*cloudNoise(tangent*5.25+windFlow()) + 0.24*cloudNoise(tangent*11.0+windFlow());
    rays = mix(0.22,1.19,smoothstep(0.27,0.69,gap));
  }
  var phaseFunction: f32 = 0.183 / pow(1.61-1.50*mu,1.35);
  return uniforms.tint.rgb * radiance * phaseFunction * uniforms.solar.w * (1.0-uniforms.weather.y)*mix(1.0,rays,fraction)*uniforms.trail.z;
}
fn film(c: vec3f) -> vec3f {
  var x: vec3f = max(c,vec3f(0.0));
  // Gentle shoulder that preserves detail in sun glints and foam.
  return pow(x/(vec3f(0.9)+x*0.64),vec3f(0.454545));
}
fn hash3(p: vec3f) -> f32 {
  var q: vec3f = fract(p*0.1031);
  q += vec3f(dot(q,q.zyx+vec3f(31.32)));
  return fract((q.x+q.y)*q.z);
}
fn deep(dir: vec3f, limit: f32) -> vec3f {
  var waterDepth: f32 = max(uniforms.eye.w,0.0);
  var upward: f32 = max(0.0,0.5+0.5*dir.y);
  var c: vec3f = mix(vec3f(0.00009,0.0017,0.011), vec3f(0.0013,0.123,0.296), pow(upward,2.64));
  // Refract sunlight into the volume. March only through water, projecting
  // each sample up the refracted light vector to the moving FFT wave field.
  var light: vec3f = -refract(-uniforms.solar.xyz,vec3f(0.0,1.0,0.0),0.75019);
  var cone: f32 = clamp(dot(dir,light),0.0,1.0);
  var span: f32 = min(28.0,limit);
  var layers: f32 = 0.0;
  if(cone>0.0 && waterDepth<270.0 && uniforms.trail.z>0.0){
    for(var i: i32 = 0; i<16; i++){
      var dist: f32 = (f32(i)+0.5)*span*0.0625;
      var p: vec3f = uniforms.eye.xyz + dir*dist;
      var hit: vec2f = p.xz-light.xz*(p.y/light.y);
      var uv: vec2f = hit/54.0+uniforms.offsets.xy;
      var caustic: vec4f = mix(textureSampleLevel(macroA,macroASampler,uv,0.25),
        textureSampleLevel(macroB,macroBSampler,uv,0.25),uniforms.waves.x);
      // Converging wave crests (negative Laplacian) focus light into shafts.
      var focus: f32 = smoothstep(0.555,0.789,caustic.a*0.73+caustic.r*0.27);
      layers += focus*exp(-0.056*dist);
    }
  }
  var beam: f32 = layers * min(1.0,span*0.14) * (0.091*pow(cone,1.38)+0.095*pow(cone,8.0));
  var corona: f32 = 0.39*exp((cone-1.0)*16.0)+0.8*exp((cone-1.0)*97.0);
  c += vec3f(0.168,0.72,0.92)*(beam+corona)*uniforms.trail.z*(1.0-0.89*uniforms.weather.y);
  return c * (0.035 + 0.965*uniforms.solar.w) * exp(-waterDepth*vec3f(0.068,0.038,0.027));
}
`

const skyVertex = `
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.direction = vertexInputs.position;
  var p: vec4f = uniforms.viewProjection * vec4f(uniforms.eye.xyz + vertexInputs.position*50.0,1.0);
  vertexOutputs.position = vec4f(p.xy,p.w*0.9999999,p.w);
}
`
const skyFragment = `
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  var dir: vec3f = normalize(fragmentInputs.direction);
  var color: vec3f;
  if(uniforms.eye.w>=0.0) {
    color=deep(dir,30.0);
  } else {
    color=sky(dir,0.0);
    if(dir.y>0.0) {
      var rain: f32 = uniforms.weather.y;
      var day: f32 = uniforms.solar.w;
      if(day<1.0 && rain<1.0){
        var stars: vec3f = dir*310.0;
        var mag: f32 = hash3(floor(stars));
        var pointStar: f32 = 1.0-smoothstep(0.0,0.43,distance(fract(stars),vec3f(0.5)));
        color += vec3f((1.0-day)*(1.0-rain)*smoothstep(0.992,1.0,mag)*pointStar*max(dir.y,0.0)*2.8);
      }
      var d: f32 = distance(dir,uniforms.solar.xyz);
      var disc: f32 = 1.0-smoothstep(0.008,0.0089,d);
      color = cumulus(dir,color) + haze(dir);
      color += uniforms.tint.rgb*disc*(1.0-rain)*(1.2+day*16.0)*uniforms.trail.z;
    }
  }
  fragmentOutputs.color = vec4f(film(color),1.0);
}
`

const seaVertex = `
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  var pos: vec2f = vertexInputs.position.xz + uniforms.eye.xz;
  var dist: f32 = length(vertexInputs.position.xz);
  var uv: vec2f = pos/54.0+uniforms.offsets.xy;
  var smallUV: vec2f = pos/7.0+uniforms.offsets.zw;
  var a: f32 = mix(textureSampleLevel(macroA,macroASampler,uv,0.0).r,
               textureSampleLevel(macroB,macroBSampler,uv,0.0).r, uniforms.waves.x)-0.5;
  var b: f32 = mix(textureSampleLevel(microA,microASampler,smallUV,0.0).r,
               textureSampleLevel(microB,microBSampler,smallUV,0.0).r, uniforms.waves.y)-0.5;
  var phases: vec2f = vec2f(dot(pos,vec2f(0.127,0.103)),dot(pos,vec2f(0.238,-0.058))) + uniforms.swell.xy;
  var h: f32 = dot(sin(phases),uniforms.swell.zw);
  h += a*(1.0+a*0.52)*uniforms.waves.z*(1.0-smoothstep(100.0,610.0,dist));
  h += b*uniforms.waves.w*(1.0-smoothstep(8.0,30.0,dist));
  h *= 1.0-smoothstep(200.0,1250.0,dist);
  var worldPos: vec3f = vec3f(pos.x,h,pos.y);
  vertexOutputs.direction = worldPos-uniforms.eye.xyz;
  var p: vec4f = uniforms.viewProjection * vec4f(worldPos,1.0);
  vertexOutputs.position = vec4f(p.xy,min(p.z,p.w*0.9999994),p.w);
}
`

const seaFragment = `
// Reflection of the moving cloud volume. A sharp direction preserves the
// horizon and small clouds, a second wider lobe captures unresolved ripples.
fn reflectedLight(r: vec3f, rough: f32) -> vec3f {
  var sharp: vec3f = sky(r,0.85+rough*1.4);
  var high: vec3f = photo(r,4.1);
  var warm: f32 = uniforms.tint.w*uniforms.solar.w;
  var broad: vec3f = high*vec3f(0.74,0.86,1.0);
  if(warm>0.0){ broad=mix(broad,twilight(r,4.0),warm); }
  broad *= (0.017+0.983*uniforms.solar.w)*(1.0-0.80*uniforms.weather.y);
  var cloudWeight: f32 = smoothstep(0.024,0.142,r.y);
  if(cloudWeight>0.0){
    var mask: f32 = smoothstep(0.47,0.72,cloudMass(r*(1.32/(r.y+0.14))));
    var sunbeams: f32 = exp(6.0*(dot(r,uniforms.solar.xyz)-1.0));
    var lit: vec3f = mix(vec3f(0.152,0.198,0.271),uniforms.tint.rgb*1.19,sunbeams*0.82);
    lit *= (0.013+0.987*uniforms.solar.w)*(1.0-uniforms.weather.y*0.78);
    sharp=mix(sharp,lit,mask*cloudWeight*0.72);
  }
  return mix(sharp,broad,0.12+0.29*rough);
}
// View-space depth projection. Refract the surface ray, estimate its travel
// length in water, then sample submerged geometry at the displaced location.
fn transmittedLight(p: vec3f, incident: vec3f, n: vec3f, scattering: vec3f, light: f32) -> vec3f {
  var ray: vec3f = refract(incident,n,0.75019);
  var hit: vec4f = uniforms.viewProjection*vec4f(p,1.0);
  var along: vec4f = uniforms.viewProjection*vec4f(ray,0.0);
  var uv0: vec2f = 0.5*hit.xy/hit.w + vec2f(0.5);
  var z0: f32 = textureSampleLevel(metricDepth,metricDepthSampler,uv0,0.0).r;
  var travel: f32 = clamp((z0-hit.w)/max(0.29,along.w),0.16,4.8);
  var bend: vec4f = hit + along*travel;
  var duv: vec2f = 0.5*(bend.xy/bend.w - hit.xy/hit.w);
  var uv1: vec2f = uv0 + clamp(duv,vec2f(-0.092),vec2f(0.092))*0.53;
  var actual: f32 = textureSampleLevel(metricDepth,metricDepthSampler,uv1,0.0).r;
  var path: f32 = (actual-hit.w)/max(0.29,along.w);
  var edge: vec2f = min(uv1,vec2f(1.0)-uv1);
  var depthWeight: f32 = smoothstep(-0.02,0.26,path)*(1.0-smoothstep(7.5,12.0,path));
  if(depthWeight==0.0){ return scattering; }
  var rgb: vec4f = textureSampleLevel(submerged,submergedSampler,uv1,0.0);
  var weight: f32 = depthWeight*rgb.a;
  weight *= smoothstep(0.0,0.016,min(edge.x,edge.y));
  var extinction: vec3f = exp(-vec3f(0.74,0.224,0.147)*max(path,0.0));
  var seabed: vec3f = pow(max(vec3f(0.0),rgb.rgb),vec3f(2.2))*vec3f(0.66,1.04,1.14);
  seabed += vec3f(0.001,0.014,0.025)*light;
  return mix(scattering,seabed,extinction*weight);
}
// Keep discard in the fragment entry point. ANGLE on D3D11 can lose the
// WebGL context when compiling this branch inside a returning helper.
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  var dir: vec3f = normalize(fragmentInputs.direction);
  var dist: f32 = length(fragmentInputs.direction);
  var p: vec3f = fragmentInputs.direction + uniforms.eye.xyz;
  var local: vec3f = (uniforms.boatInv*vec4f(p,1.0)).xyz;
  if(uniforms.advect.w < -1.0 && length(local.xz-uniforms.advect.zw)<1.53){ discard; }
  var bow: f32 = clamp((local.z-4.0)/8.0,0.0,1.0);
  var stern: f32 = min(0.0,local.z+7.0);
  var halfWidth: f32 = (3.14-3.085*pow(bow,2.68)-0.022*stern*stern);
  var keelScale: f32 = min(0.932,min(0.904 + (local.y+0.20)*0.248,0.74+(local.y+0.88)*1.26));
  if(uniforms.eye.w<0.0 && local.z > -10.67 && local.z<11.9 && abs(local.x)<halfWidth*keelScale){ discard; }

  var timeSec: f32 = uniforms.weather.x;
  var rain: f32 = uniforms.weather.y;
  var wind: f32 = uniforms.weather.z;
  var speed: f32 = abs(uniforms.weather.w);
  var day: f32 = uniforms.solar.w;
  var uv: vec2f = p.xz/54.0 + uniforms.offsets.xy;
  var smallUV: vec2f = p.xz/7.0 + uniforms.offsets.zw;
  var lodA: f32 = clamp(log2(dist*0.018),0.0,5.0);
  var lodB: f32 = clamp(log2(dist*0.105),0.0,6.0);
  var a: vec4f = mix(textureSampleLevel(macroA,macroASampler,uv,lodA),
                    textureSampleLevel(macroB,macroBSampler,uv,lodA), uniforms.waves.x)-vec4f(0.5);
  var b: vec4f = mix(textureSampleLevel(microA,microASampler,smallUV,lodB),
                    textureSampleLevel(microB,microBSampler,smallUV,lodB), uniforms.waves.y)-vec4f(0.5);
  // Above the surface, the same samples also shape the foam.
  var fineWeight: f32 = 1.0-smoothstep(6.0,21.0,dist);
  var c: vec4f = vec4f(0.0);
  if(uniforms.eye.w<0.0 || fineWeight>0.0){
    var fineUV: vec2f = vec2f(smallUV.y,-smallUV.x)*7.0 + vec2f(0.08,0.13)*timeSec + a.gb*0.027;
    c = mix(textureSampleLevel(microA,microASampler,fineUV,lodB+1.0),
            textureSampleLevel(microB,microBSampler,fineUV,lodB+1.0),uniforms.waves.y)-vec4f(0.5);
  }
  var phases: vec2f = vec2f(dot(p.xz,vec2f(0.127,0.103)),dot(p.xz,vec2f(0.238,-0.058))) + uniforms.swell.xy;
  var slopes: vec2f = cos(phases)*uniforms.swell.zw;
  var grad: vec2f = slopes.x*vec2f(0.127,0.103) + slopes.y*vec2f(0.238,-0.058);
  grad += a.gb * (1.0+a.r*1.04) * uniforms.waves.z * 0.47;
  grad += b.gb * uniforms.waves.w * 3.64;
  grad += vec2f(-c.b,c.g) * (0.077+0.15*wind+0.09*rain)*fineWeight;
  var resolved: vec2f = grad;
  if(uniforms.eye.w<0.0) {
    // Crosswind capillary ripples. Shear by longer waves to break up the
    // tiled FFT patch and let fine detail fall off with the pixel footprint.
    var footprint: f32 = dist/max(0.19,abs(dir.y));
    var fullWeight: f32 = 1.0-smoothstep(33.0,164.0,footprint);
    if(fullWeight>0.0){
      var gust: f32 = 0.46+0.58*cloudNoise(vec3f(uv*3.7,timeSec*0.19));
      var crossUV: vec2f = vec2f(smallUV.x*0.8+smallUV.y*1.6,smallUV.y*0.8-smallUV.x*1.6);
      crossUV += a.gb*0.041+vec2f(-0.014,0.009)*timeSec;
      var detail: vec2f = mix(textureSampleLevel(microA,microASampler,crossUV,max(0.0,lodB-0.35)).gb,
        textureSampleLevel(microB,microBSampler,crossUV,max(0.0,lodB-0.35)).gb,uniforms.waves.y)-vec2f(0.5);
      grad += (vec2f(detail.x-2.0*detail.y,detail.y+2.0*detail.x)*0.447) * (0.14+wind*0.16) * gust * fullWeight;
      grad += vec2f(-c.b,c.g)*(0.13+wind*0.11)*gust*(1.0-smoothstep(10.0,53.0,footprint));
    }
    var rippleWeight: f32 = 1.0-smoothstep(2.0,13.0,footprint);
    if(rippleWeight>0.0){
      var rippleUV: vec2f = smallUV*21.0 + a.gb*0.086 - vec2f(0.265,0.425)*timeSec;
      var ripple: vec2f = mix(textureSampleLevel(microA,microASampler,rippleUV,lodB+1.0).gb,
        textureSampleLevel(microB,microBSampler,rippleUV,lodB+1.0).gb,uniforms.waves.y)-vec2f(0.5);
      grad += ripple*rippleWeight*(0.043+wind*0.084);
    }
  }
  var n: vec3f = normalize(vec3f(-grad.x,1.0,-grad.y));
  var sunDir: vec3f = uniforms.solar.xyz;
  var lighting: f32 = (0.04+day*0.96)*(1.0-rain*0.70);
  if(uniforms.eye.w>=0.0) {
    // Snell's window. At grazing incidence both Fresnel components go to
    // unity, with total internal reflection outside the refracted sky cone.
    var transmitted: vec3f = refract(dir,-n,1.333);
    var under: vec3f = deep(dir,dist);
    var waterRefl: vec3f = reflect(dir,n);
    var underside: vec3f = vec3f(0.0012,0.064,0.157)*lighting*pow(1.0-abs(waterRefl.y),2.3);
    var through: vec3f = vec3f(0.0);
    if(dot(transmitted,transmitted)>0.01) {
      var ci: f32 = clamp(dot(dir,n),0.001,1.0);
      var ct: f32 = clamp(dot(transmitted,n),0.001,1.0);
      var rs: f32 = (1.333*ci-ct)/(1.333*ci+ct);
      var rp: f32 = (ci-1.333*ct)/(ci+1.333*ct);
      var fres: f32 = (rs*rs+rp*rp)*0.5;
      var angle: f32 = clamp(dot(transmitted,sunDir),0.0,1.0)-1.0;
      var hot: f32 = (16.0*exp(angle*2610.0)+1.75*exp(angle*192.0))*lighting*uniforms.trail.z;
      var radiance: vec3f = sky(transmitted,1.0)*1.53 + uniforms.tint.rgb * hot;
      through = radiance*(1.0-fres);
      underside *= fres;
    }
    var absorption: vec3f = exp(-dist * vec3f(0.238,0.081,0.059));
    fragmentOutputs.color = vec4f(film(under + (through+underside)*absorption),1.0);
  } else {
    var viewDir: vec3f = -dir;
    var nv: f32 = clamp(dot(n,viewDir),0.001,1.0);
    var refl: vec3f = reflect(dir,n);
    refl = normalize(vec3f(refl.x,abs(refl.y),refl.z));
    var rough: f32 = clamp(0.12+wind*0.37+rain*0.29+0.18*smoothstep(35.0,550.0,dist),0.0,1.0);
    var ctAir: f32 = sqrt(1.0-0.56278*(1.0-nv*nv));
    var fs: f32 = (nv-1.333*ctAir)/(nv+1.333*ctAir);
    var fp: f32 = (1.333*nv-ctAir)/(1.333*nv+ctAir);
    var fresnel: f32 = min(0.94,0.5*(fs*fs+fp*fp))*(1.0-0.21*rough);
    var reflectColor: vec3f = reflectedLight(refl,rough);
    var vessel: f32 = 0.0;
    if (uniforms.trail.w>0.5 && dist<62.0) {
      var rangeHull: f32 = max(abs(local.x)-halfWidth,abs(local.z)-10.5);
      var longNormal: vec3f = normalize(vec3f(-resolved.x,1.0,-resolved.y));
      var mirrorDir: vec3f = mix(reflect(dir,longNormal),refl,0.34);
      var toward: vec3f = p + mirrorDir*clamp(rangeHull*0.45,0.32,3.5);
      toward.y=-toward.y;
      var mirrorClip: vec4f = uniforms.viewProjection * vec4f(toward,1.0);
      var samplePos: vec2f = (mirrorClip.xy/mirrorClip.w)*0.5+vec2f(0.5);
      var hull: vec4f = textureSampleLevel(hullMap,hullMapSampler,samplePos,0.0);
      var edge: vec2f = min(samplePos,vec2f(1.0)-samplePos);
      vessel = hull.a*smoothstep(0.0,0.03,min(edge.x,edge.y))*(1.0-smoothstep(47.0,62.0,dist));
      reflectColor = mix(reflectColor,pow(hull.rgb,vec3f(2.2)),vessel);
    }

    // Water absorbs red wavelengths first. Light scattered by wave crests
    // makes the backlit side of sharp swells appear translucent green.
    var heightScale: f32 = a.r+b.r*0.28+0.03*sin(phases.x);
    var scatter: f32 = max(0.0,dot(sunDir,dir))*smoothstep(-0.04,0.35,heightScale);
    var body: vec3f = mix(vec3f(0.001,0.014,0.047),vec3f(0.0008,0.033,0.096),nv);
    var subsurface: f32 = clamp(dot(n,sunDir)*0.7 + heightScale + 0.34,0.0,1.0);
    body += vec3f(0.0008,0.050,0.062)*pow(subsurface,2.2);
    body += vec3f(0.002,0.126,0.135)*scatter;
    body *= lighting * clamp(0.81+heightScale*2.08,0.34,1.55);
    if(uniforms.trail.w>0.5 && dist<36.0 && nv>0.07){
      body=transmittedLight(p,dir,n,body,lighting);
    }
    var color: vec3f = mix(body,reflectColor,fresnel);
    // Two normalized GGX lobes. Broaden unresolved facets with distance.
    var ndh: f32 = clamp(dot(n,normalize(viewDir+sunDir)),0.0,1.0);
    var nl: f32 = max(0.0,dot(n,sunDir));
    var alpha: f32 = 0.012+rough*0.044+smoothstep(15.0,120.0,dist)*0.013;
    var aa: f32 = alpha*alpha;
    var ggx: f32 = aa/(3.14159*pow(1.0+ndh*ndh*(aa-1.0),2.0));
    var sheen: f32 = 0.017/(3.14159*pow(1.0-ndh*ndh*0.983,2.0));
    var visibility: f32 = nl/(nl+alpha)*(nv/(nv+alpha));
    var glint: f32 = (ggx*0.041+sheen*0.050)*visibility;
    color += uniforms.tint.rgb*glint*(day+0.035)*(1.0-rain)*(0.18+fresnel)*(1.0-vessel)*uniforms.trail.z;

    // Advected wake cross-sections, bow spray and naturally breaking waves.
    var churn: f32 = textureSampleLevel(trailMap,trailMapSampler,p.xz/192.0+uniforms.trail.xy+a.gb*0.01,0.0).r;
    var sideDist: f32 = abs(local.x)-halfWidth;
    var rim: f32 = exp(-abs(sideDist)*1.7)*smoothstep(-11.0,-9.0,local.z)*(1.0-smoothstep(10.0,11.8,local.z));
    var forwardSpeed: f32 = smoothstep(0.6,6.0,speed);
    var spray: f32 = rim*(0.12+forwardSpeed*0.92);
    // A pressure wave peels off each shoulder. Aerated water stays turquoise
    // underneath the higher-frequency white bubbles as the wake dissipates.
    var aft: f32 = max(0.0,8.8-local.z);
    var bowTrail: f32 = abs(abs(local.x)-(2.26+aft*0.185));
    spray += forwardSpeed*(1.0-smoothstep(0.0,1.14+0.03*aft,bowTrail+a.g))*
      smoothstep(0.0,2.0,aft)*(1.0-smoothstep(14.0,36.0,aft))*0.72;
    var tips: f32 = smoothstep(0.22,0.56,a.a+0.74*a.r+0.48*b.a) * smoothstep(0.16,0.7,wind);
    var bubble: f32 = b.r*0.66 + c.r*0.72 + b.a*0.40 + c.a*0.59;
    color *= 1.0-0.58*rim;
    var pressure: f32 = min(1.26,churn+spray+tips);
    if(pressure>0.016){
      var worldUV: vec2f = p.xz + uniforms.advect.xy;
      var patches: f32 = cloudNoise(vec3f(worldUV*2.0+a.gb,timeSec*0.48));
      var fineFoam: f32 = cloudNoise(vec3f(worldUV*13.0+b.gb,timeSec*1.3));
      var bubbles: f32 = (patches-0.5)*0.75 + (fineFoam-0.5)*0.63 + bubble*0.85;
      var foam: f32 = smoothstep(0.24,1.28,pressure*(0.78+bubbles*1.24));
      var white: vec3f = vec3f(0.61,0.779,0.86)*lighting*(0.48+0.51*patches+0.24*dot(n,sunDir));
      var froth: vec3f = vec3f(0.014,0.255,0.315)*lighting*(0.45+1.28*patches);
      color=mix(color,froth,smoothstep(0.05,1.0,pressure)*0.63);
      color=mix(color,white,foam);
    }
    var mist: f32 = 1.0-exp(-dist*(0.00067+rain*rain*0.010));
    color = mix(color,sky(normalize(vec3f(dir.x,0.012,dir.z)),3.0)*0.76,mist);
    fragmentOutputs.color = vec4f(film(color),1.0);
  }
}
`

export const oceanUniforms = ['viewProjection','boatInv','weather','solar','eye','waves','offsets','swell','tint','trail','advect']
export const oceanSamplers = ['cloudMap','microA','microB','macroA','macroB','trailMap','hullMap','duskMap','turbulence','submerged','metricDepth']

// The fallback uses the same function bodies and constants. Only the
// declarations, stage interfaces and texture sampling syntax differ.
export function oceanSource(gpu: boolean, isSky: boolean, vertex: boolean) {
  const uniforms = oceanUniforms.map((name,i)=>'uniform '+name+': '+(i<2?'mat4x4f':'vec4f')+';').join('\n')
  const samplers = oceanSamplers.map(name => 'var '+name+'Sampler: sampler;\nvar '+name+': texture_'+(name==='cloudMap'||name==='duskMap'?'cube':'2d')+'<f32>;').join('\n')
  const source = [uniforms,samplers,'varying direction: vec3f;',vertex?'attribute position: vec3f;':atmosphere,
    isSky ? (vertex?skyVertex:skyFragment) : (vertex?seaVertex:seaFragment)].join('\n')
  return gpu?source:fallback(source)
}

export function particleSource(gpu:boolean,vertex:boolean) {
  const source=`
varying intensity: f32;
varying corner: vec2f;
uniform solar: vec4f;
uniform eye: vec4f;
uniform weather: vec4f;
uniform windOrigin: vec4f;
uniform boatInv: mat4x4f;
uniform viewProjection: mat4x4f;
`+(vertex?`
attribute position: vec3f;
attribute uv: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  var uv0: vec2f = vertexInputs.uv;
  var seed: vec3f = vertexInputs.position;
  var t: f32 = uniforms.weather.x;
  var eyePos: vec3f = uniforms.eye.xyz;
  var strength: f32 = uniforms.weather.y*0.33;
  var offset: vec3f = vec3f(uniforms.windOrigin.x,0.0,uniforms.windOrigin.y);
  var flow: vec3f = vec3f(0.55+4.3*uniforms.weather.z,-14.8-seed.z*5.0,1.27);
  var volume: f32 = 28.0;
  var scale: vec2f = vec2f(0.006,0.11+0.12*seed.x);
  var axis: vec3f = normalize(flow);
  if(uniforms.eye.w>=0.0) {
    flow=vec3f(0.018,-0.022+0.018*seed.x,-0.012);
    scale=vec2f(0.006+0.012*seed.y*seed.y);
    volume=12.0;
    offset=vec3f(uniforms.windOrigin.z,0.0,uniforms.windOrigin.w);
    strength=(0.12+0.48*seed.y)*exp(-uniforms.eye.w*0.034);
    axis=vec3f(0.0,1.0,0.0);
  }
  var delta: vec3f = (fract(seed+(flow*t-eyePos-offset)/volume)-vec3f(0.5))*volume;
  var pos: vec3f = eyePos+delta;
  var side: vec3f = normalize(cross(delta,axis));
  var local: vec3f = (uniforms.boatInv*vec4f(pos,1.0)).xyz;
  var dist: f32 = length(delta);
  strength *= smoothstep(0.38,1.75,dist) * (1.0-smoothstep(0.27*volume,0.5*volume,dist));
  if(abs(local.x)<2.45 && local.z > -6.6 && local.z < 5.58 && local.y < 4.0) { strength=0.0; }
  if(uniforms.eye.w<0.0 && pos.y<0.0) { strength=0.0; }
  if(uniforms.eye.w>=0.0) {
    axis=normalize(cross(side,delta));
    var incoming: vec3f = -refract(-uniforms.solar.xyz,vec3f(0.0,1.0,0.0),0.75019);
    var glint: f32 = max(dot(normalize(delta),incoming),0.0);
    strength *= (0.52+0.78*glint*glint)*(0.8+0.2*cos(t*1.9+seed.x*33.0));
    scale *= 1.0+0.48*(1.0-smoothstep(0.4,1.1,dist));
  }
  pos += side*uv0.x*scale.x + axis*uv0.y*scale.y;
  vertexOutputs.intensity=strength;
  vertexOutputs.corner=uv0;
  vertexOutputs.position=uniforms.viewProjection*vec4f(pos,1.0);
}
`:`
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  var alpha: f32 = (1.0-smoothstep(0.0,1.0,length(fragmentInputs.corner))) * fragmentInputs.intensity;
  fragmentOutputs.color=vec4f(vec3f(0.78,0.89,0.96)*(0.36+uniforms.solar.w*0.64),alpha);
}
`)
  return gpu ? source : fallback(source)
}
function fallback(source:string) {
  return 'precision highp float;\n'+source
    .replace(/var \w+Sampler: sampler;/g,'')
    .replace(/var (\w+): texture_(2d|cube)<f32>;/g,(_,n,t)=>'uniform sampler'+(t==='2d'?'2D':'Cube')+' '+n+';')
    .replace(/@(vertex|fragment)\s+fn main[^\{]+/g,'void main() ')
    .replace(/fn (\w+)\(([^)]*)\) -> (\w+)/g,'$3 $1($2)')
    .replace(/(\w+): (\w+)/g,'$2 $1')
    .replace(/\bvar /g,'').replace(/\bvec([234])f/g,'vec$1')
    .replace(/\bmat4x4f/g,'mat4').replace(/\bi32/g,'int').replace(/\bf32/g,'float')
    .replace(/textureSampleLevel\((\w+),\s*\w+Sampler,/g,'textureLod($1,')
    .replace(/vertexOutputs.position/g,'gl_Position').replace(/fragmentOutputs.color/g,'gl_FragColor')
    .replace(/(uniforms|vertexInputs|fragmentInputs|vertexOutputs)\./g,'')
}
