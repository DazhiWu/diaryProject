import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { init } from '@jsquash/webp/encode.js'
import { compressImage } from '@/lib/imageHandler'

beforeAll(async () => {
  const require = createRequire(import.meta.url)
  const wasmBinary = readFileSync(require.resolve('@jsquash/webp/codec/enc/webp_enc.wasm'))
  await init({ wasmBinary })
})

afterEach(() => vi.unstubAllGlobals())

function mockCanvas(result: Blob | null, height = 2) {
  const canvas = {
    width: 0, height: 0,
    toBlob: (done: BlobCallback) => done(result),
    getContext: () => context,
  }
  const context = {
    canvas,
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16).fill(255), width: 2, height: 2 })),
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  vi.stubGlobal('Image', class {
    naturalWidth = 2
    naturalHeight = height
    onload = () => {}
    set src(_url: string) { this.onload() }
  })
  return context
}

it.each([new Blob(['png'], { type: 'image/png' }), null, new Blob([], { type: 'image/webp' })])(
  'encodes real WebP bytes when native export fails %#', async result => {
    mockCanvas(result)
    const output = await compressImage(new File(['photo'], 'photo.jpg'))
    expect(output.name).toBe('photo.webp')
    expect(output.type).toBe('image/webp')
    const header = Buffer.from(await output.arrayBuffer())
    expect(header.toString('ascii', 0, 4)).toBe('RIFF')
    expect(header.toString('ascii', 8, 12)).toBe('WEBP')
  },
)

it('bounds long screenshots, keeps native output and releases the canvas', async () => {
  const context = mockCanvas(new Blob(['native'], { type: 'image/webp' }), 8192)
  const output = await compressImage(new File(['photo'], 'photo.jpg'))
  expect(await output.text()).toBe('native')
  expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1, 4096)
  expect(context.getImageData).not.toHaveBeenCalled()
  expect(context.canvas.height).toBe(0)
})
