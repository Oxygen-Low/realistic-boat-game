import {Constants, RawTexture, Texture, type Scene} from '@babylonjs/core'
import {WaveBand, oceanCellCount} from './spectrum'

// Forward trace bundles of light through a patch of wind waves. Where a curved
// surface focuses multiple paths onto one texel, the receiver sees a caustic.
export function refractedLight(scene:Scene) {
  const N=oceanCellCount, size=N*2
  const crest=new WaveBand(11,3.25,15,60241)
  const flux=new Float32Array(size*size)
  // The light integral reads one scalar. Keep the same precision in R8.
  const pixels=new Uint8Array(size*size)
  const tex=RawTexture.CreateRTexture(pixels,size,size,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE,Constants.TEXTURETYPE_UNSIGNED_BYTE)
  tex.wrapU=tex.wrapV=Texture.WRAP_ADDRESSMODE
  const slopes=new Float32Array(N*N*2)
  let sampleTime=-Infinity, uploaded=-Infinity
  function update(t:number,visible:boolean){
    // Keep the original cadence even in the dark, so the first lit frame
    // uses exactly the sample that would have been on the GPU at dawn.
    if(Math.abs(t-sampleTime)>=1/31)sampleTime=t
    if(!visible||uploaded===sampleTime)return
    crest.update(sampleTime*.59,()=>{})
    const a=crest.frames[0],b=crest.frames[1]
    flux.fill(0)
    for(let i=0;i<N*N;i++){
      for(let axis=0;axis<2;axis++){
        const j=i*4+1+axis
        slopes[i*2+axis]=(a[j]+crest.mix*(b[j]-a[j])-128)*.064
      }
    }
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){
      const i1=(i+1)%N,j1=(j+1)%N
      const n=(j*N+i)*2,r=(j*N+i1)*2,d=(j1*N+i)*2,q=(j1*N+i1)*2
      // Interpolate normals for 16 sub-rays to avoid a point-grid pattern.
      for(let y=0;y<4;y++){
        const v=y/4
        const sx=slopes[n]*(1-v)+slopes[d]*v,sy=slopes[n+1]*(1-v)+slopes[d+1]*v
        const dx=slopes[r]*(1-v)+slopes[q]*v-sx,dy=slopes[r+1]*(1-v)+slopes[q+1]*v-sy
        for(let x=0;x<4;x++){
          const fx=i*2+x*.5+sx+dx*x*.25,fy=j*2+y*.5+sy+dy*x*.25
          const ix=Math.floor(fx),iy=Math.floor(fy),u=fx-ix,w=fy-iy
          const x0=ix&(size-1),x1=(ix+1)&(size-1),y0=(iy&(size-1))*size,y1=((iy+1)&(size-1))*size
          flux[y0+x0]+=(1-u)*(1-w);flux[y0+x1]+=u*(1-w)
          flux[y1+x0]+=(1-u)*w;flux[y1+x1]+=u*w
        }
      }
    }
    for(let i=0;i<flux.length;i++){
      const f=Math.min(255,Math.max(0,flux[i]*19-22))
      pixels[i]=f
    }
    tex.update(pixels)
    uploaded=sampleTime
  }
  return {tex,update}
}
