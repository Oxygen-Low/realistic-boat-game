import test from 'node:test'
import assert from 'node:assert/strict'
import {bellLimit, breathe, createVoyage, docked, hoist, newBell, walkBell} from '../src/voyage.ts'
import {bellDock, deckHeight, platform, stations} from '../src/yachtWalk.ts'

function run(bell, seconds) {
  for (let i = 0; i < seconds * 60; i++) hoist(bell, 1/60)
}

test('The bell starts docked and the empty winch cannot lower it', () => {
  const {bell} = createVoyage(stations.start)
  assert.ok(docked(bell))
  assert.equal(bell.aboard, false)
  bell.direction = 1
  run(bell, 2)
  assert.equal(bell.depth, 0)
  assert.equal(bell.velocity, 0)
  assert.ok(!docked(bell), 'The hatch must stay closed once travel is requested')
  assert.ok(docked(createVoyage(stations.start).bell))
})

test('Survey and express speeds ramp up, brake to a stop and hold their depth', () => {
  for (const express of [false, true]) {
    const b = {...newBell(), aboard:true, direction:1, express}
    const speed = express ? 56 : 5
    run(b, 1)
    assert.ok(b.velocity > 0 && b.velocity < speed)
    run(b, 4)
    assert.equal(b.velocity, speed)
    const brakingDepth = b.depth
    b.direction = 0
    hoist(b, 1/60)
    assert.ok(b.velocity > 0 && b.velocity < speed)
    run(b, 5)
    assert.equal(b.velocity, 0)
    assert.ok(b.depth > brakingDepth && !docked(b))
    const heldDepth = b.depth
    run(b, 60)
    assert.equal(b.depth, heldDepth)
  }
})

test('Changing speed and reversing a moving winch preserve momentum', () => {
  const b = {...newBell(), aboard:true, direction:1, express:true}
  run(b, 8)
  b.express = false
  hoist(b, 1/60)
  assert.ok(b.velocity > 5 && b.velocity < 56)
  run(b, 4)
  assert.equal(b.velocity, 5)
  b.direction = -1
  const before = b.depth
  hoist(b, 1/60)
  assert.ok(b.depth > before)
  run(b, 4)
  assert.equal(b.velocity, -5)
  assert.ok(b.depth < before)
})

test('A saved descent reaches the seabed and returns, stopping once at each limit', () => {
  assert.equal(bellLimit, 6000)
  const s = createVoyage(stations.start)
  Object.assign(s.bell, {aboard:true, direction:1, express:true})
  run(s.bell, 25)
  const {bell} = structuredClone(s)
  assert.ok(bell.aboard && bell.depth > 0 && bell.velocity > 0 && bell.direction === 1)
  for (const [direction, stop, event] of [[1, bellLimit, 'bottom'], [-1, 0, 'dock']]) {
    if (direction < 0) bell.direction = direction
    let arrival
    for (let i = 0; i < 130 * 60 && !arrival; i++) {
      const previous = bell.depth
      arrival = hoist(bell, 1/60)
      assert.ok(bell.depth >= 0 && bell.depth <= bellLimit)
      assert.ok((bell.depth - previous) * direction >= 0)
      if (Math.abs(stop - bell.depth) < 1) assert.ok(Math.abs(bell.velocity) < 10)
    }
    assert.equal(arrival, event)
    assert.equal(bell.depth, stop)
    assert.equal(bell.velocity, 0)
    assert.equal(bell.direction, 0)
    assert.equal(docked(bell), event === 'dock')
    assert.equal(hoist(bell, 1/60), undefined)
  }
})

test('A sealed bell at full depth protects the occupant without scuba', () => {
  const s = createVoyage(stations.start)
  Object.assign(s.bell, {aboard:true, depth:bellLimit})
  s.air = 10
  s.health = 70
  for (let i = 0; i < 120 * 60; i++) breathe(s, 1/60, 1)
  assert.equal(s.air, 60)
  assert.equal(s.health, 100)
  assert.equal(s.tank, 1200)
})

test('Cabin movement is free inside the wall and bounded in every direction', () => {
  assert.deepEqual(walkBell(0, 0), {x:0, z:0})
  assert.deepEqual(walkBell(.4, -.5), {x:.4, z:-.5})
  for (let i = 0; i < 32; i++) {
    const angle = i * Math.PI / 16
    const {x, z} = walkBell(3*Math.cos(angle), 3*Math.sin(angle))
    assert.ok(Math.abs(Math.hypot(x, z) - .735) < 1e-9)
    assert.ok(x*Math.cos(angle) + z*Math.sin(angle) > .734)
  }
})

test('The stern stairs lead to the bell station and back without walking over open water', () => {
  const {start, bell} = stations
  const top = {x:1.86, z:-9.38}
  const path = [start, {x:start.x, z:top.z}, top, {x:top.x, z:bell.z}, bell]
  let y = start.y
  for (const route of [path, path.toReversed()]) {
    for (let j = 1; j < route.length; j++) {
      const a = route[j - 1], b = route[j]
      const n = Math.ceil(Math.hypot(b.x-a.x, b.z-a.z)/.037)
      for (let i = 1; i <= n; i++) {
        const x = a.x + (b.x-a.x)*i/n, z = a.z + (b.z-a.z)*i/n
        const next = deckHeight(x, z, y, 0, 0)
        assert.ok(next !== null && Math.abs(next - y) < .27, 'Blocked at ' + JSON.stringify({x,y,z}))
        y = next
      }
    }
    assert.equal(y, route.at(-1).y)
  }
  assert.equal(bell.y, platform)
  assert.equal(bell.z, bellDock.z)
  assert.equal(deckHeight(bellDock.x, bellDock.z, platform, 0, 0), null)
})
