import type { Scene } from '@babylonjs/core/scene.js'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js'
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js'
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js'
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js'
import { Constants } from '@babylonjs/core/Engines/constants.js'
import { SpotLight } from '@babylonjs/core/Lights/spotLight.js'
import { Color3 } from '@babylonjs/core/Maths/math.color.js'
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import { Joinery, tau, type Point } from './yachtGeometry.ts'
import { deckHeight, stations, mainDeck, platform, lowerDeck, halfBeam, stairs, stern, flybridge } from './yachtWalk.ts'

const rgb = (hex: string) => Color3.FromHexString('#' + hex).toLinearSpace()
const clamp = (v: number) => Math.min(1, Math.max(0, v))

// Tileable micro-normal field for beads on the exterior of the glazing.
// Only a texture offset and the bump strength change while the storm runs.
function rainBeads(scene: Scene) {
  const size = 512, data = new Uint8Array(size * size * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = 128
    data[i + 2] = data[i + 3] = 255
  }
  let seed = 328727
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let i = 0; i < 1680; i++) {
    const x = random() * size, y = random() * size, w = 1.1 + 3.7 * random() ** 3, h = w * (1 + random() ** 6 * 3)
    for (let j = Math.floor(y - h); j < y + h; j++) {
      for (let k = Math.floor(x - w); k < x + w; k++) {
        const u = (k - x) / w, v = (j - y) / h, d = 1 - u * u - v * v
        if (d < 0) continue
        const index = ((j + size) % size * size + (k + size) % size) * 4
        data[index] = 128 + 127 * u
        data[index + 1] = 128 + 127 * v
        data[index + 2] = 128 + 127 * Math.sqrt(d)
      }
    }
  }
  const beads = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE)
  beads.wrapU = beads.wrapV = Texture.WRAP_ADDRESSMODE
  beads.gammaSpace = false
  beads.level = .001
  return beads
}

// Continuous brushing, short hairline marks and the slower variation left
// by polishing passes. The maps share their generating field.
function brushedSteel(scene: Scene, material: PBRMaterial) {
  const n = 512, normal = new Uint8Array(n * n * 4), arm = new Uint8Array(n * n * 4)
  let seed = 74831
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let y = 0; y < n; y++) {
    const groove = rand() - .5, shift = rand() * tau
    for (let x = 0; x < n; x++) {
      const index = 4 * (y * n + x)
      const line = groove * (.77 + .23 * Math.sin(shift + 3 * tau * x / n))
      const polish = Math.sin(3 * tau * y / n + .63 * Math.sin(x * tau / n))
      normal.set([126 + 4 * rand(), 125 + 34 * line + 2 * polish + 6 * rand(), 254, 255], index)
      arm.set([255, 132 + 56 * line + 6 * polish + 4 * rand(), 255, 255], index)
    }
  }
  const map = (data: Uint8Array) => {
    const t = RawTexture.CreateRGBATexture(data, n, n, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE)
    t.gammaSpace = false
    t.uScale = 1.23
    t.vScale = 2.65
    t.anisotropicFilteringLevel = 1
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE
    return t
  }
  material.bumpTexture = map(normal)
  material.bumpTexture.level = .57
  material.metallicTexture = map(arm)
  material.useRoughnessFromMetallicTextureAlpha = false
  material.useRoughnessFromMetallicTextureGreen = true
}

function finishes(scene: Scene) {
  const solid = (name: string, color: string, roughness: number, metallic = 0) => {
    const m = new PBRMaterial(name, scene)
    m.albedoColor = rgb(color)
    m.roughness = roughness
    m.metallic = metallic
    return m
  }
  const scanned = (name: string, source: string, tint: string, scale: number, rough: number, bump: number) => {
    const m = solid(name, tint, rough)
    const map = (which: string) => {
      const t = new Texture('./yacht/' + source + '_' + which + (source === 'teak_veneer' ? '_2k.jpg' : '_1k.jpg'), scene)
      t.gammaSpace = which === 'diff'
      t.uScale = t.vScale = scale
      t.anisotropicFilteringLevel = source === 'rough_linen' || source === 'leather_white' ? 1 : 8
      return t
    }
    m.albedoTexture = map('diff')
    m.bumpTexture = map('nor_gl')
    m.bumpTexture.level = bump
    m.metallicTexture = map('arm')
    m.useAmbientOcclusionFromMetallicTextureRed = true
    m.useRoughnessFromMetallicTextureAlpha = false
    m.useRoughnessFromMetallicTextureGreen = true
    return m
  }
  const teak = scanned('Oiled teak', 'teak_veneer', 'e3d8ce', .61, .827, .91)
  const wood = scanned('Satin joinery', 'wood_table_001', 'f6ece4', .74, .8, .34)
  const stone = solid('Honed stone', 'fff6e4', .841)
  const marbleMap = (tag: string) => {
    const t = new Texture('./yacht/Marble003_1K-JPG_' + tag + '.jpg', scene)
    t.gammaSpace = tag === 'Color'
    t.uScale = t.vScale = .421
    t.anisotropicFilteringLevel = 8
    return t
  }
  stone.albedoTexture = marbleMap('Color')
  stone.metallicTexture = marbleMap('Roughness')
  stone.useRoughnessFromMetallicTextureAlpha = false
  stone.useRoughnessFromMetallicTextureGreen = true
  stone.bumpTexture = marbleMap('NormalGL')
  stone.bumpTexture.level = .36
  const hide = scanned('Marine upholstery', 'leather_white', 'f3e5d0', 2.15, .95, .43)
  const linen = scanned('Woven linen', 'rough_linen', 'ffffff', 3.15, 1, .73)
  linen.albedoColor = new Color3(2.441, 1.48, .915)
  const textile = solid('Midnight canvas', '3c5669', .95)
  textile.bumpTexture = linen.bumpTexture
  textile.albedoTexture = linen.albedoTexture
  const pearl = solid('Ivory gelcoat', 'edece6', .245)
  const ink = solid('Atlantic blue hull', '173044', .22, .21)
  const white = solid('Warm lining', 'd8d2c6', .63)
  const chrome = solid('Polished stainless', 'dce5e7', .16, .82)
  const steel = solid('Satin steel', 'bec8ce', .758, .826)
  brushedSteel(scene, steel)
  const brass = solid('Brushed brass', 'dbb478', .27, .69)
  const black = solid('Gasket', '19232a', .49)
  const gloss = solid('Obsidian glass', '0d151e', .12, .2)
  const orange = solid('Rescue orange', 'ec582f', .47)
  const glass = solid('Smoked safety glass', '7894a0', .10, .04)
  glass.alpha = .118
  glass.backFaceCulling = false
  glass.twoSidedLighting = true
  glass.directIntensity = 0
  glass.specularIntensity = .032
  glass.metallicF0Factor = .244
  glass.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND
  glass.bumpTexture = rainBeads(scene)
  const lamps = solid('Concealed lighting', 'ece0c4', .46)
  const led = solid('Status lamps', '6bafba', .32)
  led.emissiveColor = new Color3(.17, .86, 1.06)
  ink.backFaceCulling = pearl.backFaceCulling = false
  ink.twoSidedLighting = pearl.twoSidedLighting = true
  return { teak, wood, stone, hide, linen, textile, pearl, ink, white, chrome, steel, brass, black, gloss, orange, glass, lamps, led }
}
type Finishes = ReturnType<typeof finishes>

function practicals(scene: Scene, g: Joinery, m: Finishes) {
  // A soft, additive light footprint under the fixed sconce and toe-kick
  // fittings. These very small lights do not each need a per-pixel pass.
  const n = 96, data = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = 2 * (i + .5) / n - 1, y = 2 * (j + .5) / n - 1
      const offset = 4 * (i + n * j)
      const light = clamp(1 - x ** 4) ** 2 * clamp(1 - y * y) ** 4
      data[offset] = data[offset + 1] = data[offset + 2] = 255
      data[offset + 3] = Math.round(light * 255)
    }
  }
  const glow = RawTexture.CreateRGBATexture(data, n, n, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE)
  glow.hasAlpha = true
  const pools = new StandardMaterial('Recessed amber pools', scene)
  pools.disableLighting = true
  pools.diffuseColor = Color3.Black()
  pools.emissiveColor = new Color3(1, .569, .19)
  pools.alphaMode = Constants.ALPHA_ADD
  pools.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND
  pools.opacityTexture = glow
  pools.backFaceCulling = false
  // Ground strips sit slightly above the planks, behind the toe recess.
  for (const [x, y, z, w, d] of [
    [-1.505, 1.453, -.193, 1.25, 4.35], [1.767, 1.453, -3.99, .86, 3.77],
    [-1.431, 1.453, -4.1, .66, 3.39], [.94, 1.453, 4.348, 1.99, 1.432],
    [-.112, 1.453, -6.012, 1.352, 1.61], [1.758, -.816, 2.093, .866, 8.782],
    [0, -.816, -3.55, 2.245, 1.262], [-1.438, -.816, -.744, 1.35, .841],
    [-1.47, -.286, -5.619, .863, .773], [1.47, -.286, -5.619, .863, .773],
    [-1.932, 1.453, -8.314, .845, 2.6], [1.867, 1.453, -9.14, 1.221, .8]
  ]) g.display(pools, x, y, z, w, d, Math.PI / 2)
  for (const x of [-1.474, 1.474]) g.display(pools, x, .213, -5.841, .947, 1.291, 0)
  g.box(m.lamps, -1.441, 1.541, -4.117, .029, .017, 2.993, .006)
  g.box(m.lamps, 1.762, 1.546, -3.994, .027, .016, 3.303, .006)
  g.box(m.lamps, 1.062, 1.573, 4.432, 1.841, .016, .029, .007)
  g.box(m.lamps, -.014, -.522, -3.53, 1.789, .018, .028, .007)
  g.box(m.lamps, -1.476, -.141, -1.322, 1.167, .018, .024, .006)
  for (const x of [-2.111, 2.111]) {
    g.box(m.lamps, x, 1.123, -3.78, .022, .018, 4.166, .007)
    g.box(m.lamps, x, 3.505, -1.516, .021, .015, 9.489, .006)
  }
  for (const [x, z] of [[.172, -4.233], [-.477, 1.027]]) {
    g.tube(m.wood, [[x, 3.607, z], [x, 3.67, z]], .208, 40)
    g.tube(m.brass, [[x, 3.587, z], [x, 3.613, z]], .192, 40)
    g.tube(m.lamps, [[x, 3.583, z], [x, 3.591, z]], .164, 40)
    g.ring(m.chrome, x, 3.583, z, .174, .004)
  }
  for (const z of [-9.717, -6.88, -3.56, -.8, 2.67, 6.03, 8.873]) {
    for (const side of [-1, 1]) {
      const x = side * (halfBeam(z) - .078)
      g.box(m.steel, x, 1.553, z, .118, .102, .231, .037)
      g.box(m.lamps, x - side * .044, 1.547, z, .045, .043, .154, .014)
      g.display(pools, x - side * .18, 1.453, z, .68, 1.143, Math.PI / 2)
    }
  }
  return pools
}

function drawHull(g: Joinery, m: Finishes) {
  const { pearl, ink, steel, black, chrome, teak, wood, white, gloss, lamps } = m
  const zs = Array.from({ length: 93 }, (_, i) => stern.z0 + (12 - stern.z0) * i / 92)
  const sheer = (z: number) => .21 * clamp((z - 5) / 7) ** 2
  const sides = [-1, 1]
  for (const side of sides) {
    const curve = (scale: number, y: number, offset = 0, rise = 0, list = zs): Point[] =>
      list.map(z => [side * (halfBeam(z) * scale + offset), y + rise * sheer(z), z])
    const band = (mat: PBRMaterial, low: Point[], high: Point[]) =>
      side < 0 ? g.strip(mat, low, high) : g.strip(mat, high, low)
    const keel = curve(0, -1.48, 0, 4.5)
    const chine = curve(.74, -.88, 0, 2.6)
    const water = curve(.91, -.20, 0, 1.4)
    const boot = curve(.924, -.10, 0, 1.4)
    const shoulder = curve(.996, 1.23)
    const rim = curve(1, 1.44)
    const rail = curve(1, 1.65, 0, 1)
    band(ink, keel, chine)
    band(ink, chine, water)
    band(pearl, water, boot)
    band(ink, boot, shoulder)
    band(pearl, shoulder, rim)
    band(pearl, rim, rail)
    g.tube(black, curve(.998, 1.29, .014), .047)
    g.tube(chrome, curve(.998, 1.29, .049), .019)
    g.tube(steel, curve(.745, -.867), .037)
    g.tube(pearl, curve(.99, 1.63, -.026, 1), .059)
    const lifeline = curve(1, 2.37, -.121, 1, zs.filter(z => z <= 11.75))
    g.tube(chrome, lifeline, .024, 12)
    for (const y of [1.91, 2.117]) g.tube(steel, curve(1, y, -.121, 1, zs.filter(z => z <= 11.75)), .008, 6)
    for (let i = 0; i < lifeline.length; i += 5) {
      const [x, y, z] = lifeline[i]
      g.tube(chrome, [[x, 1.45, z], [x, y, z]], .019)
      g.tube(steel, [[x, 1.45, z], [x, 1.474, z]], .056)
    }
    // Long flush hull lights and their polished frames.
    for (const z of [-4.75, -3.66, -2.57, -.06, 1.03, 3.42, 4.51]) {
      const x = side * halfBeam(z) * .962
      g.box(steel, x, .612, z, .068, .402, .97, .033, 0, 0, -side * .156)
      g.box(gloss, x + side * .032, .606, z, .044, .343, .90, .021, 0, 0, -side * .156)
    }
    // Cleats with rounded horns and recessed fasteners.
    for (const z of [-10.23, -5.6, .7, 6.57, 9.71]) {
      const x = side * (halfBeam(z) - .23)
      g.box(steel, x, 1.474, z, .117, .044, .35, .017)
      for (const k of sides) {
        g.tube(chrome, [[x, 1.48, z + k * .087], [x, 1.558, z + k * .064], [x, 1.567, z + k * .13], [x, 1.589, z + k * .192]], .024)
        g.tube(black, [[x, 1.49, z + k * .138], [x, 1.50, z + k * .138]], .012)
      }
      g.tube(chrome, [[x, 1.557, z - .08], [x, 1.557, z + .08]], .023)
    }
  }
  for (const y of [1.91, 2.117, 2.37]) {
    const end = zs[zs.length - 3], x = halfBeam(end) - .121, h = y + sheer(end)
    g.tube(chrome, [[-x, h, end], [0, h, end + .09], [x, h, end]], y > 2.2 ? .024 : .008)
  }
  // Transom, integral bathing platform, telescoping ladder.
  // Cap the same sections used to loft the hull, including the V-shaped
  // keel below the waterline and the narrow stem at the bow.
  for (const z of [stern.z0, 12]) {
    const w = halfBeam(z), up = sheer(z)
    const section = [[.0001, -1.48 + up * 4.5], [.74, -.88 + up * 2.6], [.91, -.20 + up * 1.4],
      [.924, -.10 + up * 1.4], [.996, 1.23], [1, 1.44]]
    for (let i = 1; i < section.length; i++) {
      const edge = (k: number): Point[] => [[-w * section[k][0], section[k][1], z], [w * section[k][0], section[k][1], z]]
      if (z < 0 && i === section.length - 1) continue
      if (z < 0 && i === section.length - 2) {
        // The swimming steps occupy a recessed cutout on the starboard side.
        g.strip(ink, [[-w * .955, .533, z], [w * .955, .533, z]], edge(i - 1))
        g.strip(ink, [[-w * .996, 1.32, z], [1.296, 1.32, z]], [[-w * .955, .533, z], [1.296, .533, z]])
        g.strip(ink, [[2.484, 1.32, z], [w * .996, 1.32, z]], [[2.484, .533, z], [w * .955, .533, z]])
      } else if (z < 0) g.strip(i === 3 ? pearl : ink, edge(i), edge(i - 1))
      else g.strip(i === 3 || i === 5 ? pearl : ink, edge(i - 1), edge(i))
    }
  }
  g.box(ink, 0, .348, -10.771, 5.21, .346, .188, .066)
  g.box(pearl, -.75, 1.08, -10.742, 4.11, 1.16, .21, .093)
  g.box(ink, -.75, 1.046, -10.858, 3.81, .645, .051, .025)
  g.box(wood, -.75, 1.046, -10.886, 3.727, .552, .024, .011)
  for (const y of [.82, 1.272]) g.box(m.brass, -.75, y, -10.899, 3.637, .011, .011)
  for (const x of [-2.255, .755]) {
    g.tube(steel, [[x, 1.05, -10.915], [x, 1.05, -10.897]], .077, 24)
    g.tube(black, [[x, 1.05, -10.922], [x, 1.05, -10.913]], .045, 22)
    g.box(chrome, x, 1.05, -10.938, .063, .014, .029, .006)
  }
  // Raised, hand-set stainless transom lettering. Work in cap-height units.
  const lettering = [
    [[[0, 0], [.40, 1], [.80, 0]], [[.129, .322], [.671, .322]]],
    [[[0, 0], [0, 1], [.34, 1], [.52, .95], [.68, .8], [.75, .6], [.75, .4], [.68, .2], [.52, .05], [.34, 0], [0, 0]]],
    [[[0, 0], [0, 1], [.458, 1], [.62, .932], [.697, .79], [.697, .643], [.62, .498], [.458, .43], [0, .43]], [[.381, .43], [.743, 0]]],
    [[[.27, 0], [.27, 1]]],
    [[[0, 0], [0, 1], [.711, 1]], [[0, .5], [.539, .5]]],
    [[[0, 1], [.793, 1]], [[.396, 1], [.396, 0]]]
  ]
  lettering.forEach((paths, i) => {
    for (const path of paths) g.tube(chrome, path.map(([u, v]) => [-1.815 + i * .374 + u * .33, .885 + v * .327, -10.928]), .02, 10)
  })
  g.box(pearl, 2.65, 1.07, -10.727, .34, 1.18, .23, .071)
  g.box(pearl, 0, .397, -11.40, 5.54, .28, 1.24, .12)
  g.box(black, 0, .539, -11.4, 5.33, .014, 1.13, .006)
  for (let i = 0; i < 45; i++) g.box(teak, (i - 22) * .118, .546, -11.4, .114, .008, 1.106)
  for (const x of [1.49, 2.01]) {
    g.tube(chrome, [[x, .55, -11.61], [x, .78, -11.63], [x, .803, -11.76], [x, .803, -11.94], [x, .759, -12.075], [x, .635, -12.105], [x, -.73, -12.105]], .024, 12)
    g.tube(steel, [[x, .55, -11.61], [x, .58, -11.61]], .062)
  }
  for (let i = 0; i < 4; i++) {
    g.box(steel, 1.75, .361 - .29 * i, -12.11, .53, .039, .137, .014)
    g.box(black, 1.75, .383 - .29 * i, -12.11, .431, .012, .109, .004)
  }
  for (const x of [-2.64, -1.39, -.12, 1.237]) g.tube(chrome, [[x, 1.57, -10.74], [x, 2.27, -10.74]], .025)
  g.tube(chrome, [[-2.68, 2.27, -10.74], [1.237, 2.27, -10.74]], .025)
  g.tube(steel, [[-2.68, 1.95, -10.74], [1.237, 1.95, -10.74]], .009)
  for (let i = 0; i < stern.count; i++) {
    const run = (stern.z1 - stern.z0) / stern.count
    const h = (mainDeck - platform) * (i + 1) / stern.count
    const z = stern.z0 + (i + .5) * run
    g.box(pearl, 1.895, platform + h / 2 - .015, z, 1.17, h, run, .011)
    g.box(teak, 1.895, platform + h - .012, z, 1.133, .024, run + .005, .006)
    g.box(lamps, 1.895, platform + h - .058, z - run / 2, .37, .013, .008)
  }
  g.tube(chrome, [[2.472, .55, -10.82], [2.472, 1.426, -10.82], [2.472, 2.33, -9.546], [2.472, 1.45, -9.546]], .026)

  // Caulked deck. Partition it at real hatch and stair boundaries, then
  // clip each longitudinal plank against the curved sheer.
  const intervals = [stern.z0, stern.z1, stairs.z0, stairs.z1, 12]
  const xs = [stern.x0, stern.x1, stairs.x0, stairs.x1, -3.14, 3.14]
  for (let i = -27; i <= 27; i++) if (xs.every(x => Math.abs(x - i * .114) > .03)) xs.push(i * .114)
  xs.sort((a, b) => a - b)
  for (let i = 0; i < xs.length - 1; i++) {
    const left = xs[i], right = xs[i + 1], x = (left + right) / 2, a = Math.abs(x)
    const fore = 4 + 8 * Math.max(0, (3.14 - a) / 3.085) ** (1 / 2.68)
    const aft = -7 - Math.sqrt((3.14 - a) / .022)
    for (let j = 0; j < intervals.length - 1; j++) {
      if ((j === 0 && x > stern.x0 && x < stern.x1) || (j === 2 && x > stairs.x0 && x < stairs.x1)) continue
      const start = Math.max(aft, intervals[j]), end = Math.min(fore, intervals[j + 1])
      if (end <= start) continue
      g.box(black, x, mainDeck - .074, (start + end) / 2, right - left + .001, .135, end - start)
      let at = start
      for (let k = 0; at < end - .001; k++) {
        const length = k === 0 ? .771 + ((i * 3) % 7) * .472 : 3.37 + .334 * Math.sin(i * 17 + k * 109)
        const finish = end - at < length + .39 ? end : at + length
        const run = finish - at
        g.box(teak, x, mainDeck - .006, at + run * .5, right - left - .004, .012, run - .003,
          .0015, 0, 0, 0, .921 + .103 * Math.sin(i * 91.4 + k * 1.507))
        at = finish
      }
    }
  }
  // An actual lined overhead, with a matching stair opening.
  for (const [x0, x1, z0, z1] of [[-2.34, 2.34, -6.4, stairs.z0], [-2.34, stairs.x0, stairs.z0, stairs.z1],
    [stairs.x1, 2.34, stairs.z0, stairs.z1], [-2.34, 2.34, stairs.z1, 6.47]]) {
    g.box(white, (x0 + x1) / 2, 1.286, (z0 + z1) / 2, x1 - x0, .068, z1 - z0)
  }
  // Bow sun pads, timber base, windlass and chain locker.
  g.box(pearl, 0, 1.628, 7.625, 2.137, .356, 2.464, .113)
  g.box(wood, 0, 1.794, 7.625, 2.11, .051, 2.414, .019)
  for (const side of sides) {
    const x = side * .517
    g.box(m.hide, x, 1.91, 7.625, 1.028, .18, 2.34, .082)
    g.welt(white, x, 1.955, 7.625, 1.021, 2.332, .078)
    g.box(m.hide, x, 2.092, 6.906, .86, .186, .46, .089, .23)
    g.box(m.textile, x, 2.018, 8.33, .998, .044, .556, .019)
  }
  g.box(steel, 0, 1.47, 10.05, .76, .042, 1.08, .019)
  g.box(teak, 0, 1.491, 10.05, .705, .017, 1.028, .008)
  for (const [h, r] of [[1.54, .16], [1.64, .10], [1.711, .14]]) g.tube(chrome, [[0, h - .05, 10.45], [0, h + .05, 10.45]], r, 28)
  for (let i = 0; i < 19; i++) g.ring(steel, .012, 1.502, 10.61 + .052 * i, .034, .008, i % 2 ? 'y' : 'x', 14)
}

function runningGear(g: Joinery, m: Finishes, root: TransformNode) {
  const bronze = new PBRMaterial('Cast bronze', root.getScene())
  bronze.albedoColor = rgb('c3864a')
  bronze.metallic = .734
  bronze.roughness = .34
  bronze.backFaceCulling = false
  bronze.twoSidedLighting = true
  return [-1, 1].map(side => {
    const x = side * 1.413
    g.tube(m.steel, [[x, -.959, -6.597], [x, -1.714, -9.598]], .061, 20)
    g.tube(m.ink, [[x, -1.12, -9.077], [x, -1.631, -9.218]], .068)
    g.tube(m.steel, [[x, -1.646, -9.334], [x, -1.597, -9.117]], .098, 20)
    g.tube(m.steel, [[x, -1.111, -10.196], [x, -1.668, -10.196]], .053, 16)
    const screw = new Joinery()
    screw.tube(bronze, [[0, 0, -.143], [0, 0, .143]], .107, 26)
    screw.tube(bronze, [[0, 0, -.184], [0, 0, -.14]], .071, 10)
    screw.tube(m.steel, [[0, 0, -.207], [0, 0, -.179]], .038)
    for (let i = 0; i < 5; i++) {
      const blade = (k: number): Point[] => {
        const t = k / 18, radius = .082 + t * .396
        const width = .067 * (1 - t) + .112 * Math.sin(Math.PI * t) ** .48
        return Array.from({ length: 8 }, (_, j) => {
          const u = j / 3.5 - 1
          const angle = i * tau / 5 + side * (.48 * t * t + u * width / radius)
          return [radius * Math.cos(angle), radius * Math.sin(angle), width * (u * (.81 - .59 * t) + .17 * (1 - u * u))]
        })
      }
      for (let k = 0; k < 18; k++) screw.strip(bronze, blade(k), blade(k + 1))
    }
    const prop = new TransformNode('Screw ' + side, root.getScene())
    prop.parent = root
    prop.position.set(x, -1.717, -9.617)
    prop.rotation.x = -.236
    screw.finish(prop, 'Propeller')
    const rudder = new TransformNode('Rudder ' + side, root.getScene())
    rudder.parent = root
    rudder.position.set(x, -1.676, -10.197)
    const foil = new Joinery()
    foil.box(m.ink, 0, 0, -.143, .127, .872, .531, .062, .091)
    foil.box(m.steel, 0, -.379, -.212, .139, .062, .464, .028)
    foil.finish(rudder, 'Rudder blade')
    return { prop, rudder, side }
  })
}

function cabinShell(g: Joinery, m: Finishes, slider: Joinery) {
  const { white, pearl, chrome, black, steel, glass, wood, hide, lamps, led, textile } = m
  // Rear bulkhead with a three-part sliding glass wall.
  for (const side of [-1, 1]) {
    const x = side * 2.284
    g.box(pearl, x, 1.872, -.523, .132, .844, 11.82, .033)
    g.box(wood, x - side * .075, 1.874, -.526, .032, .765, 11.7, .009)
    g.box(wood, x, 2.299, -.526, .229, .061, 11.781, .015)
    g.box(black, x, 2.348, -.542, .126, .063, 11.66, .014)
    g.box(black, x - side * .102, 3.615, -.714, .151, .122, 11.338, .018)
    // Raked buttresses tie the coachroof to the sides of the saloon.
    // The trailing edges sweep towards the boarding steps.
    const support = (outline: [number, number][], offset: number, depth: number, finish: PBRMaterial) => {
      const a: Point[] = outline.map(([y, z]) => [x + side * offset, y, z])
      const b: Point[] = outline.map(([y, z]) => [x + side * (offset + depth), y, z])
      const centerY = outline.reduce((sum, p) => sum + p[0], 0) / outline.length
      const centerZ = outline.reduce((sum, p) => sum + p[1], 0) / outline.length
      g.strip(finish, [...a, a[0]], [...b, b[0]])
      for (const line of [a, b]) {
        for (let i = 0; i < line.length; i++) {
          const current = line[i], next = line[(i + 1) % line.length]
          const mid: Point = [line[0][0], (current[1] + next[1]) / 2, (current[2] + next[2]) / 2]
          g.strip(finish, [current, mid], [[line[0][0], centerY, centerZ], next])
        }
      }
    }
    support([[1.46, -7.22], [1.46, -6.13], [3.86, -5.22], [3.86, -6.16], [2.29, -6.945]], -.029, .132, pearl)
    support([[1.58, -6.936], [1.58, -6.68], [3.567, -5.698], [3.567, -5.882]], .104, .014, m.ink)
    support([[2.249, 4.953], [2.249, 5.46], [3.816, 5.006], [3.816, 4.721]], -.101, .17, pearl)
    g.box(m.ink, side * 2.352, 2.251, -.366, .073, .187, 10.823, .029)
    g.box(chrome, side * 2.394, 2.172, -.363, .018, .026, 10.735, .008)
    g.box(m.ink, side * 2.425, 3.891, -.526, .044, .087, 10.918, .017)
    g.tube(chrome, [[side * 2.429, 3.831, -6.009], [side * 2.429, 3.831, 4.829]], .015)
    const breaks = [-6.343, -4.212, -2.1, -.225, 1.72, 2.691, 4.882]
    for (let i = 0; i < breaks.length; i++) {
      const z = breaks[i]
      g.box(black, x - side * .049, 2.965, z, .124, 1.30, .087, .012, 0, 0, side * .084)
      if (i === 0) continue
      const prev = breaks[i - 1]
      g.strip(glass, [[x, 2.376, prev], [x, 2.376, z]],
        [[x - side * .099, 3.581, prev], [x - side * .099, 3.581, z]])
      g.box(chrome, x - side * .118, 3.496, z, .038, .194, .048, .014, 0, 0, side * .09)
    }
    g.strip(glass, [[x, 2.376, 4.882], [x, 2.376, 5.375]],
      [[x - side * .099, 3.581, 4.882], [x - side * .099, 3.581, 4.919]])
    g.box(pearl, x, 2.559, -6.337, .206, 2.235, .264, .054)
    g.box(wood, side * 2.128, 2.535, -6.362, .188, 2.169, .133, .035)
    g.box(black, side * .717, 2.549, -6.389, .081, 2.169, .067, .015)
    g.strip(glass, [[side * .721, 1.49, -6.397], [side * 2.112, 1.49, -6.397]],
      [[side * .721, 3.57, -6.397], [side * 2.112, 3.57, -6.397]])
    slider.box(black, side * .679, 2.547, -6.459, .055, 2.141, .054, .009)
    slider.tube(chrome, [[-.609, 2.324, -6.451], [-.609, 2.324, -6.451 + side * .09], [-.609, 2.718, -6.451 + side * .09], [-.609, 2.718, -6.451]], .015)
    for (const y of [1.492, 3.588]) {
      g.box(steel, side * 1.083, y, -6.398, 2.167, .043, .159, .011)
      if (side === 1) slider.box(black, 0, y, -6.46, 1.355, .042, .051)
    }
    // Ceiling ribs, concealed warm edge strips and downlights.
    g.box(wood, side * 1.934, 3.615, -.73, .516, .134, 11.283, .037)
    g.box(lamps, side * 1.667, 3.61, -.73, .022, .034, 11.122, .007)
    for (let i = 0; i < 7; i++) {
      const z = -5.73 + i * 1.654
      g.tube(steel, [[side * 1.899, 3.529, z], [side * 1.899, 3.554, z]], .077, 18)
      g.tube(lamps, [[side * 1.899, 3.525, z], [side * 1.899, 3.532, z]], .058, 18)
    }
  }
  slider.strip(glass, [[-.681, 1.501, -6.461], [.681, 1.501, -6.461]], [[-.681, 3.564, -6.461], [.681, 3.564, -6.461]])
  g.box(wood, 0, 3.621, -6.362, 4.522, .15, .206, .019)
  g.box(pearl, -.497, 3.819, -6.204, 3.75, .295, .469, .081)
  g.box(m.ink, -.497, 3.82, -6.441, 3.689, .085, .027, .01)
  g.box(black, .758, 2.566, -6.307, .102, .167, .039, .012)
  g.box(steel, .758, 2.572, -6.282, .076, .106, .023, .007, .1)
  g.box(led, .758, 2.504, -6.279, .038, .006, .006)
  g.box(pearl, 0, 3.821, -.528, 4.908, .298, 11.26, .122)
  g.box(white, 0, 3.711, -.719, 4.356, .09, 11.334, .031)
  for (let i = 0; i < 8; i++) g.box(wood, 0, 3.663, -6.06 + i * 1.521, 3.375, .017, .016)

  // The raked forward glazing and the wiper assemblies follow the same
  // slope. Stand at the wheel to sight the horizon between the mullions.
  g.box(pearl, 0, 1.882, 5.383, 4.652, .864, .149, .039)
  g.box(black, 0, 2.344, 5.363, 4.556, .091, .121, .022)
  g.box(black, 0, 3.604, 4.918, 4.425, .138, .189, .027)
  const frames = [-2.224, -.522, .418, 1.679, 2.224]
  for (let i = 0; i < frames.length; i++) {
    const x = frames[i]
    g.box(black, x, 2.965, 5.146, .088, 1.337, .111, .021, -.361)
    if (i) g.strip(glass, [[frames[i - 1], 2.349, 5.376], [x, 2.349, 5.376]],
      [[frames[i - 1], 3.588, 4.912], [x, 3.588, 4.912]])
  }

  // Saloon. Individual tailored pads, bolsters, edge piping and cushions.
  g.box(wood, -1.829, 1.618, -4.118, .807, .337, 3.084, .062)
  for (let i = 0; i < 3; i++) {
    const z = -5.074 + .962 * i
    g.cushion(m.linen, -1.796, 1.864, z, .877, .221, .966)
    g.cushion(m.linen, -2.072, 2.129, z, .566, .26, .957, 0, 0, 1.743)
    for (const dx of [-.336, .337]) {
      for (let j = 0; j < 36; j++) {
        const dz = z - .376 + j * .021
        g.tube(white, [[-1.796 + dx, 1.938, dz], [-1.796 + dx, 1.939, dz + .013]], .0013, 4)
      }
    }
  }
  for (const side of [-1, 1]) {
    g.box(m.linen, -1.794, 1.96, -4.115 + side * 1.493, .869, .342, .157, .076)
    g.cushion(textile, -1.773, 2.171, -4.115 + side * 1.051, .477, .244, .457, .125, side * .234, 1.823, true)
    g.box(chrome, -.622, 1.673, -4.106 + side * .545, .07, .444, .073, .017)
    g.box(steel, -.622, 1.467, -4.106 + side * .545, .381, .037, .249, .018)
  }
  g.box(wood, -.622, 1.916, -4.106, .589, .075, 1.661, .034)
  g.box(m.stone, -.622, 1.953, -4.106, .527, .016, 1.6, .006)
  // Bound pilot book and ceramic cup.
  for (let i = 0; i < 2; i++) {
    const y = 1.981 + .041 * i
    g.box(i ? textile : wood, -.65, y, -4.516, .303, .041, .396, .007, 0, i * .21)
    g.box(white, -.646, y, -4.516, .304, .031, .382, .007, 0, i * .21)
  }
  g.turn(wood, -.565, 1.961, -3.733, [[.001, 0], [.079, 0], [.08, .004], [.079, .006], [.001, .006]], 40)
  g.turn(pearl, -.565, 1.967, -3.733, [[.001, 0], [.03, 0], [.031, .003], [.034, .004], [.038, .011],
    [.042, .029], [.046, .083], [.047, .1], [.046, .102], [.044, .103], [.042, .102], [.041, .099],
    [.037, .035], [.033, .016], [.03, .011], [.001, .011]], 48)
  g.turn(m.ink, -.565, 1.967, -3.733, [[.0466, .092], [.047, .094], [.0469, .096]], 48)
  g.turn(wood, -.565, 1.967, -3.733, [[.041, .081], [.04, .082], [.037, .081], [.001, .081]], 48)
  const handle: Point[] = []
  for (let i = 0; i <= 24; i++) {
    const a = tau * i / 48
    const offset = .044 + .043 * Math.sin(a) ** .693 + .003 * Math.cos(a)
    handle.push([-.565 + .851 * offset, 2.023 + .031 * Math.cos(a), -3.733 + .525 * offset])
  }
  g.tube(pearl, handle, .0077, 14)
  for (const [dx, dz] of [[.015, -.009], [-.008, .022], [-.014, -.019]]) g.ring(m.brass, -.565 + dx, 2.048, -3.733 + dz, .003, .0004, 'y', 12)
  // Opposite sideboard and speaker grilles.
  g.box(wood, 1.998, 1.825, -3.996, .456, .733, 3.335, .028)
  g.box(m.stone, 1.984, 2.197, -3.996, .489, .042, 3.389, .014)
  for (let i = 0; i < 6; i++) {
    const z = -5.387 + i * .556
    g.box(wood, 1.758, 1.852, z, .042, .616, .542, .009)
    g.tube(m.brass, [[1.728, 2.078, z], [1.753, 2.078, z]], .023, 16)
    if (i === 0 || i === 5) {
      g.tube(black, [[1.72, 1.82, z], [1.75, 1.82, z]], .172, 30)
      g.ring(steel, 1.719, 1.82, z, .161, .006, 'x')
      for (let j = -7; j <= 7; j++) {
        const d = Math.sqrt(.154 ** 2 - (j * .02) ** 2)
        g.box(steel, 1.715, 1.82 + j * .02, z, .005, .004, 2 * d)
      }
    }
  }
  // Bound cruising guides held between brass bookends.
  const covers = [textile, black, m.ink, m.orange, wood, textile, m.ink, black]
  let cursor = -3.478
  for (const z of [cursor - .036, cursor + .413]) {
    g.box(m.brass, 1.978, 2.329, z, .259, .216, .012, .005)
    g.box(m.brass, 1.978, 2.226, z + (z < cursor ? -.043 : .043), .259, .011, .088)
  }
  for (let i = 0; i < covers.length; i++) {
    const h = .276 + Math.sin(i * 2.65) * .034, w = .041 + (i % 4) * .007
    g.box(white, 1.978, 2.222 + h / 2, cursor, .186, h - .012, w - .006)
    for (const side of [-1, 1]) g.box(covers[i], 1.972, 2.222 + h / 2, cursor + side * (w - .004) / 2, .209, h, .004)
    g.box(covers[i], 1.869, 2.222 + h / 2, cursor, .017, h, w, .007)
    for (const dy of [.038, h - .043, h - .057]) g.box(m.brass, 1.86, 2.222 + dy, cursor, .002, .005, w * .84)
    cursor += w + .002
  }
  // Non-slip tray, retaining rails, beakers and a lidded carafe.
  g.box(wood, 1.99, 2.234, -4.638, .386, .029, .654, .014)
  g.welt(m.brass, 1.99, 2.293, -4.638, .362, .626, .023, .006)
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    const x = 1.99 + side * .174, z = -4.638 + end * .307
    g.tube(m.brass, [[x, 2.244, z], [x, 2.293, z]], .006, 8)
    const cx = 1.99 + side * .065, cz = -4.773 + end * .057
    g.tube(steel, [[cx, 2.248, cz], [cx, 2.351, cz]], .047, 22)
    g.tube(black, [[cx, 2.349, cz], [cx, 2.352, cz]], .041, 22)
    g.ring(chrome, cx, 2.353, cz, .044, .003)
  }
  g.tube(white, [[1.99, 2.248, -4.481], [1.99, 2.525, -4.481]], .084, 28)
  g.tube(steel, [[1.99, 2.525, -4.481], [1.99, 2.55, -4.481]], .084, 28)
  g.tube(wood, [[1.99, 2.55, -4.481], [1.99, 2.566, -4.481]], .027, 18)
  g.tube(m.brass, [[1.99, 2.486, -4.405], [1.99, 2.486, -4.343], [1.99, 2.355, -4.343], [1.99, 2.355, -4.406]], .012)
}

function galley(g: Joinery, m: Finishes, coldDoor: Joinery) {
  const { wood, pearl, white, black, chrome, steel, stone, brass, gloss, hide, lamps, led } = m
  // Sink and hob sit in an unbroken, full-depth stone worktop. Build the
  // four sections around the waste bowl to keep the bowl genuinely hollow.
  g.box(black, -1.937, 1.517, -.191, .519, .134, 3.88)
  g.box(wood, -1.889, 1.829, -.191, .66, .552, 3.86, .02)
  g.box(wood, -1.882, 1.926, -2.126, .744, .745, .051, .017)
  g.box(wood, -1.549, 2.185, -1.626, .032, .239, 1.047, .01)
  g.box(wood, -1.892, 2.198, .385, .654, .207, 2.695, .009)
  g.box(stone, -1.86, 2.322, .304, .76, .056, 2.89, .009)
  g.box(stone, -1.86, 2.322, -1.959, .76, .056, .398, .009)
  for (const x of [-2.1775, -1.5425]) g.box(stone, x, 2.322, -1.45, .125, .056, .639, .008)
  g.box(stone, -2.198, 2.406, -.208, .055, .139, 3.904, .011)
  for (const x of [-2.116, -1.604]) g.box(steel, x, 2.25, -1.45, .021, .188, .63, .008)
  for (const z of [-1.76, -1.14]) g.box(steel, -1.861, 2.25, z, .531, .188, .022, .008)
  g.box(steel, -1.861, 2.159, -1.45, .531, .022, .622, .01)
  g.welt(chrome, -1.86, 2.349, -1.45, .522, .624, .021, .007)
  g.tube(black, [[-1.94, 2.17, -1.45], [-1.94, 2.173, -1.45]], .044, 24)
  g.ring(chrome, -1.94, 2.175, -1.45, .045, .005)
  g.ring(steel, -1.94, 2.175, -1.45, .021, .003)
  for (let i = 0; i < 5; i++) {
    const a = i * tau / 5
    g.tube(steel, [[-1.94, 2.174, -1.45], [-1.94 + .044 * Math.cos(a), 2.174, -1.45 + .044 * Math.sin(a)]], .003, 6)
  }
  const gooseneck: Point[] = [[-2.155, 2.348, -1.633], [-2.155, 2.58, -1.633]]
  for (let i = 0; i <= 22; i++) {
    const a = i * Math.PI / 22
    gooseneck.push([-1.9975 - .1575 * Math.cos(a), 2.61 + .182 * Math.sin(a), -1.5415 - .0915 * Math.cos(a)])
  }
  gooseneck.push([-1.84, 2.573, -1.45])
  g.tube(chrome, gooseneck, .0146, 28)
  g.turn(chrome, -2.155, 2.35, -1.633, [[.048, 0], [.048, .006], [.045, .011], [.034, .016], [.032, .022],
    [.032, .105], [.031, .112], [.023, .122], [.021, .127], [.021, .158], [.019, .161], [.014, .163]])
  g.ring(black, -2.155, 2.351, -1.633, .048, .0018)
  g.ring(black, -2.155, 2.484, -1.633, .021, .0014)
  g.turn(chrome, -1.84, 2.559, -1.45, [[.014, .002], [.022, 0], [.023, .003], [.023, .037], [.021, .051], [.0145, .067]])
  g.ring(black, -1.84, 2.575, -1.45, .023, .0015)
  for (let i = 0; i < 6; i++) g.ring(steel, -1.84, 2.563 + i * .0017, -1.45, .023, .0006)
  g.tube(black, [[-1.84, 2.559, -1.45], [-1.84, 2.561, -1.45]], .015, 20)
  g.tube(steel, [[-2.155, 2.423, -1.633], [-2.155, 2.423, -1.566]], .022)
  g.tube(chrome, [[-2.155, 2.424, -1.566], [-2.126, 2.529, -1.566]], .009)
  g.tube(m.orange, [[-2.155, 2.423, -1.546], [-2.155, 2.423, -1.542]], .006, 12)
  g.tube(led, [[-2.145, 2.423, -1.546], [-2.145, 2.423, -1.542]], .005, 12)
  for (let i = 0; i < 8; i++) {
    const z = -2.063 + .034 * i
    g.tube(steel, [[-2.101, 2.353, z], [-1.624, 2.353, z]], .004, 8)
  }
  for (const x of [-2.072, -1.653]) g.tube(chrome, [[x, 2.361, -2.078], [x, 2.361, -1.816]], .004, 8)
  // Marine latches and soft-close drawer fronts.
  for (let i = 0; i < 5; i++) for (let j = 0; j < (i === 4 ? 1 : 3); j++) {
    const z = -1.74 + .773 * i, y = 2.172 - j * .236
    g.box(wood, -1.534, y, z, .048, .228, .76, .009)
    g.box(brass, -1.503, y + .031, z, .019, .047, .159, .007)
    g.box(black, -1.49, y + .031, z, .009, .026, .131, .004)
  }
  // Flush oven, rails, temperature controls and a two-zone induction plate.
  g.box(black, -1.531, 1.835, 1.351, .063, .458, .75, .017)
  g.box(gloss, -1.493, 1.827, 1.351, .016, .33, .629, .007)
  g.tube(chrome, [[-1.498, 2.003, 1.046], [-1.448, 2.003, 1.046], [-1.448, 2.003, 1.655], [-1.498, 2.003, 1.655]], .014)
  for (const z of [1.123, 1.574]) {
    g.tube(steel, [[-1.514, 2.156, z], [-1.45, 2.156, z]], .042, 20)
    g.box(black, -1.448, 2.174, z, .006, .022, .004)
  }
  g.box(gloss, -1.832, 2.357, 1.113, .566, .015, .918, .006)
  for (const [z, r] of [[1.03, .167], [1.409, .126]]) {
    for (const size of [r, r * .93]) g.ring(steel, -1.82, 2.365, z, size, .00135)
  }
  g.ring(white, -1.618, 2.366, .741, .014, .0015)
  for (let i = 0; i < 9; i++) g.box(i < 2 ? led : steel, -1.619, 2.366, .855 + .019 * i, .016, .002, .007)
  // Three-tier refrigerated locker, with bottles visible when opened.
  g.box(steel, -1.868, 2.436, 2.235, .708, 1.952, .966, .047)
  for (const z of [1.783, 2.687]) g.box(steel, -1.497, 2.664, z, .259, 1.453, .049, .017)
  for (const y of [1.936, 3.379]) g.box(steel, -1.497, y, 2.235, .259, .044, .924, .015)
  g.box(black, -1.524, 2.656, 2.235, .042, 1.43, .917, .017)
  g.box(white, -1.495, 2.647, 2.235, .028, 1.351, .879, .013)
  g.box(steel, -1.491, 1.713, 2.235, .065, .401, .891, .022)
  g.box(black, -1.454, 1.823, 2.235, .016, .052, .6, .005)
  for (const y of [2.021, 2.444, 2.866]) {
    g.box(steel, -1.447, y, 2.235, .111, .015, .832, .006)
    for (let i = 0; i < 5; i++) {
      const z = 1.953 + i * .139, mat = i < 2 ? m.ink : m.textile
      g.tube(mat, [[-1.437, y + .007, z], [-1.437, y + .216, z]], .047, 14)
      g.tube(white, [[-1.437, y + .071, z], [-1.437, y + .164, z]], .048, 14)
      g.tube(mat, [[-1.437, y + .213, z], [-1.437, y + .291, z]], .021, 14)
      g.tube(brass, [[-1.437, y + .286, z], [-1.437, y + .305, z]], .023, 14)
    }
  }
  coldDoor.box(steel, 0, 0, -.439, .073, 1.448, .912, .024)
  coldDoor.box(black, .045, .489, -.416, .018, .111, .269, .008)
  coldDoor.box(led, .056, .495, -.439, .005, .009, .081)
  for (const y of [-.688, .671]) coldDoor.box(chrome, .037, y, -.439, .007, .006, .797, .003)
  for (const y of [.286, -.315]) {
    coldDoor.tube(black, [[.031, y, -.786], [.046, y, -.786]], .029, 20)
    coldDoor.tube(chrome, [[.042, y, -.786], [.069, y, -.786]], .026, 20)
  }
  coldDoor.tube(chrome, [[.053, -.315, -.786], [.077, -.315, -.786], [.091, -.311, -.786],
    [.098, -.302, -.786], [.1, -.291, -.786], [.1, .262, -.786], [.098, .273, -.786],
    [.091, .282, -.786], [.077, .286, -.786], [.053, .286, -.786]], .016, 20)
  for (let i = 0; i < 13; i++) g.box(black, -1.454, 1.656, 1.992 + i * .04, .016, .127, .012, .005)
  coldDoor.box(white, -.042, 0, -.427, .025, 1.35, .807, .01)
  // Starboard dinette. The near edge is left clear to set down the plate.
  for (const sign of [-1, 1]) {
    const z = -.35 + sign * 1.043
    g.box(wood, 1.798, 1.621, z, .845, .332, .596, .031)
    g.box(hide, 1.795, 1.863, z, .864, .179, .63, .08)
    g.welt(white, 1.795, 1.902, z, .854, .618, .078)
    g.box(hide, 1.801, 2.111, z + sign * .239, .842, .66, .187, .085, sign * .153)
  }
  g.tube(steel, [[1.79, 1.45, -.35], [1.79, 1.482, -.35]], .221, 28)
  g.tube(chrome, [[1.79, 1.481, -.35], [1.79, 2.147, -.35]], .071, 24)
  g.box(wood, 1.786, 2.172, -.35, .821, .076, 1.38, .033)
  g.welt(brass, 1.786, 2.209, -.35, .757, 1.312, .047, .0024)
  // Turned mills with a retaining tray and separate metal grind adjusters.
  g.box(wood, 2.056, 2.217, -.35, .134, .014, .247, .006)
  g.welt(brass, 2.056, 2.225, -.35, .131, .244, .025, .0021)
  for (const z of [-.406, -.294]) {
    const finish = z < -.35 ? wood : pearl, x = 2.056, y = 2.224
    g.turn(finish, x, y, z, [[0, 0], [.033, 0], [.036, .003], [.036, .008], [.033, .012], [.033, .016],
      [.036, .019], [.035, .025], [.031, .035], [.026, .05], [.024, .066], [.025, .079],
      [.029, .087], [.034, .09], [.035, .096], [.034, .1], [.029, .103], [.026, .104], [0, .104]], 36)
    g.ring(brass, x, y + .013, z, .033, .0016)
    g.ring(brass, x, y + .096, z, .035, .0012)
    g.turn(finish, x, y, z, [[0, .105], [.023, .105], [.029, .108], [.034, .115], [.036, .124],
      [.035, .132], [.032, .139], [.027, .144], [.021, .147], [.013, .149], [0, .15]], 36)
    g.turn(brass, x, y, z, [[.006, .148], [.006, .153], [.01, .154], [.01, .16], [.009, .161], [0, .161]])
  }
  // A folded linen place setting beside the supper plate.
  for (let i = 0; i < 3; i++) {
    g.box(m.linen, 1.623 + i * .002, 2.213 + i * .004, -.655 + i * .0015, .301 - i * .004, .005, .137, .002, 0, -.053)
  }
  g.box(steel, 1.677, 2.228, -.645, .141, .005, .02, .002, 0, -.053)
  g.box(m.ink, 1.552, 2.232, -.654, .12, .015, .018, .007, 0, -.053)
  g.box(brass, 1.608, 2.232, -.651, .009, .016, .019, .004)
  for (let i = 0; i < 3; i++) {
    const x = 1.51 + .034 * i, z = -.656 + i * .0018
    g.tube(chrome, [[x, 2.239, z], [x, 2.240, z]], .002, 12)
  }
  g.box(lamps, -1.545, 1.556, -.192, .041, .014, 3.786, .006)
  // Keep the seaworthy spice rail behind the cutting area, and off it.
  g.box(wood, -2.104, 2.363, .23, .129, .024, .674, .009)
  g.tube(brass, [[-2.036, 2.37, -.083], [-2.036, 2.451, -.083], [-2.036, 2.451, .536], [-2.036, 2.37, .536]], .006)
  for (let i = 0; i < 6; i++) {
    const z = -.041 + .106 * i
    const y = 2.374, h = .137 + (i % 3) * .011
    const shade = [m.orange, m.ink, wood, m.textile, steel, m.ink][i]
    g.turn(shade, -2.105, y, z, [[.003, 0], [.032, 0], [.039, .006], [.04, .011], [.04, h - .022],
      [.039, h - .015], [.036, h - .011], [.03, h - .005], [.029, h + .005], [.001, h + .005]], 26)
    g.turn(white, -2.105, y, z, [[.0404, .027], [.0404, .082]], 26)
    g.turn(i % 2 ? brass : wood, -2.105, y + h, z, [[.029, 0], [.034, .002], [.034, .017], [.033, .02],
      [.031, .021], [.001, .021]], 26)
    g.ring(black, -2.105, y + h, z, .029, .001, 'y', 24)
    g.ring(brass, -2.105, y + .032, z, .0406, .0011, 'y', 26)
    g.ring(brass, -2.105, y + .077, z, .0406, .0011, 'y', 26)
    g.tube(shade, [[-2.066, y + .054, z], [-2.064, y + .054, z]], .013, 16)
  }
  // A folded cloth draped over the oven bar, with a scalloped free edge.
  for (const [top, bottom, mat] of [[2.017, 1.788, white], [1.788, 1.763, m.textile], [1.763, 1.749, white],
    [1.749, 1.739, m.textile], [1.739, 1.706, white]] as const) {
    const row = (y: number): Point[] => Array.from({ length: 33 }, (_, i) => [
      -1.416 + .009 * Math.sin(i * .72 + 3 * y), y + (2.017 - y) * .022 * Math.sin(i * .74),
      1.122 + i * .009
    ])
    g.strip(mat, row(top), row(bottom))
  }
}

function instruments(scene: Scene) {
  const screen = new PBRMaterial('Bridge instrumentation', scene)
  screen.unlit = true
  if (typeof document === 'undefined') return { screen, paint: (_: number, __: number, ___: number, ____: number) => {} }
  const texture = new DynamicTexture('Multifunction display', { width: 1024, height: 256 }, scene, true)
  screen.albedoTexture = texture
  const ctx = texture.getContext() as CanvasRenderingContext2D
  let last = ''
  const paint = (speed: number, heading: number, throttle: number, steer: number) => {
    const course = ((heading * 360 / tau) % 360 + 360) % 360
    const key = [speed.toFixed(1), course.toFixed(1), throttle.toFixed(2), steer.toFixed(2)].join()
    if (key === last) return
    last = key
    const ice = '#d0f3fa', cyan = '#59dce4', amber = '#fbbe71'
    ctx.fillStyle = '#091820'
    ctx.fillRect(0, 0, 1024, 256)
    ctx.textAlign = 'center'
    const arc = (x: number, y: number, r: number, a: number, b: number, width: number, tint: string) => {
      ctx.beginPath()
      ctx.arc(x, y, r, a, b)
      ctx.lineWidth = width
      ctx.strokeStyle = tint
      ctx.stroke()
    }
    const label = (x: number, y: number, text: string, size = 17, color = ice) => {
      ctx.fillStyle = color
      ctx.font = '500 ' + size + 'px Consolas, monospace'
      ctx.fillText(text, x, y)
    }
    for (const [x, name, scaled, value, units] of [
      [139, 'SPEED', Math.abs(speed) / 11, (Math.abs(speed) * 1.94384).toFixed(1), 'KT'],
      [880, 'THRUST', Math.abs(throttle), Math.round(throttle * 100).toString(), '%']
    ] as const) {
      for (let i = 0; i <= 40; i++) {
        const a = (.82 + 1.36 * i / 40) * Math.PI
        arc(x, 136, 105, a, a + .016, i % 5 === 0 ? 15 : 6, i < 35 ? '#8fabb2' : amber)
      }
      arc(x, 136, 89, .82 * Math.PI, 2.18 * Math.PI, 7, '#203b48')
      arc(x, 136, 89, .82 * Math.PI, (.82 + 1.36 * scaled) * Math.PI, 7, cyan)
      label(x, 96, name, 19, '#a5c2cb')
      label(x, 158, value, 54)
      label(x, 202, units, 20, cyan)
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(290, 0, 444, 256)
    ctx.clip()
    for (let i = -12; i <= 12; i++) {
      const x = 512 + (i - (course % 5) / 5) * 29
      ctx.fillStyle = i % 3 ? '#4f6c75' : '#9dd2e1'
      ctx.fillRect(x, 46, 2, ((Math.floor(course / 5) + i) % 3) ? 9 : 17)
      if ((Math.floor(course / 5) + i) % 3 === 0) label(x, 36, String((Math.floor(course / 5) * 5 + i * 5 + 360) % 360))
    }
    ctx.restore()
    label(512, 75, '▲', 20, amber)
    label(512, 139, String(Math.round(course) % 360).padStart(3, '0') + '°', 61)
    label(512, 175, 'TRUE HEADING', 18, cyan)
    ctx.fillStyle = '#396375'
    ctx.fillRect(342, 207, 340, 4)
    ctx.fillStyle = amber
    ctx.fillRect(509 + steer * 165, 199, 6, 20)
    label(512, 238, 'RUDDER  ' + Math.round(steer * 30) + '°', 16)
    texture.update()
  }
  paint(0, 0, 0, 0)
  return { screen, paint }
}

function bridge(g: Joinery, m: Finishes, wheel: Joinery, throttle: Joinery, screen: PBRMaterial) {
  const { black, chrome, steel, wood, gloss, white, brass, led, textile } = m
  g.box(wood, 1.083, 1.927, 4.868, 2.124, .938, .86, .069)
  g.box(black, 1.083, 2.425, 4.748, 2.106, .188, 1.072, .084)
  g.box(textile, 1.083, 2.603, 4.875, 2.054, .211, .789, .067)
  g.box(black, 1.033, 2.713, 4.44, 1.348, .367, .146, .052, .534)
  g.box(gloss, 1.033, 2.759, 4.36, 1.304, .347, .041, .016, .534)
  g.display(screen, 1.033, 2.773, 4.337, 1.197, .299, .534)
  g.box(black, 1.033, 2.895, 4.455, 1.356, .035, .179, .017)
  // Separate pivot for the three-spoke leather wheel and inlaid hub.
  g.tube(steel, [[1.02, 2.52, 4.144], [1.02, 2.407, 4.423]], .069, 24)
  wheel.ring(textile, 0, 0, 0, .205, .022, 'z', 72)
  wheel.ring(chrome, 0, 0, -.016, .209, .003, 'z', 72)
  for (let i = 0; i < 3; i++) {
    const angle = (i - 1) * tau / 3, c = Math.cos(angle), s = Math.sin(angle)
    wheel.box(chrome, .113 * s, -.113 * c, .001, .054, .166, .02, .009, 0, 0, angle)
    wheel.box(black, .123 * s, -.123 * c, -.011, .021, .089, .008, .003, 0, 0, angle)
  }
  wheel.tube(chrome, [[0, 0, -.035], [0, 0, .031]], .065, 32)
  wheel.tube(wood, [[0, 0, -.042], [0, 0, -.033]], .048, 32)
  wheel.ring(brass, 0, 0, -.043, .037, .002, 'z', 28)
  for (let i = 0; i < 6; i++) {
    const x = .056 * Math.cos(tau * i / 6), y = .056 * Math.sin(tau * i / 6)
    wheel.tube(black, [[x, y, -.037], [x, y, -.034]], .003, 6)
  }
  for (const x of [.278, 1.814]) {
    g.tube(steel, [[x, 2.657, 4.423], [x, 2.616, 4.526]], .088, 30)
    g.tube(black, [[x, 2.662, 4.416], [x, 2.657, 4.423]], .078, 30)
    for (let i = 0; i < 14; i++) {
      const a = tau * i / 14
      g.box(white, x + .063 * Math.cos(a), 2.662 + .058 * Math.sin(a), 4.412 + .023 * Math.sin(a), .005, .007, .011)
    }
    g.tube(m.orange, [[x, 2.662, 4.409], [x - .034, 2.709, 4.424]], .004, 6)
  }
  for (let i = 0; i < 7; i++) {
    const x = .189 + i * .074
    g.box(steel, x, 2.529, 4.338, .058, .025, .11, .008)
    g.box(black, x, 2.548, 4.338, .049, .024, .098, .009, i % 3 ? .132 : -.172)
    g.box(i % 3 ? led : brass, x, 2.566, 4.315, .027, .005, .009)
  }
  g.box(wood, 1.846, 1.883, 3.941, .425, .866, .732, .037)
  g.box(black, 1.846, 2.314, 3.941, .438, .086, .759, .039)
  g.box(chrome, 1.812, 2.367, 3.893, .245, .084, .36, .04)
  for (const s of [-1, 1]) {
    const x = s * .052
    g.box(black, 1.812 + x, 2.412, 3.893, .027, .011, .25, .004)
    throttle.tube(chrome, [[x, 0, 0], [x, .219, 0]], .013)
    throttle.box(textile, x, .211, 0, .089, .049, .147, .024)
    throttle.box(steel, x, .23, 0, .035, .015, .086, .006)
  }
}

function lowerCabin(g: Joinery, m: Finishes, hatch: Joinery) {
  const { wood, teak, chrome, white, hide, pearl, steel, gloss, black, brass, textile, lamps } = m
  // Companionway and two handrails. The forward landing crosses under
  // the windshield, leaving a continuous passage aft on the right.
  const run = (stairs.z1 - stairs.z0) / stairs.count
  const rise = (mainDeck - lowerDeck) / stairs.count
  for (let i = 0; i < stairs.count; i++) {
    const z = stairs.z0 + run * (i + .5), y = mainDeck - rise * (i + .5)
    g.box(wood, -.8, y - .105, z, 1.14, .184, run, .005)
    g.box(teak, -.8, y - .019, z, 1.14, .038, run + .022, .009)
    g.box(brass, -.8, y, z + run * .433, 1.108, .004, .014)
    for (const dist of [.045, .067, .089]) g.box(black, -.8, y + .001, z + run / 2 - dist, .991, .002, .005)
    if (i % 2 === 0) g.box(lamps, -.8, y - .069, z + run * .505, .323, .018, .01)
  }
  for (const x of [stairs.x0, stairs.x1]) {
    g.box(wood, x, .39, 4.261, .086, 2.148, 2.749, .016)
    g.box(wood, x, 1.468, 4.165, .118, .082, 2.63, .015)
    for (const z of [2.954, 3.998, 5.242]) g.tube(chrome, [[x, 1.501, z], [x, 2.331, z]], .021)
    g.tube(chrome, [[x, 2.331, 2.951], [x, 2.331, 5.236]], .029)
    const dx = x < -.8 ? .077 : -.077
    g.tube(chrome, [[x + dx, 2.331, 2.984], [x + dx, .167, 5.568]], .021)
    for (const z of [2.954, 3.998, 5.242]) {
      g.tube(steel, [[x, 1.503, z], [x, 1.532, z]], .051, 20)
      g.tube(brass, [[x, 2.264, z], [x, 2.312, z]], .028, 20)
    }
  }
  g.box(wood, -.8, .292, 2.886, 1.143, 2.154, .088, .017)
  g.box(teak, 0, lowerDeck - .064, .148, 4.445, .128, 12.624, .009)
  for (const z of [-6.113, 6.442]) g.box(wood, 0, .219, z, 4.51, 2.085, .092)
  for (const side of [-1, 1]) {
    const x = side * 2.212
    g.box(white, x, .222, .15, .112, 2.089, 12.593)
    g.box(wood, x - side * .067, -.437, .15, .052, .766, 12.572, .016)
    g.box(wood, x - side * .069, 1.177, .15, .073, .179, 12.572, .019)
    for (const z of [-4.75, -3.66, -2.57, -.06, 1.03, 3.42, 4.51]) {
      g.box(steel, x - side * .067, .597, z, .072, .429, 1.03, .032)
      g.box(gloss, x - side * .104, .597, z, .035, .361, .954, .017)
      for (const k of [-1, 1]) g.tube(chrome, [[x - side * .131, .417, z + k * .32], [x - side * .131, .501, z + k * .32]], .015)
    }
    for (let i = 0; i < 6; i++) {
      const z = -5.151 + 2.096 * i
      if (side < 0 && z > 2.8 && z < 5.6) continue
      g.tube(brass, [[side * 1.286, 1.216, z], [side * 1.286, 1.26, z]], .077, 18)
      g.tube(lamps, [[side * 1.286, 1.213, z], [side * 1.286, 1.217, z]], .059, 18)
    }
  }
  // Linen cupboards across the corridor from the bathroom.
  for (let i = 0; i < 10; i++) {
    const z = -1.042 + i * .741
    g.box(wood, 1.948, .219, z, .394, 2.041, .736, .022)
    g.box(wood, 1.739, .231, z, .046, 1.866, .678, .012)
    g.tube(brass, [[1.714, .063, z - .247], [1.674, .063, z - .247], [1.674, .346, z - .247], [1.714, .346, z - .247]], .012)
    g.box(lamps, 1.748, -.714, z, .03, .011, .688)
  }
  // A compact head with a washstand, ceramic basin and hand shower.
  for (const [z0, z1] of [[-1.42, -.397], [.853, 2.868]]) g.box(wood, -.704, .217, (z0 + z1) / 2, .091, 2.082, z1 - z0, .019)
  g.box(wood, -1.434, .216, 2.827, 1.481, 2.081, .089)
  g.box(wood, -1.45, -.422, -1.083, 1.265, .775, .548, .019)
  g.box(m.stone, -1.45, -.012, -1.083, 1.312, .064, .561, .019)
  g.tube(pearl, [[-1.479, .011, -1.051], [-1.479, .103, -1.051]], .228, 32)
  g.ring(pearl, -1.479, .101, -1.051, .208, .021)
  g.tube(steel, [[-1.479, .103, -1.051], [-1.479, .106, -1.051]], .032)
  g.tube(chrome, [[-1.479, .013, -1.309], [-1.479, .246, -1.309], [-1.479, .279, -1.285], [-1.479, .279, -1.119]], .017)
  g.box(steel, -1.462, .688, -1.362, .801, .751, .047, .021)
  g.box(gloss, -1.462, .688, -1.335, .752, .706, .018, .008)
  g.tube(chrome, [[-1.447, -.337, 2.723], [-1.447, 1.041, 2.723], [-1.447, 1.094, 2.678], [-1.447, 1.094, 2.331]], .019)
  g.tube(steel, [[-1.447, 1.036, 2.331], [-1.447, 1.094, 2.331]], .118, 22)
  g.box(pearl, -1.449, -.772, 2.233, 1.305, .091, 1.082, .038)
  g.tube(steel, [[-1.45, -.733, 2.226], [-1.45, -.719, 2.226]], .061, 18)
  g.strip(m.glass, [[-2.115, -.754, 1.777], [-1.407, -.754, 1.777]], [[-2.115, 1.144, 1.777], [-1.407, 1.144, 1.777]])
  g.tube(chrome, [[-1.407, -.757, 1.777], [-1.407, 1.148, 1.777]], .016)

  // Sliding stateroom door and a full-width upholstered headboard.
  g.box(wood, -1.324, .224, -1.423, 1.968, 2.088, .092)
  g.box(wood, 1.568, .224, -1.423, 1.31, 2.088, .092)
  g.box(wood, .286, 1.208, -1.423, 1.327, .107, .112)
  hatch.box(wood, .286, .167, -1.489, 1.292, 1.976, .061, .016)
  hatch.box(hide, .286, .232, -1.455, .876, 1.554, .019, .009)
  for (const side of [-1, 1]) {
    const z = -1.49 + side * .074
    hatch.tube(brass, [[-.194, .063, -1.49], [-.194, .063, z], [-.194, .395, z], [-.194, .395, -1.49]], .013)
    const x = side * 1.998
    g.box(wood, x, .215, -2.261, .501, 2.056, 1.445, .033)
    for (let i = 0; i < 2; i++) {
      const z = -2.623 + i * .712
      g.box(wood, x - side * .264, .204, z, .041, 1.884, .696, .019)
      g.tube(brass, [[x - side * .294, .081, z], [x - side * .294, .353, z]], .019)
    }
    g.box(wood, side * 1.474, -.566, -5.641, .911, .489, .768, .021)
    g.box(m.stone, side * 1.474, -.316, -5.641, .91, .047, .763, .018)
    g.tube(brass, [[side * 1.474, -.291, -5.641], [side * 1.474, .148, -5.641]], .024)
    g.tube(lamps, [[side * 1.474, .073, -5.641], [side * 1.474, .344, -5.641]], .162, 28)
    g.box(white, side * .454, -.079, -5.354, .81, .227, .522, .112, -.156, side * .063)
    g.box(textile, side * .454, -.027, -5.099, .656, .27, .357, .127, -.31, -side * .116)
  }
  for (let i = -5; i <= 5; i++) g.box(hide, i * .366, .076, -5.954, .357, 1.197, .19, .079)
  g.box(wood, 0, -.637, -4.711, 1.887, .372, 2.354, .093)
  g.box(white, 0, -.326, -4.711, 1.867, .291, 2.313, .121)
  g.box(hide, 0, -.213, -4.282, 1.966, .189, 1.618, .093)
  g.box(textile, 0, -.106, -3.961, 1.978, .073, .522, .033)
  g.welt(white, 0, -.094, -3.961, 1.966, .516, .042)
}

function exterior(g: Joinery, m: Finishes) {
  const { chrome, steel, brass, black, white, wood, hide, textile, pearl, teak, lamps } = m
  // Aft cockpit settee with a throwing buoy and recessed rod holders.
  g.box(pearl, -2.409, 1.631, -8.32, .869, .36, 2.364, .073)
  for (let i = 0; i < 3; i++) {
    const z = -9.095 + .785 * i
    g.box(hide, -2.397, 1.895, z, .861, .197, .777, .087)
    g.welt(white, -2.397, 1.944, z, .838, .746, .087)
    g.box(hide, -2.735, 2.127, z, .213, .513, .774, .096, 0, 0, .132)
  }
  const bx = -1.587, by = 2.384, bz = -6.573
  for (let i = 0; i < 4; i++) {
    const a = (i + .5) * tau / 4
    g.buoy(white, bx, by, bz, a - .188, a + .188, .296, .079)
    g.buoy(m.orange, bx, by, bz, a + .188, a + Math.PI / 2 - .188, .296, .079)
    const rope: Point[] = []
    for (let j = 0; j <= 38; j++) {
      const angle = a + j * Math.PI / 76, r = .371 + .048 * Math.sin(j * Math.PI / 38)
      rope.push([bx + Math.cos(angle) * r, by + Math.sin(angle) * r - .025 * Math.sin(j * Math.PI / 38), bz - .016])
    }
    g.tube(white, rope, .009, 9)
    g.tube(m.orange, [[bx + .364 * Math.cos(a), by + .364 * Math.sin(a), bz + .013],
      [bx + .39 * Math.cos(a), by + .39 * Math.sin(a), bz - .007],
      [bx + .351 * Math.cos(a), by + .351 * Math.sin(a), bz - .048]], .014, 12)
  }
  for (const d of [-1, 1]) {
    const x = bx + d * .231
    g.tube(steel, [[x, by + .238, -6.392], [x, by + .238, -6.549]], .014)
    g.tube(chrome, [[x, by - .329, -6.392], [x, by - .329, -6.632], [x, by - .266, -6.657]], .012)
  }
  for (const x of [-2.078, -.336]) {
    g.tube(chrome, [[x, 1.652, -10.732], [x, 1.686, -10.732]], .061, 18)
    g.tube(black, [[x, 1.686, -10.732], [x, 1.687, -10.732]], .04, 18)
  }
  // Open teak treads ascending to the observation deck.
  const run = (flybridge.z1 - flybridge.z0) / flybridge.count
  const rise = (flybridge.y - mainDeck) / flybridge.count
  for (let i = 0; i < flybridge.count; i++) {
    const y = mainDeck + (i + .5) * rise, z = flybridge.z0 + (i + .5) * run
    g.box(teak, 1.86, y - .024, z, .931, .048, run + .043, .012)
    g.box(steel, 1.86, y - .024, z - run * .56, .928, .025, .018, .007)
    for (const dist of [.023, .046, .069]) g.box(black, 1.86, y, z - run / 2 + dist, .809, .002, .007)
    for (const x of [1.449, 2.274]) {
      g.tube(steel, [[x, y - .068, z], [x, y - .041, z]], .039, 16)
      g.tube(brass, [[x, y - .004, z], [x, y + .001, z]], .012, 10)
      g.box(black, x, y + .001, z, .015, .002, .002)
    }
    g.box(lamps, 1.86, y - .05, z - .069, .494, .012, .018, .005)
  }
  for (const x of [flybridge.x0, flybridge.x1]) {
    g.box(pearl, x, 2.636, -7.662, .126, .205, 3.99, .037, -.686)
    g.box(wood, x, 2.731, -7.718, .142, .058, 3.99, .021, -.686)
    g.tube(steel, [[x, 1.473, -9.142], [x, 3.88, -6.098]], .048)
    g.tube(chrome, [[x, 1.45, -9.21], [x, 2.303, -9.21], [x, 2.365, -9.194], [x, 4.825, -6.137], [x, 4.85, -5.978]], .026)
    for (const f of [.297, .573, .843]) {
      const z = -9.21 + f * 3.074, y = 1.45 + f * 2.52
      g.tube(chrome, [[x, y - .085, z], [x, y + .856, z]], .016)
      g.tube(steel, [[x, y - .058, z], [x, y + .073, z]], .033, 18)
      g.tube(steel, [[x, y + .795, z], [x, y + .857, z]], .027, 18)
    }
  }
  // Deck inlay and low curved windscreen.
  g.box(black, 0, 3.97, -.573, 4.632, .014, 10.904, .006)
  for (let i = 0; i < 40; i++) g.box(teak, (i - 19.5) * .115, 3.975, -.573, .111, .015, 10.88)
  g.box(pearl, -.531, 4.092, -6.027, 3.833, .324, .18, .063)
  g.tube(chrome, [[-2.337, 4.849, -6.023], [1.384, 4.849, -6.023]], .022)
  for (const x of [-2.336, -.994, .318, 1.384]) g.tube(chrome, [[x, 4.231, -6.023], [x, 4.847, -6.023]], .019)
  for (const side of [-1, 1]) {
    const x = side * 2.337
    g.box(pearl, x, 4.111, -.574, .202, .348, 10.953, .084)
    g.tube(chrome, [[x, 4.845, -6.026], [x, 4.845, 4.74]], .021)
    for (let i = 0; i < 9; i++) {
      const z = -6.021 + i * 1.345
      g.tube(chrome, [[x, 4.265, z], [x, 4.846, z]], .017)
    }
    g.strip(m.glass, [[x, 4.256, -5.99], [x, 4.256, 4.745]], [[x, 4.844, -5.99], [x, 4.844, 4.745]])
    g.box(white, side * 1.919, 4.25, -1.794, .626, .548, 3.176, .041)
    for (let i = 0; i < 4; i++) {
      const z = -2.923 + i * .774
      g.box(hide, side * 1.848, 4.536, z, .739, .174, .765, .077)
      g.box(hide, side * 2.128, 4.779, z, .203, .463, .761, .087, 0, 0, -side * .134)
      g.welt(white, side * 1.848, 4.56, z, .728, .754, .088)
    }
    g.tube(chrome, [[side * 1.648, 4.048, -4.412], [side * 1.648, 5.101, -4.58], [side * 1.583, 5.788, -4.846], [side * 1.206, 6.213, -4.968]], .058)
  }
  g.box(pearl, 0, 4.111, 4.765, 4.754, .348, .195, .077)
  g.strip(m.glass, [[-2.334, 4.263, 4.766], [2.334, 4.263, 4.766]], [[-2.334, 4.835, 4.617], [2.334, 4.835, 4.617]])
  g.tube(chrome, [[-2.334, 4.835, 4.617], [2.334, 4.835, 4.617]], .023)
  // Antenna arch, navigation lights and radar radome.
  g.box(pearl, 0, 6.289, -4.978, 2.97, .187, .548, .089)
  g.tube(steel, [[0, 6.358, -4.978], [0, 6.625, -4.978]], .176, 28)
  g.box(pearl, 0, 6.654, -4.978, 1.248, .166, .38, .075)
  for (const side of [-1, 1]) {
    const x = side * 1.31
    g.tube(steel, [[x, 6.326, -4.978], [x, 6.667, -4.978]], .033)
    g.tube(chrome, [[x, 6.663, -4.978], [x, 7.718, -5.176]], .008)
    g.tube(side < 0 ? m.orange : m.led, [[x, 6.482, -4.978], [x, 6.574, -4.978]], .076, 18)
  }
  g.box(pearl, -.593, 4.371, -4.149, 2.821, .784, .936, .084)
  g.box(wood, -.593, 4.771, -4.149, 2.883, .065, .958, .028)
  for (const z of [-2.417, -.867]) g.tube(chrome, [[-.526, 3.975, z], [-.526, 4.667, z]], .059)
  g.box(wood, -.526, 4.689, -1.641, .767, .074, 2.224, .036)
  g.welt(white, -.526, 4.727, -1.641, .673, 2.133, .055, .004)
  g.box(pearl, 0, 4.243, 2.664, 2.388, .52, 1.929, .137)
  for (const x of [-.778, 0, .778]) {
    g.box(hide, x, 4.566, 2.664, .768, .209, 1.884, .093)
    g.welt(white, x, 4.597, 2.664, .752, 1.863, .093)
    g.box(textile, x, 4.744, 1.963, .681, .196, .403, .097, .166)
  }
}

export function buildYacht(scene: Scene, root: TransformNode) {
  const m = finishes(scene)
  const g = new Joinery(), slider = new Joinery(), hatch = new Joinery(), coldDoor = new Joinery()
  const wheel = new Joinery(), throttle = new Joinery()
  const display = instruments(scene)
  drawHull(g, m)
  const drives = runningGear(g, m, root)
  cabinShell(g, m, slider)
  galley(g, m, coldDoor)
  bridge(g, m, wheel, throttle, display.screen)
  lowerCabin(g, m, hatch)
  exterior(g, m)
  const pools = practicals(scene, g, m)
  g.finish(root, 'Motor yacht')
  const mounted = (group: Joinery, name: string, x = 0, y = 0, z = 0) => {
    const node = new TransformNode(name, scene)
    node.position.set(x, y, z)
    node.parent = root
    group.finish(node, name)
    return node
  }
  const salon = mounted(slider, 'Sliding glass')
  const master = mounted(hatch, 'Stateroom')
  const fridge = mounted(coldDoor, 'Chiller', -1.337, 2.656, 2.668)
  const steering = mounted(wheel, 'Steering wheel', 1.02, 2.52, 4.14)
  steering.rotation.x = .378
  const lever = mounted(throttle, 'Throttle', 1.812, 2.404, 3.893)
  const wipers = [-1.839, .568].map((x, i) => {
    const arm = new Joinery()
    arm.tube(m.black, [[0, 0, 0], [.295, .078, 0], [.622, .028, 0]], .014)
    arm.box(m.black, .647, .042, -.009, .733, .034, .021, .008)
    arm.tube(m.black, [[0, 0, -.055], [0, 0, .012]], .039, 18)
    const node = mounted(arm, 'Screen wiper ' + i, x, 2.397, 5.394)
    node.rotation.x = -.359
    return node
  })
  const makePractical = (name: string) => {
    const light = new SpotLight(name, Vector3.Zero(), Vector3.Down(), 2.902, .66, scene)
    light.parent = root
    light.diffuse = new Color3(1, .594, .298)
    light.specular = new Color3(.21, .111, .043)
    light.range = 6.8
    light.radius = .248
    light.intensity = 0
    return light
  }
  const galleyLight = makePractical('Galley downlights'), salonLight = makePractical('Saloon downlights')
  const state = { door: 1, cabin: 0, fridge: 0 }
  const targets = { ...state }
  const keys = Object.keys(state) as (keyof typeof state)[]
  let instrumentTimer = 0, sweep = 0, glow = 0
  function update(dt: number, steer: number, thrust: number, lights: boolean, rain: number, speed = thrust * 10.3, heading = 0) {
    const smooth = 1 - Math.exp(-dt * 6.2)
    for (const key of keys) state[key] += (targets[key] - state[key]) * smooth
    salon.position.x = state.door * 1.41
    master.position.x = state.cabin * 1.26
    fridge.rotation.y = -state.fridge * 1.78
    steering.rotation.z = -steer * 1.43
    lever.rotation.x = thrust * .73
    for (const drive of drives) {
      drive.prop.rotation.z = (drive.prop.rotation.z + drive.side * thrust * 28 * dt) % tau
      drive.rudder.rotation.y = -.51 * steer
    }
    glow += ((lights ? 1 : 0) - glow) * smooth
    const level = .018 + glow * 2.582
    m.lamps.emissiveColor.set(level, level * .534, level * .183)
    pools.alpha = .0001 + glow * .216
    // Reuse the same two local lights below decks, leaving the other
    // lighting slots for sun and sky. Fade between rooms at the landing.
    const eye = scene.activeCamera?.globalPosition
    const local = eye ? Vector3.TransformCoordinates(eye, root.getWorldMatrix().clone().invert()) : Vector3.Zero()
    const below = local.y < 1.94 && Math.abs(local.x) < 2.44 && Math.abs(local.z) < 6.7
    const bedroom = below && local.z < -1.301
    const fade = clamp(Math.abs(local.y - 1.94) * 1.75)
    if (bedroom) {
      galleyLight.position.set(-1.47, .201, -5.641)
      salonLight.position.set(1.47, .201, -5.641)
      galleyLight.direction.set(.113, -.6, .79)
      salonLight.direction.set(-.113, -.6, .79)
    } else if (below) {
      galleyLight.position.set(.262, .911, .573)
      salonLight.position.set(.374, .975, 4.964)
      galleyLight.direction.set(0, -1, 0)
      salonLight.direction.set(0, -1, 0)
    } else {
      galleyLight.position.set(-.477, 3.515, 1.027)
      salonLight.position.set(.172, 3.515, -4.233)
      galleyLight.direction.set(-.23, -.949, .209)
      salonLight.direction.set(-.096, -.992, .078)
    }
    galleyLight.intensity = glow * fade * (bedroom ? 1.51 : below ? 4.171 : 10.31)
    salonLight.intensity = glow * fade * (bedroom ? 1.51 : below ? 4.391 : 9.16)
    m.teak.roughness = .827 - clamp(rain) * .344
    m.glass.alpha = .105 + clamp(rain) * .036
    if (m.glass.bumpTexture) {
      const beads = m.glass.bumpTexture as Texture
      beads.level = .001 + .72 * clamp(rain)
      beads.vOffset += dt * clamp(rain) * .071
    }
    if (rain > .12 || sweep > 0) {
      sweep += dt * (1.61 + 3.42 * rain)
      if (sweep > tau) sweep = 0
    }
    for (const wiper of wipers) wiper.rotation.z = .041 + .736 * (1 - Math.cos(sweep))
    instrumentTimer -= dt
    if (instrumentTimer <= 0) {
      display.paint(speed, heading, thrust, steer)
      instrumentTimer = .094
    }
  }
  update(0, 0, 0, false, 0)
  return {
    stations,
    walk: (x: number, z: number, previousY: number) => deckHeight(x, z, previousY, state.door, state.cabin),
    update,
    interact(key: string) {
      if (key === 'door' || key === 'fridge' || key === 'cabin') targets[key] = 1 - targets[key]
    }
  }
}
