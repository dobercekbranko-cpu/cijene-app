// Copies the files that read receipts (Tesseract, Apache 2.0) from the installed packages into the
// built site: they are 10 MB, so they are not kept in the repository.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const FILES = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'hrv.traineddata': '@tesseract.js-data/hrv/4.0.0_best_int/hrv.traineddata.gz',
}

export function ocrFiles() {
  let out = 'dist'
  return {
    name: 'ocr-files',
    apply: 'build',
    configResolved: (c) => void (out = join(c.root, c.build.outDir)),
    closeBundle() {
      mkdirSync(join(out, 'ocr'), { recursive: true })
      for (const [name, from] of Object.entries(FILES)) {
        const source = join('node_modules', from)
        if (!existsSync(source)) throw new Error(`Missing ${source}: run npm install`)
        const target = join(out, 'ocr', name)
        copyFileSync(source, target)
        if (statSync(target).size !== statSync(source).size) throw new Error(`${name} was not copied whole`)
      }
    },
  }
}
