// Deck coordinates are in metres. The walk surface and the model share all
// openings, inclines and the hull profile so a moving boat needs no raycasts.
export const mainDeck = 1.45, platform = .55, lowerDeck = -.82
export const bellDock = {x:-4.62,y:platform,z:-11.47,yaw:-Math.PI/2}
export const stairs = { x0: -1.37, x1: -.23, z0: 2.89, z1: 5.61, count: 13 }
export const stern = { x0: 1.31, x1: 2.48, z0: -10.85, z1: -9.58, count: 5 }
export const flybridge = { x0: 1.39, x1: 2.33, z0: -9.22, z1: -6.15, count: 14, y: 3.97 }
export const halfBeam = (z: number) => {
  if (z < -7) return 3.14 - .022 * (z + 7) ** 2
  if (z <= 4) return 3.14
  const t = Math.min(1, (z - 4) / 8)
  return 3.14 - 3.085 * t ** 2.68
}
export const stations: Record<string, { x: number, y: number, z: number, yaw: number }> = {
  start: { x: .06, y: mainDeck, z: -8.75, yaw: 0 },
  fish: { x: -1.30, y: mainDeck, z: -10.2, yaw: Math.PI },
  dive: { x: .05, y: platform, z: -11.54, yaw: Math.PI },
  ladder: { x: 1.75, y: platform, z: -11.52, yaw: Math.PI },
  bell: {x:-1.85,y:platform,z:bellDock.z,yaw:bellDock.yaw},
  door: { x: -.29, y: mainDeck, z: -6.99, yaw: 0 },
  light: { x: .74, y: mainDeck, z: -5.90, yaw: Math.PI },
  sink: { x: -1.05, y: mainDeck, z: -1.45, yaw: -Math.PI / 2 },
  prep: { x: -1.05, y: mainDeck, z: -.18, yaw: -Math.PI / 2 },
  pan: { x: -1.05, y: mainDeck, z: 1.03, yaw: -Math.PI / 2 },
  fridge: { x: -1.05, y: mainDeck, z: 2.22, yaw: -Math.PI / 2 },
  eat: { x: .98, y: mainDeck, z: -.35, yaw: Math.PI / 2 },
  helm: { x: 1.02, y: mainDeck, z: 3.58, yaw: 0 },
  cabin: { x: .27, y: lowerDeck, z: -.78, yaw: Math.PI },
  bed: { x: 0, y: lowerDeck, z: -2.94, yaw: Math.PI },
}

export function deckHeight(x: number, z: number, y: number, door: number, cabin: number): number | null {
  const inside = (x0: number, x1: number, z0: number, z1: number) =>
    x > x0 && x < x1 && z > z0 && z < z1
  const a = Math.abs(x)
  if (z < -11.86 || z > 11.18 || a > halfBeam(z) - .32) return null

  if (inside(flybridge.x0 + .13, flybridge.x1 - .13, flybridge.z0 - .02, flybridge.z1 + .02)) {
    const h = mainDeck + (flybridge.y - mainDeck) * Math.min(1, Math.max(0, (z - flybridge.z0) / (flybridge.z1 - flybridge.z0)))
    return Math.abs(h - y) < .32 ? h : null
  }
  if (y > 3.70) {
    if (a > 2.12 || z < -5.94 || z > 4.50) {
      return z > flybridge.z1 - .02 && z <= -5.94 && x > flybridge.x0 + .13 && x < flybridge.x1 - .13 ? flybridge.y : null
    }
    if (inside(-2.4, 1.06, -4.88, -3.48) || inside(-2.4, -1.13, -3.51, .72)) return null
    if (inside(-1.13, .11, -3.05, -.21) || inside(1.27, 2.5, -3.48, -.11)) return null
    if (inside(-1.46, 1.46, 1.43, 3.9)) return null
    return flybridge.y
  }

  // Ramps let the camera pass smoothly over the physical stair treads.
  if (inside(stern.x0 + .16, stern.x1 - .16, stern.z0 - .02, stern.z1 + .02)) {
    return platform + (mainDeck - platform) * Math.min(1, Math.max(0, (z - stern.z0) / (stern.z1 - stern.z0)))
  }
  if (z < stern.z0 - .01) return (z < -11.05 || (x > stern.x0 + .16 && x < stern.x1 - .16)) && a < 2.47 ? platform : null
  if (inside(stern.x0 - .17, stern.x1 + .17, stern.z0 - .02, stern.z1 + .19)) {
    return z >= stern.z1 && inside(stern.x0 + .16, stern.x1 - .16, -10, -9.2) ? mainDeck : null
  }
  if (z < -10.56) return null
  if (inside(stairs.x0 + .19, stairs.x1 - .19, stairs.z0 - .02, stairs.z1 + .02)) {
    const h = mainDeck + (lowerDeck - mainDeck) * Math.min(1, Math.max(0, (z - stairs.z0) / (stairs.z1 - stairs.z0)))
    return Math.abs(h - y) < .32 ? h : null
  }

  if (y < .2) {
    if (z < -5.75 || z > 6.20 || a > 1.95) return null
    if (inside(-2.6, -.05, 2.65, 5.79) && !(z >= stairs.z1 && x > stairs.x0 + .19 && x < stairs.x1 - .19)) return null
    if (inside(1.48, 2.3, -1.55, 6.6)) return null
    if (inside(-.94, -.48, -1.55, 2.70) && (z < -.19 || z > .63)) return null
    if (inside(-2.5, -.48, 1.71, 2.70) || inside(-2.5, -.48, -1.55, -.54)) return null
    if (inside(-2.5, 2.5, -1.66, -1.18) && (x < -.13 || x > -.56 + cabin * 1.26)) return null
    if (inside(-1.05, 1.05, -6, -3.3) || inside(-2.4, 2.4, -6, -5.23)) return null
    if (inside(-2.5, -1.48, -3.2, -1.42) || inside(1.48, 2.5, -3.2, -1.42)) return null
    return lowerDeck
  }
  if (y < 1.25) return null

  // Exterior paths, the sun pad, and the two seating groups in the cockpit.
  if (Math.hypot(x + 2.44, z + 10.34) < .55) return null
  if (inside(-2.52, 2.52, 5.20, 5.74)) return null
  if (inside(-1.25, 1.25, 6.17, 9.08)) return null
  if (inside(-3.5, -1.71, -9.73, -6.86) || inside(1.19, 2.52, -9.21, -6.11)) return null
  if (z >= -6.6 && z <= 5.45 && a >= 2.08 && a < 2.52) return null
  if (z >= -6.62 && z <= -6.18 && a < 2.52) {
    if (x < -.48 || x > .48 || door < .5 || x > -.90 + door * 1.41) return null
  }
  if (z < -6.42 || z > 5.45 || a >= 2.52) return mainDeck
  if (inside(-2.4, -1.21, -5.88, -2.33) || inside(-1.12, -.12, -5.11, -3.07)) return null
  if (inside(1.54, 2.4, -5.84, -2.1)) return null
  if (inside(-2.5, -1.24, -2.38, 2.92) || inside(1.21, 2.5, -1.87, 1.58)) return null
  if (inside(stairs.x0 - .19, stairs.x1 + .19, stairs.z0 - .16, 6.6)) {
    if (z <= stairs.z0 && x > stairs.x0 + .19 && x < stairs.x1 - .19) return mainDeck
    return null
  }
  if (z > 3.91 || inside(1.54, 2.5, 3.31, 4.25)) return null
  return mainDeck
}
