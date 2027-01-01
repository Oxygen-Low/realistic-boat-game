import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import type { Material } from '@babylonjs/core/Materials/material.js'
import { Vector3, Matrix } from '@babylonjs/core/Maths/math.vector.js'

export type Point = [number, number, number]
const V = Vector3.FromArray
export const tau = 2 * Math.PI

class Batch {
  positions: number[] = []
  normals: number[] = []
  uvs: number[] = []
  indices: number[] = []
  colors: number[] = []
  vertex(p: Vector3, n: Vector3, u: number, v: number, gain = 1) {
    this.positions.push(p.x, p.y, p.z)
    this.normals.push(n.x, n.y, n.z)
    this.uvs.push(u, v)
    this.colors.push(gain, gain, gain, 1)
  }
  grid(start: number, w: number, h: number, invert = false) {
    for (let row = 0; row < h - 1; row++) {
      for (let col = 0; col < w - 1; col++) {
        const i = start + row * w + col, j = i + w
        if (invert) this.indices.push(i, i + 1, j, i + 1, j + 1, j)
        else this.indices.push(i, j, i + 1, i + 1, j, j + 1)
      }
    }
  }
}

// Build directly into shared vertex streams. Fittings, rails, switchgear etc.
// use a single draw per material unless they move relative to the boat.
export class Joinery {
  private batches = new Map<Material, Batch>()
  private get(m: Material) {
    let group = this.batches.get(m)
    if (!group) this.batches.set(m, group = new Batch())
    return group
  }

  finish(parent: TransformNode, label: string) {
    for (const [mat, group] of this.batches) {
      const mesh = new Mesh(label + ' / ' + mat.name, parent.getScene())
      mesh.material = mat
      mesh.parent = parent
      mesh.isPickable = false
      mesh.receiveShadows = true
      const data = new VertexData()
      data.positions = group.positions
      data.indices = group.indices
      data.normals = group.normals
      data.uvs = group.uvs
      data.colors = group.colors
      data.applyToMesh(mesh)
    }
    this.batches.clear()
  }

  // Minkowski-style rounded corners, including the corners shared by three
  // faces. UV projection is in physical metres and follows each local axis.
  box(m: Material, x: number, y: number, z: number, width: number, height: number, depth: number,
    radius = 0, pitch = 0, yaw = 0, roll = 0, gain = 1) {
    const batch = this.get(m)
    const extent = [width / 2, height / 2, depth / 2]
    const r = Math.min(radius, ...extent) * .995
    const center = new Vector3(x, y, z)
    const rotation = yaw || pitch || roll ? Matrix.RotationYawPitchRoll(yaw, pitch, roll) : null
    const seed = Math.sin(x * 241 + z * 23 + y * 122) * 2
    const coords = extent.map(t => r === 0 ? [-t, t] :
      r < .018 ? [-t, r - t, t - r, t] : [-t, .5 * r - t, r - t, t - r, t - r * .5, t])
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3
      for (const sign of [-1, 1]) {
        const start = batch.positions.length / 3
        for (const b of coords[v]) for (const a of coords[u]) {
          const outer = [0, 0, 0]
          outer[axis] = extent[axis] * sign
          outer[u] = a
          outer[v] = b
          const p = V(outer)
          const inner = V(outer.map((value, i) => Math.max(r - extent[i], Math.min(extent[i] - r, value))))
          const normal = r > 0 ? p.subtract(inner).normalize() : V([0, 1, 2].map(i => i === axis ? sign : 0))
          const pos = inner.add(normal.scale(r))
          const world = center.add(rotation ? Vector3.TransformCoordinates(pos, rotation) : pos)
          let s = (axis === 0 ? b : a) + seed, t = (axis === 0 ? a : b) + seed * .65
          if (m.name === 'Oiled teak' && axis === 1) {
            // Vary the cut and grain direction per plank. A step tread's
            // grain runs across the boat, a deck plank's runs fore to aft.
            const u = width > depth ? b : a, v = width > depth ? a : b
            const tilt = .026 * Math.sin(seed * 51.629)
            s = (u - v * tilt) * (.91 + .16 * Math.sin(seed * 114)) * (seed < 0 ? -1 : 1) + seed
            t = (v + u * tilt) * (1.08 + .19 * Math.cos(seed * 89)) + seed * 4.109
          } else if (m.name === 'Honed stone') {
            // Shared coordinates across all four sides of the sink cutout.
            s = world.z + world.y * .271
            t = world.x + world.y * .733
          }
          batch.vertex(world, rotation ? Vector3.TransformNormal(normal, rotation) : normal, s, t, gain)
        }
        batch.grid(start, coords[u].length, coords[v].length, sign < 0)
      }
    }
  }

  // Surface of revolution from a cross section in radius / height order.
  // Profiles can curl around a rolled lip and continue down the inside.
  turn(m: Material, x: number, y: number, z: number, section: [number, number][], segments = 32) {
    const batch = this.get(m), start = batch.positions.length / 3
    for (let row = 0; row < section.length; row++) {
      const [r, h] = section[row], a = section[Math.max(row - 1, 0)], b = section[Math.min(row + 1, section.length - 1)]
      const dr = b[0] - a[0], dh = b[1] - a[1]
      for (let i = 0; i <= segments; i++) {
        const u = i / segments, c = Math.cos(tau * u), s = Math.sin(tau * u)
        batch.vertex(new Vector3(x + r * c, y + h, z + r * s), new Vector3(c * dh, -dr, s * dh).normalize(), u, h)
      }
    }
    batch.grid(start, segments + 1, section.length, true)
  }

  // Rounded buoy sections share exact boundaries where the retroreflective
  // bands meet the orange shell. Each section has a continuous radial UV.
  buoy(m: Material, x: number, y: number, z: number, a: number, b: number, radius: number, size: number) {
    const batch = this.get(m), start = batch.positions.length / 3
    const steps = Math.max(5, Math.ceil((b - a) * 25))
    for (let i = 0; i <= steps; i++) {
      const u = a + (b - a) * i / steps, c = Math.cos(u), s = Math.sin(u)
      for (let k = 0; k <= 24; k++) {
        const t = tau * k / 24, r = Math.cos(t), v = Math.sin(t)
        batch.vertex(new Vector3(x + (radius + size * r) * c, y + (radius + size * r) * s, z + size * v),
          new Vector3(c * r, s * r, v), size * t, radius * u)
      }
    }
    batch.grid(start, 25, steps + 1, true)
  }

  cushion(m: Material, x: number, y: number, z: number, width: number, height: number, depth: number,
    pitch = 0, yaw = 0, roll = 0, soft = false) {
    const batch = this.get(m), start = batch.positions.length / 3
    const rot = Matrix.RotationYawPitchRoll(yaw, pitch, roll), center = new Vector3(x, y, z)
    const power = (n: number, k: number) => Math.sign(n) * Math.pow(Math.abs(n), k)
    const sample = (a: number, b: number) => {
      const u = power(Math.cos(a), soft ? .485 : .278), v = power(Math.sin(a), soft ? .485 : .278)
      const t = power(Math.sin(b), soft ? .82 : .544)
      const edge = power(Math.cos(b), soft ? .45 : .227)
      const tension = Math.exp(-((1 - Math.abs(t)) ** 2) * 8)
      const creases = (.0036 * Math.sin(24 * u + 5 * v + t * 3 + z * 6) + .0021 * Math.sin(52 * v + 2 * t + x)) * tension
      const slump = .014 * (1 - Math.abs(u)) * Math.sin(3 * v + x * 2 + z)
      const h = t * height * .5 + (creases + slump * (soft ? 1.4 : .52)) * edge ** 3
      const tuck = soft ? .021 * Math.exp(-t * t * 20) : 0
      return Vector3.TransformCoordinates(new Vector3((width * .5 + tuck) * edge * u, h, (depth * .5 + tuck) * edge * v), rot)
    }
    const cols = soft ? 48 : 64, rows = 24
    for (let j = 0; j <= rows; j++) {
      const b = (j / rows - .5) * (Math.PI - .0000001)
      for (let i = 0; i <= cols; i++) {
        const a = tau * i / cols, p = sample(a, b)
        if (j === 0 || j === rows) p.copyFrom(Vector3.TransformNormal(new Vector3(0, (j === 0 ? -1 : 1) * height * .5, 0), rot))
        const tangent = sample(a + .003, b).subtract(sample(a - .003, b))
        const span = sample(a, b + .003).subtract(sample(a, b - .003))
        const n = j === 0 || j === rows ? Vector3.TransformNormal(new Vector3(0, j === 0 ? -1 : 1, 0), rot) :
          Vector3.Cross(span, tangent).normalize()
        batch.vertex(center.add(p), n, p.x + p.y * .722 + z, p.z + p.y * .613 + x, .93 + .06 * Math.sin(b))
      }
    }
    batch.grid(start, cols + 1, rows + 1, true)
    const seam: Point[] = []
    for (let i = 0; i < 128; i++) {
      const t = tau * i / 128
      const point = sample(t, soft ? 0 : .18).add(center)
      seam.push([point.x, point.y, point.z])
    }
    this.tube(m, seam, soft ? .004 : .0053, 6, true)
  }

  // Ruled surface along a pair of ordered curves. Reversing the two curves
  // flips the surface, and adjacent segments share normals along the hull.
  strip(m: Material, lower: Point[], upper: Point[], gain = 1) {
    const batch = this.get(m), start = batch.positions.length / 3
    for (const row of [lower, upper]) {
      let distance = 0
      for (let i = 0; i < row.length; i++) {
        const p = V(row[i])
        if (i) distance += p.subtract(V(row[i - 1])).length()
        const along = V(row[Math.min(i + 1, row.length - 1)]).subtract(V(row[Math.max(0, i - 1)]))
        const across = V(upper[i]).subtract(V(lower[i]))
        const normal = Vector3.Cross(along, across).normalize()
        batch.vertex(p, normal, distance, row === lower ? 0 : across.length(), gain)
      }
    }
    batch.grid(start, lower.length, 2)
  }

  display(m: Material, x: number, y: number, z: number, w: number, h: number, pitch: number) {
    const batch = this.get(m), start = batch.positions.length / 3
    const cos = Math.cos(pitch), sin = Math.sin(pitch)
    for (const v of [0, 1]) for (const u of [0, 1]) {
      const p = new Vector3(x + w * (u - .5), y + h * (v - .5) * cos, z + h * (v - .5) * sin)
      batch.vertex(p, new Vector3(0, sin, -cos), u, v)
    }
    batch.grid(start, 2, 2, true)
  }

  // A transported local frame also works around corners in bent stainless
  // tubing, leather welts and closed loops, without introducing twists.
  tube(m: Material, path: Point[], radius: number, sides = 10, closed = false) {
    const batch = this.get(m), start = batch.positions.length / 3
    const pts = path.map(p => V(p))
    const last = pts.length - 1
    let normal: Vector3 | undefined
    let distance = 0
    for (let i = 0; i <= last; i++) {
      if (i) distance += pts[i].subtract(pts[i - 1]).length()
      const tangent = (pts[i + 1] ?? pts[closed ? 0 : last]).subtract(pts[i - 1] ?? pts[closed ? last : 0]).normalize()
      const ref = normal ?? (Math.abs(tangent.y) < .93 ? Vector3.Up() : Vector3.Right())
      const across = Vector3.Cross(tangent, ref).normalize()
      normal = Vector3.Cross(across, tangent)
      for (let j = 0; j <= sides; j++) {
        const a = tau * j / sides
        const n = normal.scale(Math.cos(a)).add(across.scale(Math.sin(a)))
        batch.vertex(pts[i].add(n.scale(radius)), n, radius * a, distance)
      }
    }
    const count = sides + 1
    batch.grid(start, count, pts.length)
    if (closed) {
      for (let j = 0; j < sides; j++) {
        const a = start + j, b = a + count * last
        batch.indices.push(b, a, b + 1, b + 1, a, a + 1)
      }
      return
    }
    for (const i of [0, last]) {
      const n = pts[i].subtract(pts[i === 0 ? 1 : last - 1]).normalize()
      const center = batch.positions.length / 3
      batch.vertex(pts[i], n, .5, .5)
      for (let j = 0; j <= sides; j++) {
        const a = tau * j / sides
        const p = Vector3.FromArray(batch.positions, (start + i * count + j) * 3)
        batch.vertex(p, n, .5 + .5 * Math.cos(a), .5 + .5 * Math.sin(a))
        if (j) {
          if (i === 0) batch.indices.push(center, center + j, center + j + 1)
          else batch.indices.push(center, center + j + 1, center + j)
        }
      }
    }
  }

  ring(m: Material, x: number, y: number, z: number, r: number, thickness: number,
    axis: 'x' | 'y' | 'z' = 'y', count = 40) {
    const pts: Point[] = []
    for (let i = 0; i < count; i++) {
      const angle = tau * i / count
      const a = Math.cos(angle) * r, b = Math.sin(angle) * r
      pts.push(axis === 'x' ? [x, y + a, z + b] : axis === 'z' ? [x + a, y + b, z] : [x + a, y, z + b])
    }
    this.tube(m, pts, thickness, 8, true)
  }

  welt(m: Material, x: number, y: number, z: number, width: number, depth: number, radius: number, thickness = .004) {
    const pts: Point[] = []
    for (let i = 0; i < 4; i++) {
      const cx = x + (i === 0 || i === 3 ? 1 : -1) * (width / 2 - radius)
      const cz = z + (i < 2 ? 1 : -1) * (depth / 2 - radius)
      for (let k = 0; k < 6; k++) {
        const angle = tau / 4 * (i + k / 5)
        pts.push([cx + Math.cos(angle) * radius, y, cz + Math.sin(angle) * radius])
      }
    }
    this.tube(m, pts, thickness, 6, true)
  }
}
