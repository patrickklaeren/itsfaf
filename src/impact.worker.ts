import { renderImpact } from './impact-audio.ts'

const impact = renderImpact()
postMessage(impact, { transfer: [impact.left.buffer, impact.right.buffer] })
self.close()
