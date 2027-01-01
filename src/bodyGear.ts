import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js'
import { Color3 } from '@babylonjs/core/Maths/math.color.js'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import type { Scene } from '@babylonjs/core/scene.js'
import { Joinery, tau, type Point } from './yachtGeometry'

/** Rigid parts move in the frame of the torso, ankles or left forearm. */
export function buildDiveKit(scene: Scene, parent: TransformNode) {
  const node = (label: string) => {
    const n = new TransformNode(label, scene)
    n.parent = parent
    n.setEnabled(false)
    return n
  }
  const material = (name: string, color: string, metal: number, rough: number) => {
    const m = new PBRMaterial(name, scene)
    m.albedoColor = Color3.FromHexString(color).toLinearSpace()
    m.metallic = metal
    m.roughness = rough
    m.backFaceCulling = false
    m.twoSidedLighting = true
    return m
  }
  const web = material('Nylon harness', '#24292e', 0, .68)
  const rubber = material('Graphite elastomer', '#15191c', .04, .37)
  const steel = material('Brushed dive hardware', '#a7b1b2', .72, .31)
  const trim = material('Signal amber', '#e5a730', .05, .42)
  const lume = material('Dial lume', '#ceeada', .02, .48)
  lume.emissiveColor.set(.09, .17, .13)
  const g = new Joinery()
  const harness = node('Backplate')
  // The tank shoulder is a succession of swept, progressively smaller rings.
  const ring = (h: number, r: number) => Array.from({length: 41}, (_, i): Point => [
    r*Math.cos(i*tau/40), h, -.317 + r*Math.sin(i*tau/40),
  ])
  let prev = ring(.868, .001)
  for (const [h, r] of [[.87,.064],[.88,.081],[.891,.087],[1.398,.087],
    [1.415,.084],[1.441,.069],[1.457,.045],[1.462,.021],[1.492,.021]]) {
    const next = ring(h, r)
    g.strip(steel, prev, next)
    prev = next
  }
  for (const h of [.928, 1.029, 1.355]) {
    g.strip(rubber, ring(h,.089), ring(h+.034,.089))
    g.ring(web, 0, h+.029, -.317, .088, .0032)
    g.box(steel,.085,h+.017,-.314,.015,.032,.048,.004)
  }
  g.box(steel, 0, 1.498, -.314, .095, .029, .04, .008)
  g.tube(rubber, [[-.048,1.497,-.314],[-.073,1.497,-.314]], .023, 20)
  g.box(web, 0, 1.198,-.215,.252,.437,.069,.031)
  for (const s of [-1, 1]) {
    // Paired padded straps, adjusters, chest webbing and D rings.
    const rail = (d: number): Point[] => [
      [.089*s+d,1.096,.03],[.122*s+d,1.241,.064],[.121*s+d,1.337,.074],
      [.106*s+d,1.432,.034],[.106*s+d,1.476,-.006],[.117*s+d,1.488,-.068],
      [.113*s+d,1.459,-.142],[.098*s+d,1.372,-.204],
    ]
    g.strip(web, rail(-.027), rail(.027))
    for (const d of [-.027, .027]) g.tube(rubber, rail(d), .006, 8)
    g.tube(web, rail(0), .013, 12)
    g.box(rubber,.121*s,1.294,.079,.069,.077,.022,.008)
    for (const dy of [-.025,.025]) g.box(steel,.121*s,1.294+dy,.091,.054,.007,.008,.002)
    g.box(trim,.121*s,1.294,.093,.034,.004,.002,.0009)
    g.ring(steel,.118*s,1.239,.079,.023,.0036,'z',22)
    g.box(web,.06*s,1.35,.081,.13,.028,.009,.003)
    g.box(web,s*.121,1.081,.03,.1,.156,.089,.024,0,-.34*s)
    g.box(rubber,s*.121,1.067,.073,.083,.099,.024,.011,0,-.34*s)
  }
  g.box(rubber,0,1.35,.093,.056,.033,.018,.006)
  g.box(trim,0,1.35,.104,.024,.01,.002,.0008)
  g.box(web,0,1.037,.043,.285,.051,.027,.012)
  g.box(steel,0,1.037,.066,.075,.055,.021,.006)
  g.box(rubber,0,1.037,.079,.057,.038,.008,.004)
  // Primary second stage sits beneath the eyes. The spare is clipped to the vest.
  g.tube(rubber, [[.032,1.503,-.313],[.164,1.47,-.247],[.224,1.411,-.11],
    [.25,1.391,.004],[.225,1.401,.068],[.143,1.46,.036],[.039,1.502,-.026]], .0108, 14)
  g.tube(trim, [[-.045,1.502,-.311],[-.185,1.43,-.16],[-.234,1.29,-.069],
    [-.223,1.193,.01],[-.195,1.157,.091],[-.146,1.191,.097]], .0094, 12)
  for (const [x, y, z] of [[0,1.506,-.026],[-.107,1.191,.099]]) {
    g.tube(rubber, [[x,y,z-.028],[x,y,z+.01]], .042, 30)
    g.ring(x ? trim : steel, x,y,z+.009,.037,.004,'z')
    g.box(rubber,x,y-.032,z,.106,.024,.031,.011)
    for (let j=-2;j<=2;j++) g.box(web,x+j*.009,y,z+.011,.005,.029,.004,.002)
  }
  g.finish(harness, 'BCD')

  const fins = [-1,1].map(s => {
    const fin = node(s < 0 ? 'Port fin' : 'Starboard fin')
    const blade = (u: number) => Array.from({length: 17}, (_, i): Point => {
      const t = i/16
      const width = .058 + .052 * Math.sin(t*1.7)
      return [width*u, -.071 - t*.073 + .015*u*u, .092 + t*(.467 + .032*u*u)]
    })
    for (let i=-6; i<6; i++) g.strip(abs(i+.5) < 2 || abs(i+.5)>5 ? rubber : web, blade(i/6), blade((i+1)/6))
    for (const side of [-1,1]) {
      g.tube(rubber, blade(side), .0075)
      g.tube(trim, blade(side*.73), .0034)
      g.tube(rubber, blade(side*.4), .004)
      const rib: Point[] = [[side*.054,-.078,.156],[side*.058,-.043,.085],
        [side*.055,-.005,.032],[side*.048,-.009,-.051],[0,-.014,-.067]]
      g.tube(rubber,rib,.012,12)
      g.box(steel,side*.054,-.022,.042,.014,.025,.042,.005)
    }
    g.box(rubber,0,-.061,.114,.121,.058,.195,.028,.19)
    g.box(web,0,-.08,.065,.12,.023,.251,.011)
    g.finish(fin, 'Channel fin')
    return fin
  })

  const watch = node('Depth watch')
  const strap: Point[] = []
  for (let i=0; i<=40; i++) strap.push([.045*Math.sin(i*tau/40),.037*Math.cos(i*tau/40),0])
  g.strip(rubber, strap.map(([x,y])=>[x,y,-.014]), strap.map(([x,y])=>[x,y,.014]))
  for (const z of [-.013,.013]) g.tube(rubber,strap.map(([x,y])=>[x,y,z]),.002)
  g.tube(steel, [[0,.034,0],[0,.046,0]], .026, 40)
  g.tube(rubber, [[0,.046,0],[0,.047,0]], .024, 40)
  g.ring(steel, 0,.047,0,.025,.0015)
  for (let i=0; i<12; i++) {
    const a = i*tau/12
    g.box(i ? lume : trim,.019*Math.sin(a),.048,.019*Math.cos(a),.0018,.001,.0043,0,0,a)
  }
  g.tube(lume, [[0,.048,0],[.011,.048,.004]], .0013, 6)
  g.tube(trim, [[0,.049,0],[-.006,.049,.015]], .0009, 6)
  g.tube(steel, [[.025,.041,0],[.03,.041,0]], .004, 12)
  g.finish(watch,'Dive computer')
  return { harness, fins, watch }
}

const abs = Math.abs
