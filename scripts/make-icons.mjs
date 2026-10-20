// Generates the PNG app icons from public/icon.svg.  Run: npm run icons
import sharp from 'sharp'
import { readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const out = path.join(root, 'public', 'icons')
await mkdir(out, { recursive: true })

const svg = await readFile(path.join(root, 'public', 'icon.svg'))
const render = (size) => sharp(svg, { density: 300 }).resize(size, size).png()

await render(192).toFile(path.join(out, 'icon-192.png'))
await render(512).toFile(path.join(out, 'icon-512.png'))

// iOS and "maskable" icons need a full-bleed square (the OS rounds the corners itself).
async function fullBleed(size, scale, file) {
  const inner = Math.round(size * scale)
  const offset = Math.round((size - inner) / 2)
  await sharp({ create: { width: size, height: size, channels: 4, background: '#111418' } })
    .composite([{ input: await render(inner).toBuffer(), top: offset, left: offset }])
    .png()
    .toFile(path.join(out, file))
}
await fullBleed(180, 1.0, 'apple-touch-icon.png')
await fullBleed(512, 0.8, 'icon-maskable-512.png')

// Small single-colour badge for Android's status bar.
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <g fill="#fff"><rect x="18" y="18" width="16" height="16"/><rect x="50" y="18" width="16" height="16"/>
  <rect x="34" y="34" width="16" height="16"/><rect x="66" y="34" width="16" height="16"/>
  <rect x="18" y="50" width="16" height="16"/><rect x="50" y="50" width="16" height="16"/>
  <rect x="12" y="14" width="6" height="70"/></g></svg>`
await sharp(Buffer.from(badge)).resize(96, 96).png().toFile(path.join(out, 'badge-96.png'))

console.log('Icons written to public/icons/')
