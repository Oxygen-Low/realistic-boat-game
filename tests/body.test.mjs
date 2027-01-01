import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const data = readFileSync(new URL('../public/body/sailor.bin', import.meta.url))
const start = data.readUInt32LE() + 4
const { names, joints, meshes } = JSON.parse(data.toString('utf8', 4, start))

test('Body contains articulated fingers, matched wardrobes and valid skin weights', () => {
  assert.deepEqual(Object.keys(meshes).sort(), ['brows', 'deck', 'dive', 'eyes', 'hair', 'hands', 'head', 'shoes'])
  assert.equal(new Set(names).size, names.length)
  const weighted = new Set()
  const cranial = new Set()
  for (const [part, [offset, count, size]] of Object.entries(meshes)) {
    // position, normal, UV, four bone indices and four weight values per vertex
    const base = data.byteOffset + start + offset
    const values = new Float32Array(data.buffer, base, count * 16)
    const triangles = new Uint16Array(data.buffer, base + values.byteLength, size)
    assert.ok(values.every(Number.isFinite), part)
    assert.equal(size % 3, 0, part)
    assert.ok(triangles.every(i => i < count), part)
    for (let i = 0; i < count; i++) {
      let sum = 0
      for (let link = 0; link < 4; link++) {
        const bone = values[count * 8 + 4*i + link]
        const weight = values[count * 12 + 4*i + link]
        assert.ok(weight >= 0 && names[bone] !== undefined, part)
        if (weight > 0 && part === 'hands') weighted.add(names[bone])
        if (weight > 0 && names[bone] === 'head') cranial.add(part)
        sum += weight
      }
      assert.ok(Math.abs(sum - 1) < .00001, part)
    }
  }
  assert.deepEqual([...cranial].sort(), ['brows', 'eyes', 'hair', 'head'])
  for (const side of ['L', 'R']) {
    for (let finger = 1; finger <= 5; finger++) for (let link = 1; link <= 3; link++) {
      const id = 'finger' + finger + '-' + link + '.' + side
      assert.ok(weighted.has(id), id)
      assert.ok(joints[id].every(Number.isFinite), id)
    }
  }
})
