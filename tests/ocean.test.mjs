import test from 'node:test'
import assert from 'node:assert/strict'
import {WaveBand,oceanBands,oceanCellCount as n} from '../src/spectrum.ts'
import {prefetchWaves} from '../src/wavePrefetch.ts'

const band = () => new WaveBand(54,13,16,32713)

test('Ocean buoyancy data and shader texels agree at grid points, including negative coordinates',()=>{
  const wave=band()
  wave.update(3,()=>{})
  let total=0
  for(let i=0;i<n*n;i++){
    const x=(i%n-n)*54/n
    const z=Math.floor(i/n)*54/n
    const h=wave.height(x,z)
    assert.equal(h,wave.frames[0][i*4]/255-.5)
    total+=h
  }
  assert.ok(Math.abs(total/(n*n))<.001)
  assert.ok(Math.abs(wave.height(4.587,-73)-wave.height(-49.413,35))<1e-9)
})

test('Spectral fields blend across a frame boundary without resetting on skip or reload',()=>{
  const wave=band()
  const uploads=[]
  const advance=t=>wave.update(t,slot=>uploads.push(slot))
  advance(0)
  const a=wave.height(.44,-.38)
  advance(.5/16)
  const mid=wave.height(.44,-.38)
  advance(1/16)
  const b=wave.height(.44,-.38)
  assert.deepEqual(uploads,[0,1,0])
  assert.ok(Math.abs(mid-(a+b)/2)<1e-9)
  advance(1562)
  advance(.5/16)
  assert.equal(wave.height(.44,-.38),mid)
})

test('Prefetched frames match synchronous texels, uploads and buoyancy through late replies and time jumps',async t=>{
  // Run the actual worker handler with controllable delivery. Transfer the
  // buffers in both directions to exercise detachment and reuse.
  const {Worker,self}=globalThis
  t.after(()=>{
    if(Worker)globalThis.Worker=Worker
    else delete globalThis.Worker
    if(self)globalThis.self=self
    else delete globalThis.self
  })
  const jobs=[]
  let worker,stops=0
  globalThis.Worker=class {
    constructor(){worker=this}
    postMessage(data,transfer){jobs.push(structuredClone(data,{transfer}))}
    terminate(){stops++}
  }
  globalThis.self={postMessage(data,options){worker.onmessage({data:structuredClone(data,options)})}}
  await import('../src/waveWorker.ts')
  const deliver=()=>{while(jobs.length)globalThis.self.onmessage({data:jobs.pop()})}
  const ahead=prefetchWaves()
  const actual=oceanBands(),expected=[band(),new WaveBand(7,1.9,23,23211)]
  const samples=actual.map(wave=>t.mock.method(wave,'sampleFrame'))
  function advance(time){
    for(const [index,wave] of actual.entries()){
      const reference=expected[index],uploads=[],slots=[]
      wave.update(time,(slot,pixels)=>{
        assert.equal(pixels,wave.frames[slot])
        uploads.push(slot)
      },index===0?ahead.large:ahead.small)
      reference.update(time,slot=>slots.push(slot))
      assert.deepEqual(uploads,slots)
      assert.deepEqual(wave.frames,reference.frames)
      assert.equal(wave.mix,reference.mix)
      assert.equal(wave.height(-17.043,1.37),reference.height(-17.043,1.37))
    }
  }
  advance(0)
  assert.equal(jobs.length,4)
  deliver()
  advance(.07)
  advance(.126)
  // Both future frames in each band arrived. Only the initial pair ran locally.
  for(const sample of samples)assert.equal(sample.mock.callCount(),2)
  advance(.2)
  advance(1562)
  assert.equal(jobs.length,4)
  deliver()
  advance(1562.01)
  deliver()
  advance(1562.07)
  advance(.03)
  worker.onerror({preventDefault(){}})
  deliver()
  advance(.32)
  assert.equal(jobs.length,0)
  ahead.dispose()
  assert.equal(stops,1)
  globalThis.Worker=class {constructor(){throw Error('Unavailable')}}
  assert.equal(prefetchWaves(),undefined)
})
