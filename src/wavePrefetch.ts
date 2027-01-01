import { oceanCellCount, type WavePrefetch } from './spectrum.ts'

export interface WaveJob {
  band: 0 | 1
  frame: number
  pixels: Uint8Array<ArrayBuffer>
}

export function prefetchWaves() {
  let worker: Worker
  try {
    worker = new Worker(new URL('./waveWorker.ts', import.meta.url), {type: 'module'})
  } catch {
    return
  }
  let active = true
  function dispose() {
    if (!active) return
    active = false
    worker.terminate()
  }
  worker.onerror = event => {
    event.preventDefault()
    dispose()
  }
  worker.onmessageerror = dispose

  // One transferable scratch buffer for each frame parity in each band.
  // A slot stays empty during computation, bounding the queue even on jumps.
  const slot = (): {frame: number, pixels?: Uint8Array<ArrayBuffer>} =>
    ({frame: -Infinity, pixels: new Uint8Array(oceanCellCount * oceanCellCount * 4)})
  const buffers = [[slot(), slot()], [slot(), slot()]]
  worker.onmessage = ({data}: MessageEvent<WaveJob>) => {
    const target = buffers[data.band][data.frame & 1]
    if (active && target.frame === data.frame) target.pixels = data.pixels
  }
  function forBand(band: 0 | 1): WavePrefetch {
    const pair = buffers[band]
    return {
      get(frame) {
        const target = pair[frame & 1]
        return active && target.frame === frame ? target.pixels : undefined
      },
      request(frame) {
        const target = pair[frame & 1], pixels = target.pixels
        if (!active || !pixels || target.frame === frame) return
        target.frame = frame
        target.pixels = undefined
        try {
          worker.postMessage({band, frame, pixels} satisfies WaveJob, [pixels.buffer])
        } catch {
          dispose()
        }
      },
    }
  }
  return {large: forBand(0), small: forBand(1), dispose}
}
