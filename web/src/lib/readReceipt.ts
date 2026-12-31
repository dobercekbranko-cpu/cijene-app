import { flatten } from './flatten'
import { parseTaxCode } from './receipt'

export interface ReadResult {
  text: string
  /** What the square code of the tax office says, when it was in the picture. */
  code: string | null
}

/**
 * Reads the text in a picture of a receipt. All of it happens on this device: the picture goes
 * nowhere. The reader and its Croatian letters are the app's own files (folder ocr, about 5 MB),
 * fetched the first time someone uses this.
 */
export async function readReceipt(file: Blob, onProgress: (share: number) => void, signal: AbortSignal): Promise<ReadResult> {
  const picture = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  // Letters about 25 to 40 points high are read best; a receipt is some 40 letters wide.
  const scale = Math.min(1600 / Math.min(picture.width, picture.height), 5000 / Math.max(picture.width, picture.height), 2)
  canvas.width = Math.round(picture.width * scale)
  canvas.height = Math.round(picture.height * scale)
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  signal.throwIfAborted()
  const code = await readCode(canvas)
  const data = c.getImageData(0, 0, canvas.width, canvas.height)
  flatten(data.data, canvas.width, canvas.height)
  c.putImageData(data, 0, 0)

  const { createWorker, PSM } = await import('tesseract.js')
  const at = (name: string) => new URL(`ocr/${name}`, document.baseURI).href
  signal.throwIfAborted()
  const starting = createWorker('hrv', 1, {
    workerPath: at('worker.min.js'),
    corePath: at(simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
    langPath: at('').replace(/\/$/, ''),
    // The file is packed, but without ".gz" in its name: Android unpacks and renames those.
    gzip: false,
    logger: (m) => m.status === 'recognizing text' && onProgress(m.progress),
  })
  const worker = await starting
  const stop = () => void worker.terminate()
  signal.addEventListener('abort', stop)
  try {
    signal.throwIfAborted()
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' })
    const { data: found } = await worker.recognize(canvas)
    signal.throwIfAborted()
    return { text: found.text, code }
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}

async function readCode(canvas: HTMLCanvasElement): Promise<string | null> {
  try {
    const { BrowserQRCodeReader } = await import('@zxing/browser')
    const text = new BrowserQRCodeReader().decodeFromCanvas(canvas).getText()
    return parseTaxCode(text) ? text : null
  } catch {
    return null // no code in the picture, or not sharp enough
  }
}

/** Does this device know the quicker instructions of the reader? (The usual small test program.) */
const simd = () => WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]))
