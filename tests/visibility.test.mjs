import test from 'node:test'
import assert from 'node:assert/strict'
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js'
import { Scene } from '@babylonjs/core/scene.js'
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import { Plane } from '@babylonjs/core/Maths/math.plane.js'
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js'
import { cameraDepthList, cullPass } from '../src/passVisibility.ts'

test('Depth uses the live prefix of the current camera list and keeps only eligible meshes',()=>{
  const depth={}, hull={}, hiddenHead={}, cabin={}
  cameraDepthList(depth,[hull,cabin])
  const list=depth.getCustomRenderList(0,[hull,hiddenHead,cabin],2)
  assert.deepEqual(list,[hull])
  assert.equal(depth.getCustomRenderList(0,[cabin],1),list)
  assert.deepEqual(list,[cabin])
})

test('Captures use their own view, moving bounds and clip plane, retaining uncertain geometry',t=>{
  const engine=new NullEngine()
  t.after(()=>engine.dispose())
  const scene=new Scene(engine)
  const aim=z=>scene.setTransformMatrix(Matrix.LookAtLH(Vector3.Zero(),new Vector3(0,0,z),Vector3.Up()),
    Matrix.PerspectiveFovLH(Math.PI/2,1,.1,100))
  const box=(name,y,z)=>{
    const mesh=CreateBox(name,{size:1},scene)
    mesh.position.set(0,y,z)
    return mesh
  }
  const hull=box('waterline',0,5), prop=box('propeller',-2,5), helm=box('helm',2,5)
  const stern=box('behind eye',0,-5), animated=box('deformed',0,-12), hidden=box('disabled',0,3)
  animated.alwaysSelectAsActiveMesh=true
  hidden.setEnabled(false)
  const meshes=[hull,prop,helm,stern,animated,hidden]
  const color={},depth={},shadow={}
  cullPass(scene,color,depth)
  cullPass(scene,shadow)
  const render=pass=>{
    // Babylon advances the render ID before each target, invalidating cached transforms.
    scene.incrementRenderId()
    return pass.getCustomRenderList(0,meshes,meshes.length)
  }
  const names=pass=>render(pass).map(m=>m.name)
  aim(1)
  scene.clipPlane=new Plane(0,1,0,0)
  assert.deepEqual(names(color),['waterline','propeller','deformed'])
  assert.equal(render(depth),render(color))
  helm.position.y=-1
  assert.deepEqual(names(color),['waterline','propeller','helm','deformed'])
  scene.clipPlane=null
  aim(-1)
  assert.deepEqual(names(shadow),['behind eye','deformed'])
  assert.deepEqual(names(depth),['waterline','propeller','helm','deformed'])
})
