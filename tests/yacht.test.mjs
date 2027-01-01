import test from 'node:test'
import assert from 'node:assert/strict'
import { deckHeight, mainDeck, lowerDeck, platform, flybridge, stations } from '../src/yachtWalk.ts'

// Follow the same axis-separated collision queries as the keyboard controller.
function route(from, points, door = 1, cabin = 1) {
  let { x, y, z } = from
  for (const [x1, z1, y1 = y] of points) {
    for (const axis of ['x', 'z']) {
      const length = axis === 'x' ? x1 - x : z1 - z
      const n = Math.ceil(Math.abs(length) / .037)
      for (let i = 0; i < n; i++) {
        if (axis === 'x') x += length / n
        else z += length / n
        const next = deckHeight(x, z, y, door, cabin)
        assert.ok(next !== null && Math.abs(next - y) < .27, 'Blocked at ' + JSON.stringify({ x, y, z, next }))
        y = next
      }
    }
    assert.ok(Math.abs(y1 - y) < .001)
  }
  return { x, y, z }
}

test('Every interaction starts on a walkable surface', () => {
  for (const [name, s] of Object.entries(stations)) {
    assert.equal(deckHeight(s.x, s.z, s.y, 1, 0), s.y, name)
  }
})

test('Walk to the fishing rail, through the saloon, cook and take the helm', () => {
  route(stations.start, [[-1.3, -10.2], [0, -1.45], [-1.05, -.18], [-1.05, 1.03], [-1.05, 2.22],
    [.98, -.35], [1.02, 3.58]])
  assert.equal(deckHeight(0, -6.45, mainDeck, 0, 0), null)
  assert.equal(deckHeight(.25, -1.46, lowerDeck, 1, 0), null)
  assert.equal(deckHeight(-1.7, -.18, mainDeck, 1, 1), null)
  assert.equal(deckHeight(0, -12, platform, 1, 1), null)
})

test('The swim platform, flybridge and bow are accessible in both directions', () => {
  route(stations.start, [[0, -9.38], [1.86, -11.54, platform], [.05, -11.54], [1.86, -5.62, flybridge.y],
    [1.86, -9.38, mainDeck], [2.68, 5.89], [1.62, 9.25], [0, 10.85], [0, 9.24], [1.62, 5.87],
    [2.68, -9.38], [.06, -8.75]])
})

test('The lower landing, shower and stateroom have a return route', () => {
  route(stations.start, [[0, 2.56], [-.8, 5.98, lowerDeck], [.27, .17], [-1.42, 1.45], [-1.42, .17],
    [.27, -2.94], [.27, 5.98], [-.8, 2.56, mainDeck], [0, -8.75]])
})
