import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createVoyage, sail, weatherAt, breathe, cook, completeStep, Fishing, recipe} from '../src/voyage.ts'
import {stations} from '../src/yachtWalk.ts'
const start=()=>createVoyage(stations.start)
function tick(seconds,fn){for(let i=0;i<seconds*60;i++)fn(1/60)}
test('Drowning is permanent, but a swimmer who surfaces in time recovers',()=>{
 const v=start()
 v.swim=true;v.depth=1
 tick(63,dt=>breathe(v,dt,0))
 assert.equal(v.air,0);assert.ok(v.health<100&&v.health>0)
 v.depth=0;tick(8,dt=>breathe(v,dt,0))
 assert.equal(v.air,60);assert.equal(v.health,100)
 v.depth=12;tick(80,dt=>breathe(v,dt,0))
 assert.equal(v.health,0);v.depth=0;breathe(v,15,0);assert.equal(v.health,0)
})
test('Tank demand depends on depth and effort, then uses reserve breath',()=>{
 const v=start()
 v.swim=v.gear=true;v.depth=10
 tick(10,dt=>breathe(v,dt,0));assert.ok(Math.abs(v.tank-1180)<.001)
 v.depth=40;tick(190,dt=>breathe(v,dt,1));assert.equal(v.tank,0)
 assert.ok(v.air<60);assert.equal(v.health,100)
})
test('Helm retains throttle, inertia and position after stepping away',()=>{
 const v=start()
 sail(v,1,true,0,1);assert.equal(v.speed,0)
 v.engine=true;tick(6,dt=>sail(v,dt,true,1,1))
 assert.ok(v.speed>4&&v.heading>.3)
 const before=v.travelX
 tick(3,dt=>sail(v,dt,false,0,0))
 assert.equal(v.throttle,1);assert.ok(v.travelX>before)
 v.engine=false;tick(50,dt=>sail(v,dt,false,0,0));assert.equal(v.speed,0)
})
test('Fishing supports early strike, snapped line, and a controlled catch',()=>{
 const f=new Fishing()
 function cast(){f.tick(1,true);f.cast();tick(1,dt=>f.tick(dt,false))}
 cast();f.strike();assert.equal(f.state,'release')
 tick(2,dt=>f.tick(dt,false));cast();f.wait=0;f.tick(.1,false);f.strike()
 tick(4,dt=>f.tick(dt,true));assert.ok(f.state!=='fight')
 Object.assign(f,new Fishing());cast();f.wait=0;f.tick(.1,false);f.strike()
 for(let i=0;i<60*60;i++)if(f.tick(1/60,f.tension<.61&&!f.pulling)==='caught')return
 assert.fail('Unable to land a fish')
})
test('All recipe steps can be finished and cooking too long scorches the fish',()=>{
 const k=start().kitchen
 for(let i=0;i<11;i++)completeStep(k)
 assert.equal(k.step,11);completeStep(k);assert.equal(k.step,11)
 tick(7,dt=>cook(k,dt));completeStep(k);assert.equal(k.step,12)
 completeStep(k);assert.equal(k.step,12)
 tick(14,dt=>cook(k,dt))
 const saved=structuredClone(k);tick(35,dt=>cook(saved,dt));assert.ok(saved.burn>0)
 for(let i=12;i<16;i++)completeStep(k)
 completeStep(k);assert.equal(k.step,16)
 tick(13,dt=>cook(k,dt));completeStep(k)
 assert.equal(k.step,recipe.length-1);assert.equal(k.heat,0);completeStep(k)
 assert.equal(k.meals,1);assert.equal(k.step,0)
})
test('Weather state is deterministic across reloads and has calm and storm periods',()=>{
 const series=Array.from({length:2600},(_,i)=>weatherAt(i,1.4))
 assert.ok(series.some(w=>w.rain>.9)&&series.some(w=>w.rain===0))
 assert.deepEqual(weatherAt(672,1.4),series[672])
})
