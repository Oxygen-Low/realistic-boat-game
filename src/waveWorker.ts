import { oceanBands } from './spectrum.ts'
import type { WaveJob } from './wavePrefetch.ts'

const bands = oceanBands()
self.onmessage = ({data}: MessageEvent<WaveJob>) => {
  bands[data.band].sampleFrame(data.frame, data.pixels)
  self.postMessage(data, {transfer: [data.pixels.buffer]})
}
