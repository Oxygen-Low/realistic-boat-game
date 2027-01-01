// Two realisations of a directional, deep-water wave spectrum. An inverse
// FFT runs at fixed intervals. Linear interpolation of consecutive fields
// keeps motion smooth at high refresh rates and identical in boat physics.
const N = 128, COUNT = N * N, TAU = Math.PI * 2
export const oceanCellCount = N
const order = new Uint8Array(N), cr = new Float32Array(N), ci = new Float32Array(N)
for (let i = 0; i < N; i++) {
  order[i] = (order[i >> 1] >> 1) | ((i & 1) << 6)
  cr[i] = Math.cos(i * TAU / N)
  ci[i] = Math.sin(i * TAU / N)
}

function inverseFFT(re: Float32Array, im: Float32Array, start: number, stride: number) {
  for (let i = 0; i < N; i++) {
    if (order[i] <= i) continue
    const a = start + i * stride, b = start + order[i] * stride
    const r = re[a], s = im[a]
    re[a] = re[b]; im[a] = im[b]; re[b] = r; im[b] = s
  }
  for (let n = 2; n <= N; n *= 2) {
    const h = (n / 2) * stride
    const step = N / n
    for (let i = start; i < start + stride * N; i += 2 * h) {
      for (let a = i, w = 0; a < i + h; a += stride, w += step) {
        const b = a + h
        const u = re[b] * cr[w] - im[b] * ci[w]
        const v = re[b] * ci[w] + im[b] * cr[w]
        re[b] = re[a] - u; im[b] = im[a] - v
        re[a] += u; im[a] += v
      }
    }
  }
}

// A prediction is optional. The two live frames always stay on the main
// thread, where the buoyancy sampler and texture upload share their bytes.
export interface WavePrefetch {
  get(frame: number): Uint8Array | undefined
  request(frame: number): void
}

export function oceanBands() {
  return [new WaveBand(54,13,16,32713), new WaveBand(7,1.9,23,23211)] as const
}

export class WaveBand {
  readonly frames = [new Uint8Array(COUNT * 4), new Uint8Array(COUNT * 4)]
  private readonly initialRe = new Float64Array(COUNT)
  private readonly initialIm = new Float64Array(COUNT)
  private readonly frequency = new Uint16Array(COUNT)
  private readonly omega: number[] = []
  private readonly cosTime: Float64Array
  private readonly sinTime: Float64Array
  private readonly re = new Float32Array(COUNT)
  private readonly im = new Float32Array(COUNT)
  private readonly stamps = [-Infinity, -Infinity]
  mix = 0

  readonly length: number
  private readonly fps: number
  constructor(length: number, peak: number, fps: number, seed: number) {
    this.length = length
    this.fps = fps
    const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) + 1) / 4294967297
    // Deep-water dispersion depends only on wave number magnitude. All
    // directions with the same frequency share a single rotation per frame.
    const indices = new Map<number,number>()
    const amp = this.re, phase = this.im
    let power = 0
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const index = x + z * N
      const kx = TAU * (x < N / 2 ? x : x - N) / length
      const kz = TAU * (z < N / 2 ? z : z - N) / length
      const k = Math.hypot(kx, kz)
      if (k < .001) continue
      const alignment = (kx * .8 + kz * .6) / k
      const spread = .06 + Math.max(0, alignment) ** 4
      const damping = Math.exp(-1.25 * (TAU / (k * peak)) ** 2 - (k * length / N / 2.3) ** 2)
      amp[index] = Math.sqrt(-2 * Math.log(random()) * damping * spread) / (k * k)
      power += amp[index] ** 2 * .5
      phase[index] = TAU * random()
      const omega = Math.fround(Math.sqrt(9.81 * k))
      let slot = indices.get(omega)
      if (slot === undefined) {
        slot = this.omega.length
        indices.set(omega, slot)
        this.omega.push(omega)
      }
      this.frequency[index] = slot
    }
    const norm = 1 / Math.sqrt(power)
    this.cosTime = new Float64Array(this.omega.length)
    this.sinTime = new Float64Array(this.omega.length)
    for (let i = 0; i < COUNT; i++) {
      const magnitude = Math.fround(amp[i] * norm)
      this.initialRe[i] = Math.cos(phase[i]) * magnitude
      this.initialIm[i] = Math.sin(phase[i]) * magnitude
    }
  }

  update(time: number, upload: (i: number, pixels: Uint8Array) => void, ahead?: WavePrefetch) {
    const t = time * this.fps, frame = Math.floor(t)
    this.mix = (frame & 1) ? 1 - (t - frame) : t - frame
    for (let i = frame; i <= frame + 1; i++) {
      const slot = i & 1
      if (this.stamps[slot] !== i) {
        const ready = ahead?.get(i)
        if (ready) this.frames[slot].set(ready)
        else this.sampleFrame(i, this.frames[slot])
        this.stamps[slot] = i
        upload(slot, this.frames[slot])
      }
      ahead?.request(i + 2)
    }
  }

  sampleFrame(frame: number, pixels: Uint8Array) {
    const t = frame / this.fps
    const {re, im, initialRe, initialIm, frequency, omega, cosTime, sinTime} = this
    for (let i = 0; i < omega.length; i++) {
      cosTime[i] = Math.cos(t * omega[i])
      sinTime[i] = Math.sin(t * omega[i])
    }
    for (let i = 0; i < COUNT; i++) {
      const j = frequency[i]
      re[i] = initialRe[i] * cosTime[j] + initialIm[i] * sinTime[j]
      im[i] = initialIm[i] * cosTime[j] - initialRe[i] * sinTime[j]
    }
    for (let i = 0; i < N; i++) inverseFFT(re, im, i * N, 1)
    for (let i = 0; i < N; i++) inverseFFT(re, im, i, N)
    for (let i = 0; i < COUNT; i++) {
      const x = i & (N - 1)
      const l = re[x === 0 ? i + N - 1 : i - 1], r = re[x === N - 1 ? i - N + 1 : i + 1]
      const f = re[(i + N) & (COUNT - 1)], b = re[(i - N) & (COUNT - 1)]
      // 8 standard deviations of height, centered slope, crest curvature.
      pixels[4 * i] = Math.min(255, Math.max(0, 128 + 32 * re[i]))
      pixels[4 * i + 1] = Math.min(255, Math.max(0, 128 + 80 * (r - l)))
      pixels[4 * i + 2] = Math.min(255, Math.max(0, 128 + 80 * (f - b)))
      pixels[4 * i + 3] = Math.min(255, Math.max(0, 128 + 80 * (4 * re[i] - l - r - f - b)))
    }
  }

  height(x: number, z: number) {
    const u = x * N / this.length, v = z * N / this.length
    const i = Math.floor(u), j = Math.floor(v)
    const a = i & (N - 1), b = (i + 1) & (N - 1)
    const c = (j & (N - 1)) * N, d = ((j + 1) & (N - 1)) * N
    const lerp = (slot: number) => {
      const data = this.frames[slot]
      return ((data[4 * (a + c)] * (1 - u + i) + data[4 * (b + c)] * (u - i)) * (1 - v + j)
        + (data[4 * (a + d)] * (1 - u + i) + data[4 * (b + d)] * (u - i)) * (v - j))
    }
    return (lerp(0) * (1 - this.mix) + lerp(1) * this.mix) / 255 - .5
  }
}
