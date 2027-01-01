import { Bone } from '@babylonjs/core/Bones/bone.js'
import { Skeleton } from '@babylonjs/core/Bones/skeleton.js'
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { Color3 } from '@babylonjs/core/Maths/math.color.js'
import { Quaternion as Q, Vector3 as V } from '@babylonjs/core/Maths/math.vector.js'
import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import type { Scene } from '@babylonjs/core/scene.js'
import { buildDiveKit } from './bodyGear'

// First-person cameras use Babylon's default 0x0fffffff. Shadow casters use
// explicit mesh lists, and a reflection camera can opt in to this layer.
export const SAILOR_HEAD_LAYER = 0x10000000
const headParts = new Set(['head', 'hair', 'eyes', 'brows'])

export type BodyPose = {
  dt: number, time: number, pitch: number, speed: number,
  swim: boolean, dive: boolean, gear: boolean, action: string, phase: number,
  /** Grip centers in the moving player's local coordinate frame, in metres. */
  left?: V, right?: V,
  /** Signed local travel direction and the seat's camera drop in metres. */
  moveX?: number, moveZ?: number, seated?: number,
}

type PackedRig = {
  names: string[], joints: Record<string, number[]>,
  meshes: Record<string, [byteOffset: number, vertices: number, indices: number]>,
}

const { sin, cos, min, max, abs } = Math
const v = (x: number, y: number, z: number) => new V(x, y, z)
const fingerAngles = [0, .83, 1.12, .62]
const thumbAngles = [0, .72, .53, .48]
const fingerAdduction = [0, 0, .19, -.141, -.33, -.465]
const clamp = (x: number, lo = 0, hi = 1) => min(hi, max(lo, x))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
const rot = (p: V, q: Q) => p.applyRotationQuaternion(q)

function frame(direction: V, normal: V) {
  const z = direction.normalizeToNew()
  const x = V.Cross(normal, z).normalize()
  return Q.RotationQuaternionFromAxis(x, V.Cross(z, x), z)
}

// Colour follows the anatomy even when the fingers curl. Pressure over the
// joints is warmer, and the valleys between digits receive less indirect light.
function skinTones(positions: Float32Array, joints: Record<string, V>) {
  const colors = new Float32Array(positions.length / 3 * 4)
  const knuckles = Object.entries(joints).filter(([key]) => key.startsWith('finger'))
  const point = V.Zero()
  for (let n=0; n<positions.length/3; n++) {
    V.FromArrayToRef(positions, n*3, point)
    let heat = 0, shadow = 0
    for (const [key, joint] of knuckles) {
      const d = V.DistanceSquared(point, joint)
      if (d > .0012) continue
      heat = max(heat, Math.exp(-d / (key.includes('-1') ? .00054 : .00024)))
      shadow += Math.exp(-d/.00021)
    }
    const fleck = .024*sin(302*point.x+90*point.z)*cos(246*point.y) + .02*sin(171*point.z)
    const light = 1 + fleck - .16*clamp(shadow-.42)
    colors[n*4] = light*(1+.058*heat)
    colors[n*4+1] = light*(1-.23*heat)
    colors[n*4+2] = light*(1-.19*heat)
    colors[n*4+3] = 1
  }
  return colors
}

// Solve one articulated limb in model space. The pole keeps the hinge on the
// correct side of the arm or leg, including when the hand crosses the chest.
function createHinge(a: number, b: number) {
  const axis = V.Zero(), bend = V.Zero()
  const result = { mid: V.Zero(), end: V.Zero() }
  return (start: V, target: V, pole: V) => {
    target.subtractToRef(start, axis)
    const d = clamp(axis.length(), abs(a - b) + .001, a + b - .00015)
    axis.normalize()
    const reach = (a*a + d*d - b*b) / (2*d)
    axis.scaleToRef(V.Dot(axis, pole), bend)
    pole.subtractToRef(bend, bend)
    bend.normalize().scaleInPlace(Math.sqrt(max(0, a*a - reach*reach)))
    axis.scaleToRef(reach, result.mid)
    result.mid.addInPlace(start).addInPlace(bend)
    axis.scaleToRef(d, result.end)
    result.end.addInPlace(start)
    return result
  }
}

async function loadRig(scene: Scene, root: TransformNode) {
  const response = await fetch('./body/sailor.bin')
  if (!response.ok) throw new Error('Sailor mesh unavailable, HTTP ' + response.status)
  const data = await response.arrayBuffer()
  const size = new DataView(data).getUint32(0, true)
  const meta: PackedRig = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)))
  const joints = Object.fromEntries(Object.entries(meta.joints).map(([k, pos]) => [k, V.FromArray(pos)]))
  // A shared flat palette lets the analytic solver write absolute transforms.
  // Every jacket seam, fingertip and fin still follows the same moving rig.
  const skeleton = new Skeleton('Sailor', 'sailor', scene)
  const bones = Object.fromEntries(meta.names.map(name => [name, new Bone(name, skeleton)]))
  const rotated = V.Zero(), translation = V.Zero()
  function poseBone(bone: Bone, from: V, to: V, q: Q) {
    bone.setRotationQuaternion(q)
    from.applyRotationQuaternionToRef(q, rotated)
    to.subtractToRef(rotated, translation)
    bone.setPosition(translation)
  }
  function pose(name: string, from: V, to: V, q: Q) {
    poseBone(bones[name], from, to, q)
  }
  const meshes: Record<string, Mesh> = {}
  const materials: Record<string, PBRMaterial> = {}
  const map = (name: string) => {
    const tex = new Texture('./body/' + name + '.webp', scene)
    tex.anisotropicFilteringLevel = 8
    return tex
  }
  for (const [name, [offset, count, length]] of Object.entries(meta.meshes)) {
    const mesh = meshes[name] = new Mesh('Sailor / ' + name, scene)
    mesh.parent = root
    mesh.isPickable = false
    mesh.receiveShadows = true
    mesh.alwaysSelectAsActiveMesh = true
    if (headParts.has(name)) mesh.layerMask = SAILOR_HEAD_LAYER
    mesh.skeleton = skeleton
    let at = 4 + size + offset
    const get = (n: number) => {
      const values = new Float32Array(data, at, count * n)
      at += values.byteLength
      return values
    }
    const g = new VertexData()
    g.positions = get(3)
    g.normals = get(3)
    g.uvs = get(2)
    g.matricesIndices = get(4)
    g.matricesWeights = get(4)
    g.indices = new Uint16Array(data, at, length)
    if (name === 'hands') g.colors = skinTones(g.positions, joints)
    g.applyToMesh(mesh)
    const mat = materials[name] = new PBRMaterial('Sailor / ' + name, scene)
    mat.metallic = 0
    mat.roughness = .74
    mat.backFaceCulling = false
    mat.twoSidedLighting = true
    if (name === 'dive') {
      mat.albedoColor = Color3.FromHexString('#223342').toLinearSpace()
      mat.roughness = .49
    } else mat.albedoTexture = map(name)
    if (name === 'hands' || name === 'head') {
      mat.roughness = .54
      mat.albedoColor = new Color3(.97, .87, .82)
    }
    if (name === 'hands') {
      // Local backlighting through thin tissue without a screen-space blur
      // or a full-scene subsurface pass. Maps are linear tangent/roughness data.
      const pores = map('pores'), variation = map('skin-roughness')
      for (const tex of [pores, variation]) {
        tex.gammaSpace = false
        tex.uScale = 5.4
        tex.vScale = 3.96
      }
      mat.bumpTexture = pores
      pores.level = .58
      mat.metallicTexture = variation
      mat.useRoughnessFromMetallicTextureAlpha = false
      mat.useRoughnessFromMetallicTextureGreen = true
      mat.useMetallnessFromMetallicTextureBlue = false
      mat.enableSpecularAntiAliasing = true
      mat.metallicF0Factor = .74
      mat.albedoColor.set(.89,.76,.71)
      mat.subSurface.isTranslucencyEnabled = true
      mat.subSurface.translucencyIntensity = .13
      mat.subSurface.translucencyColor = new Color3(.98,.34,.2)
      mat.subSurface.useAlbedoToTintTranslucency = true
      mat.subSurface.minimumThickness = .23
      mat.subSurface.diffusionDistance.set(.94,.44,.25)
    }
    if (name === 'eyes') mat.roughness = .23
    if ((name === 'hair' || name === 'brows') && mat.albedoTexture) {
      mat.albedoTexture.hasAlpha = true
      mat.useAlphaFromAlbedoTexture = true
      mat.alphaCutOff = .33
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST
    }
    if (name === 'deck') {
      mat.bumpTexture = map('thread')
      mat.bumpTexture.level = .38
      mat.ambientTexture = map('seams')
      mat.ambientTextureStrength = .52
      mat.sheen.isEnabled = true
      mat.sheen.color.set(.045,.053,.063)
      mat.sheen.roughness = .73
    }
    mesh.material = mat
  }
  return { joints, bones, pose, poseBone, meshes, materials }
}

function armIntent(p: BodyPose, s: number, step: number, movement: number) {
  const right = s > 0, t = p.phase * Math.PI * 2
  const provided = right ? p.right : p.left
  const swing = -s * step * movement
  const drift = sin(1.54*p.time + .32*s) + .29*sin(3.06*p.time + 1.4*s)
  const settle = cos(p.time*.93 + s*1.13)
  let center = v(s * (.246 + .022*movement + .009*settle),
    .847 + .04*abs(swing) + .008*drift, -.019 + swing*.21 + .018*drift + .012*s)
  let direction = v(-s*.022, -.955, .24 + .36*swing + .065*drift)
  let normal = v(s, .17, .31 + .082*settle + .18*swing)
  let grip = .236 + .031*drift - .032*s
  if (p.action === 'drive') {
    center = v(.18*s, 1.29, .462)
    const reach = provided?.x ?? 0
    const turn = (provided?.y ?? 1.12) - 1.12
    direction = v(s*.32, turn*1.82, 1)
    normal = reach>.4 ? v(.19,1,-.17) : v(s,.21+turn*2.6,-.38)
    grip = .9
  } else if (p.action === 'fish') {
    center = right ? v(.13, 1.23, .364) : v(-.054, 1.15 + .05*sin(t), .43 + .05*cos(t))
    const crank = p.left && p.right ? (p.left.y-p.right.y)*4 : 0
    direction = right ? v(.28, -.17, 1) : v(.33, -.39 + crank*.23, .94)
    normal = right ? v(1, .42, -.12) : v(-.4, .91, -.19)
    grip = right ? .94 : .82
  } else if ((p.action === 'water' || p.action === 'pour') && provided) {
    // Close around the line and handles. The other hand braces on the counter.
    const turn = p.action === 'pour' ? p.phase : 0
    direction = right ? v(-.35-.56*turn, -.39+.3*turn, .86-.69*turn) : v(.2, -.12, 1)
    normal = right ? v(.24, 1, .1) : v(0, 1, 0)
    grip = right ? .83 : .09
  } else if (p.action === 'drink' && !right) {
    // Support the tumbler from the side and follow its tilt with the wrist.
    const tilt = p.phase * 1.32
    direction = v(.16, sin(tilt), cos(tilt))
    normal = v(-1, .15, 0)
    grip = .35
  } else if (['cut', 'cook', 'eat', 'carry'].includes(p.action) || (p.action === 'grab' && provided)) {
    const eat = p.action === 'eat' && right
    const carry = p.action === 'carry'
    const steady = !right && !carry && p.action !== 'grab'
    center = v(s*.138, 1.074 + (right ? .04*sin(t) : 0), .34)
    const mouth = clamp(((p.right?.y ?? 1)-1.1)/.36)
    direction = eat ? v(-.65-.18*mouth, -.41+.39*mouth, .68-.42*mouth) :
      v(-s*.18, steady ? -.37 : -.32, .96)
    normal = carry ? v(s*.47, -.95, -.1) : steady ? v(-.25, 1, 0) : v(s*.78, .81, 0)
    grip = carry ? .52 : steady ? .39 : p.action === 'grab' ? .2 + .55*sin(t*.5) : .85
    if (right && (p.action === 'cut' || p.action === 'cook')) {
      const slice = p.action === 'cut' ? sin(t*3) : 0
      direction = v(-.29+.11*slice, -.51, .77)
      normal = v(.5, .86+.13*slice, .32)
      grip = .887 + .045*slice
    }
    if (carry) {
      direction = v(-s*.3,.13,1)
      normal = v(s*.22,-1,.04)
      grip = .43
    }
  } else if (p.action === 'climb') {
    center = v(s*.215, 1.56 + .235*s*sin(t*2), .34)
    direction = v(0, .62, .85)
    normal = v(.2*s, .62, -.8)
    grip = .56 + .36*cos(t*2)*s
  } else if (p.action === 'swim' && !p.swim) {
    const arc = sin(p.phase * Math.PI)
    center = v(s*(.31 + .23*arc), 1.01 + .42*arc, .14 + .17*arc)
    direction = v(.55*s, .12, .74)
    normal = v(s*.23, 1, 0)
    grip = .05
  } else if (p.swim) {
    const a = p.time * (2.25 + movement * 1.65) + (right ? 0 : Math.PI)
    const sweep = .5 + .5*cos(a)
    center = v(s*(.285 + .17*(1 - sweep)), 1.285 - .146*sin(a), -.038 + .495*cos(a))
    direction = v(-s*.29, -.44 - .45*sin(a), .7 + .2*cos(a))
    normal = v(s*.34, 1, -.08)
    grip = .055
  }
  if (!p.swim && provided) {
    // The hand rotates a little about its fixed point on a tool.
    direction.y += .036*drift
    normal.z += .04*settle
    normal.x += .032*drift
    grip += .014*settle
  }
  return { center: provided || center, direction: direction.normalize(), normal, grip, contact: !!provided }
}

export async function buildBody(scene: Scene, root: TransformNode) {
  const { joints, bones, pose, poseBone, meshes, materials } = await loadRig(scene, root)
  const kit = buildDiveKit(scene, root)
  const pelvis = V.Center(joints['upperleg01.L'], joints['upperleg01.R'])
  const neck = v(0, 1.545, -.047)
  const unitFrom = V.Zero(), unitTo = V.Zero()
  const alignment = (from: V, to: V) => {
    from.normalizeToRef(unitFrom)
    to.normalizeToRef(unitTo)
    return Q.FromUnitVectorsToRef(unitFrom, unitTo, new Q())
  }
  const fingerRotation = Q.Identity(), deltaRotation = Q.Identity(), nextRotation = Q.Identity()
  const anchor = V.Zero(), segment = V.Zero()
  const limbs = [-1, 1].map(s => {
    const side = s < 0 ? '.L' : '.R'
    const joint = (name: string) => joints[name + side]
    const shoulder = joint('upperarm01'), elbow = joint('lowerarm01'), wrist = joint('wrist')
    const hip = joint('upperleg01'), knee = joint('lowerleg01'), ankle = joint('foot')
    const knuckles = joint('finger3-1').subtract(wrist)
    const across = joint('finger2-1').subtract(joint('finger5-1'))
    const back = V.Cross(knuckles, across).scale(-s).normalize()
    const palm = frame(knuckles, back).conjugate()
    const upperArm = elbow.subtract(shoulder), forearm = wrist.subtract(elbow)
    const thigh = knee.subtract(hip), shin = ankle.subtract(knee)
    const armLength = upperArm.length() + forearm.length()
    const solveLeg = createHinge(thigh.length(), shin.length())
    const solveArm = createHinge(upperArm.length(), forearm.length())
    // Bind-space offsets never change. Resolve all thirty finger joints once.
    const digits = Array.from({length: 5}, (_, i) => {
      let previous = wrist
      return Array.from({length: 3}, (_, k) => {
        const key = 'finger' + (i+1) + '-' + (k+1) + side
        const knuckle = joints[key]
        const offset = knuckle.subtract(previous)
        previous = knuckle
        return { bone: bones[key], knuckle, offset, angle: (i ? fingerAngles : thumbAngles)[k+1] }
      })
    })
    const state = { center: V.Zero(), hand: Q.Identity(), curl: .15, fingers: new Float32Array(6),
      action: '', elapsed: 0 }
    return { s, side, digits, solveArm, solveLeg, knuckles, shoulder, elbow, wrist, hip, knee, ankle, palm, back,
             upperArm, forearm, thigh, shin, armLength, state }
  })
  let cycle = 0, motion = 0, swimming = 0, wet = 0, working = 0, first = true
  let rod: TransformNode | null = null
  let equipped = false
  let travelX = 0, travelZ = 1

  function update(p: BodyPose) {
    const dt = clamp(p.dt, 0, .1), t = p.time
    motion = mix(motion, clamp(abs(p.speed) * .64), ease(dt, 9))
    const afloat = p.action === 'climb' ? 1 - p.phase : +p.swim
    swimming = mix(swimming, afloat, first ? 1 : ease(dt, 5))
    working = mix(working, +(!!p.left || !!p.right), ease(dt, 7))
    const nextWet = p.swim ? 1 : max(0, wet - dt / 26)
    if (first || nextWet !== wet) {
      wet = nextWet
      materials.hands.roughness = .62 - wet*.29
      materials.deck.roughness = .78 - wet*.29
      materials.deck.albedoColor.setAll(1 - wet*.31)
      materials.dive.roughness = .5 - wet*.23
    }
    if (first || p.gear !== equipped) {
      equipped = p.gear
      meshes.deck.setEnabled(!equipped)
      meshes.shoes.setEnabled(!equipped)
      meshes.dive.setEnabled(equipped)
      kit.harness.setEnabled(equipped)
      kit.watch.setEnabled(equipped)
      for (const fin of kit.fins) fin.setEnabled(equipped)
    }
    if (abs(p.speed) > .02) {
      const x = p.moveX ?? 0, z = p.moveZ ?? 1
      const speed = max(.001, Math.hypot(x, z))
      travelX = mix(travelX, x/speed, ease(dt, 15))
      travelZ = mix(travelZ, z/speed, ease(dt, 15))
    }
    cycle += dt * min(12, Math.PI * abs(p.speed) / (.62 * max(.4, motion)))
    const step = sin(cycle), stride = motion * (1 - swimming)
    const seatDrop = clamp(p.seated ?? 0, 0, .25)
    const seated = seatDrop / .22
    const inhale = sin(t*1.54) + .19*sin(t*3.08-.3)
    const breath = (p.swim?.0038:.0066) * inhale
    const sway = .021 * stride * cos(cycle)
    // The camera is at the eyes. As the player looks down, let the body
    // settle behind them so the eye ray clears the collar and sees the feet.
    const downward = clamp((p.pitch - .37) / .92) * (1 - swimming)
    const lean = .025 + .042*stride + .04*working - .17*downward
    const hips = pelvis.add(v(sway, -.021 - .03 * stride * step*step - .064*seated, -.021 - .046*downward))
    const roll = Q.RotationYawPitchRoll(-.076*stride*step + .009*cos(.83*t),
      lean - .012*inhale, sway*.65 + .006*sin(1.47*t))
    const float = Q.RotationAxis(V.Right(), swimming * ((p.dive ? .89 : .41) + .52*motion))
    const chest = float.multiply(roll)
    const belt = float.multiply(Q.RotationYawPitchRoll(.075 * stride*step, 0, -sway))
    const hipsNow = rot(hips.subtract(neck), float).add(neck).add(v(0, .01*swimming*sin(t*2.5), 0))
    const spine = hipsNow.add(v(0, breath, 0))
    const torso = (point: V) => rot(point.subtract(pelvis), chest).add(spine)
    pose('hips', pelvis, hipsNow, belt)
    pose('torso', pelvis, spine, chest)
    const nod = clamp(p.pitch*.7 - lean - swimming*.78, -.92, .77)
    pose('head', neck, torso(neck), chest.multiply(Q.RotationAxis(V.Right(), nod)))
    if (equipped) {
      kit.harness.rotationQuaternion = chest
      kit.harness.position.copyFrom(torso(V.Zero()))
    }

    for (const limb of limbs) {
      const { s, side, digits, solveArm, solveLeg, knuckles, shoulder, elbow, wrist, hip, knee, ankle, palm, back,
              upperArm, forearm, thigh, shin, armLength, state } = limb
      const legStep = step * s
      const lift = max(0, s * cos(cycle)) * stride
      const climbing = p.action === 'climb'
      const kick = sin(t * (3.45 + 2.42*motion)) * s
      const hipNow = rot(hip.subtract(pelvis), belt).add(hipsNow)
      const footTarget = v(.119*s + travelX*stride*.107*legStep,
        .098 + lift*.095 + seatDrop, .008 + travelZ*stride*.31*legStep + .31*seated)
      if (climbing) {
        footTarget.y += .18 + .147*s*sin(p.phase*4*Math.PI)
        footTarget.z += .22
      } else if (p.action === 'swim' && !p.swim) {
        footTarget.z += s*.16*sin(p.phase*Math.PI)
        footTarget.y += .12*sin(p.phase*Math.PI)
      }
      const finTarget = hipNow.add(rot(v(.041*s, -.831 + .034*kick, .139*kick), float))
      const leg = solveLeg(hipNow, V.Lerp(footTarget, finTarget, swimming), rot(v(s*.152, 0, 1), float))
      const foot = float.multiply(Q.RotationYawPitchRoll(.105*s,
        .28 * lift - .18 * stride * max(0, legStep) + swimming*(1.04 + .28*kick)
        - (p.gear ? .092 * (1 - swimming) : 0), 0))
      pose('thigh'+side, hip, hipNow, alignment(thigh, leg.mid.subtract(hipNow)))
      pose('shin'+side, knee, leg.mid, alignment(shin, leg.end.subtract(leg.mid)))
      pose('foot'+side, ankle, leg.end, foot)
      if (equipped) {
        const flipper = kit.fins[s > 0 ? 1 : 0]
        flipper.position.copyFrom(leg.end)
        flipper.rotationQuaternion = foot
      }

      const intent = armIntent(p, s, step*travelZ, motion)
      if (p.action === 'fish' && intent.contact) {
        // The rod anchor sits at the reel seat. Wrap the casting hand above
        // the spinning spool and let the other hand turn the outboard knob.
        rod ??= scene.getTransformNodeByName('Spinning rod')
        if (s > 0 && rod) {
          const tilt = rod.rotation.x
          const axis = v(-sin(rod.rotation.z), cos(tilt), sin(tilt)).normalize()
          intent.center = intent.center.add(axis.scale(.083))
          intent.direction = v(.26, -.75*sin(tilt), .55+.46*cos(tilt)).normalize()
        } else if (s < 0 && intent.center.x > -.06) {
          intent.center = intent.center.add(v(-.026,.006,0))
          intent.normal = v(-.42,.84,-.06)
        }
      }
      const goalQ = frame(intent.direction, intent.normal).multiply(palm)
      if (state.action !== p.action) {
        state.action = p.action
        state.elapsed = 0
      }
      state.elapsed += dt
      const settled = clamp((state.elapsed-.06)/.19)
      const blend = first ? 1 : ease(dt, intent.contact ? 17 + 78*settled : 13)
      V.LerpToRef(state.center, intent.center, blend, state.center)
      Q.SlerpToRef(state.hand, goalQ, first ? 1 : ease(dt, 14 + 9*settled), state.hand)
      state.curl = mix(state.curl, intent.grip, first ? 1 : ease(dt, 15))
      const armBase = torso(shoulder)
      const pole = v(s*(.58 + .077*sin(1.54*t+.29*s)), -1, -.61 + .09*cos(.95*t+.7*s))
      const solve = (hand: Q) => {
        const dorsal = rot(back, hand)
        const along = rot(knuckles, hand).normalize()
        const wanted = state.center.subtract(along.scale(.067 + .019*state.curl))
          .add(dorsal.scale(.011 + .026*state.curl))
        const reach = wanted.subtract(armBase)
        const reachDist = reach.length()
        const advance = reach.scale(clamp(reachDist - armLength + .036 + breath*.53, 0, .189) / max(.01, reachDist))
        const armStart = armBase.add(advance)
        const arm = solveArm(armStart, wanted, pole)
        return { dorsal, along, armStart, advance, arm, armAxis: arm.end.subtract(arm.mid) }
      }
      let hand = state.hand
      let solution = solve(hand)
      // Constrain the wrist after solving the elbow, then recover the exact
      // contact using the corrected palm, avoiding a kink at the sleeve cuff.
      if (!p.swim) {
        const axis = solution.armAxis.normalizeToNew()
        const angle = Math.acos(clamp(V.Dot(axis,solution.along),-1,1))
        const limit = p.action === 'eat' ? .70 : p.action === 'carry' ? .54 : .48
        if (angle > limit) {
          const turn = alignment(solution.along,axis)
          hand = Q.Slerp(Q.Identity(),turn,(angle-limit)/angle*.82).multiply(hand)
          solution = solve(hand)
        }
      }
      const { dorsal, along, armStart, advance, arm, armAxis } = solution
      pose('shoulder'+side, shoulder, armBase.add(advance.scale(.64)), chest)
      const upperQ = alignment(upperArm, arm.mid.subtract(armStart))
      const foreQ = alignment(rot(forearm, upperQ), armAxis).multiply(upperQ)
      const twist = alignment(rot(forearm, hand), armAxis).multiply(hand)
      pose('upper'+side, shoulder, armStart, upperQ)
      pose('fore'+side, elbow, arm.mid, Q.Slerp(foreQ, twist, .23))
      pose('twist'+side, wrist, arm.end, Q.Slerp(foreQ, twist, .79))
      pose('hand'+side, wrist, arm.end, hand)
      if (s < 0 && equipped) {
        kit.watch.position.copyFrom(arm.end.subtract(armAxis.normalizeToNew().scale(.059)))
        kit.watch.rotationQuaternion = frame(armAxis, dorsal)
      }
      // Curl across the palm, carrying each joint from its rotated parent.
      // Opposition of the thumb is independent of the other four digits.
      const curlAxis = V.Cross(dorsal, along).normalize()
      const thumbAxis = dorsal.scale(s).add(curlAxis.scale(.23)).normalize()
      for (let d = 1; d <= 5; d++) {
        anchor.copyFrom(arm.end)
        fingerRotation.copyFrom(hand)
        const rest = !intent.contact && !p.swim ? (d-3)*.045 : 0
        const pinch = d===2 && (p.action==='cut'||p.action==='eat') ? -.17 : 0
        const target = clamp(state.curl + rest + pinch + .013*sin(t*2.1+d*1.34+s))
        const speed = 26 - d*2.15
        state.fingers[d] = mix(state.fingers[d], target, first ? 1 : ease(dt,speed))
        const amount = state.fingers[d] * (1.04 + (d-2)*.035)
        const digit = digits[d-1]
        for (let k = 0; k < 3; k++) {
          const { bone, knuckle, offset, angle } = digit[k]
          offset.applyRotationQuaternionToRef(fingerRotation, segment)
          anchor.addInPlace(segment)
          if (k === 0) {
            // Remove the spread of the bind pose before closing a fist.
            const spread = d === 1 ? -s*amount*(p.action==='fish' && s>0 ? .38 : .58)
              : s*mix(.72, 1, state.curl) * fingerAdduction[d]
            Q.RotationAxisToRef(d === 1 ? along : dorsal, spread, deltaRotation)
            deltaRotation.multiplyToRef(fingerRotation, nextRotation)
            fingerRotation.copyFrom(nextRotation)
          }
          Q.RotationAxisToRef(d === 1 ? thumbAxis : curlAxis, amount * angle, deltaRotation)
          deltaRotation.multiplyToRef(fingerRotation, nextRotation)
          fingerRotation.copyFrom(nextRotation)
          poseBone(bone, knuckle, anchor, fingerRotation)
        }
      }
    }
    first = false
  }
  return { update }
}
