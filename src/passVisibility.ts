import type { AbstractMesh, RenderTargetTexture, Scene } from '@babylonjs/core'
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js'

// Explicit render lists bypass Babylon's camera culling. At this callback the
// target has installed its own view (reflected eye, light or real eye). Some
// captures run before the main camera has evaluated this frame's meshes.
export function cullPass(scene: Scene, target: RenderTargetTexture, matchingDepth?: RenderTargetTexture) {
  const visible: AbstractMesh[] = []
  let frame = -1
  target.getCustomRenderList = (_, candidates, count) => {
    if (!candidates) return null
    visible.length = 0
    const planes = scene.frustumPlanes, clip = scene.clipPlane
    for (let i = 0; i < count; i++) {
      const mesh = candidates[i]
      if (!mesh.isEnabled() || !mesh.isVisible || mesh.isBlocked) continue
      // A deformed vertex or an instance can lie outside the source bounds.
      if (!mesh.alwaysSelectAsActiveMesh && !mesh.doNotSyncBoundingInfo &&
          !mesh.skeleton && !mesh.morphTargetManager && !mesh.hasInstances &&
          !mesh.hasThinInstances && !mesh.isAnInstance && !(mesh.material instanceof ShaderMaterial)) {
        mesh.computeWorldMatrix()
        const box = mesh.getBoundingInfo().boundingBox
        if (!box.isInFrustum(planes)) continue
        if (clip && !mesh.material?.clipPlane) {
          // Babylon discards positive clip distances. Keep anything touching
          // the plane, including a small margin for floating-point error.
          let outside = true
          for (const corner of box.vectorsWorld) {
            if (clip.dotCoordinate(corner) <= .002) { outside = false; break }
          }
          if (outside) continue
        }
      }
      visible.push(mesh)
    }
    frame = scene.getFrameId()
    return visible
  }
  // The underwater color and metric depth targets run consecutively with
  // identical candidates, projection and waterline. Never reuse a prior frame.
  if (matchingDepth) matchingDepth.getCustomRenderList = (face, meshes, count) =>
    frame === scene.getFrameId() ? visible : target.getCustomRenderList!(face, meshes, count)
}

// The main depth pass runs after active mesh selection. Reuse that result,
// keeping the original restrictions on opaque objects and camera layers.
export function cameraDepthList(depth: RenderTargetTexture, eligible: AbstractMesh[]) {
  const allowed = new Set(eligible)
  const visible: AbstractMesh[] = []
  depth.renderList = null
  depth.getCustomRenderList = (_, active, count) => {
    visible.length = 0
    if (active) for (let i = 0; i < count; i++) {
      const mesh = active[i]
      if (allowed.has(mesh)) visible.push(mesh)
    }
    return visible
  }
}
