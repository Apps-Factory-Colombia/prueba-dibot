import { readdir, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const resourcesRoot = 'android/app/src/main/res'
const densitySizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 } as const
const foregroundSizes = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 } as const

async function splashPaths(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true })
  const nested = await Promise.all(entries.map(async (entry) => {
    const child = join(path, entry.name)
    if (entry.isDirectory()) return splashPaths(child)
    return entry.name === 'splash.png' ? [child] : []
  }))
  return nested.flat()
}

const shieldSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f5f8fc"/><stop offset=".45" stop-color="#aab7c6"/><stop offset="1" stop-color="#74879a"/></linearGradient>
    <linearGradient id="bright" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#1688e4"/><stop offset="1" stop-color="#0758a5"/></linearGradient>
    <linearGradient id="deep" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#174b78"/><stop offset="1" stop-color="#0b3157"/></linearGradient>
    <clipPath id="inner"><path d="M512 203 L759 270 L740 466 C723 610 633 724 512 794 C391 724 301 610 284 466 L265 270 Z"/></clipPath>
  </defs>
  <path d="M512 174 L792 250 L771 469 C752 632 654 759 512 838 C370 759 272 632 253 469 L232 250 Z" fill="url(#metal)"/>
  <g clip-path="url(#inner)">
    <rect x="0" y="0" width="1024" height="1024" fill="url(#deep)"/>
    <rect x="0" y="0" width="512" height="492" fill="url(#bright)"/>
    <rect x="512" y="0" width="512" height="492" fill="url(#deep)"/>
    <rect x="0" y="492" width="512" height="532" fill="url(#deep)"/>
    <rect x="512" y="492" width="512" height="532" fill="url(#bright)"/>
    <path d="M512 203 V794 M265 492 H759" fill="none" stroke="#8eb5d6" stroke-opacity=".35" stroke-width="4"/>
  </g>
  <path d="M512 203 L759 270 L740 466 C723 610 633 724 512 794 C391 724 301 610 284 466 L265 270 Z" fill="none" stroke="#dce8f2" stroke-opacity=".9" stroke-width="7"/>
</svg>`)
const foreground = await sharp(shieldSvg).png().toBuffer()
await sharp(foreground).toFile('resources/icon-foreground.png')
const background = await sharp('resources/icon-background.png').resize(1024, 1024).png().toBuffer()
const icon = await sharp(background).composite([{ input: foreground, gravity: 'centre' }]).png().toBuffer()
await sharp(icon).toFile('resources/icon-only.png')
for (const [density, size] of Object.entries(densitySizes)) {
  const folder = join(resourcesRoot, `mipmap-${density}`)
  await mkdir(folder, { recursive: true })
  const square = await sharp(icon).resize(size, size).png().toBuffer()
  const circleMask = Buffer.from(`<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/></svg>`)
  const round = await sharp(square).composite([{ input: circleMask, blend: 'dest-in' }]).png().toBuffer()
  await Promise.all([
    sharp(square).toFile(join(folder, 'ic_launcher.png')),
    sharp(round).toFile(join(folder, 'ic_launcher_round.png')),
    sharp(foreground).resize(foregroundSizes[density as keyof typeof foregroundSizes], foregroundSizes[density as keyof typeof foregroundSizes]).png().toFile(join(folder, 'ic_launcher_foreground.png')),
  ])
}

const logo = await sharp('public/sugar-logo.webp').png().toBuffer()
for (const path of await splashPaths(resourcesRoot)) {
  const metadata = await sharp(path).metadata()
  const width = metadata.width ?? 480
  const height = metadata.height ?? 320
  const size = Math.round(Math.min(width, height) * 0.84)
  const scaledLogo = await sharp(logo).resize(size, size, { fit: 'contain' }).png().toBuffer()
  await sharp({ create: { width, height, channels: 4, background: '#F3F8FC' } })
    .composite([{ input: scaledLogo, gravity: 'centre' }])
    .png()
    .toFile(path)
}

console.log(`Iconos y ${ (await splashPaths(resourcesRoot)).length } variantes de splash generados para Sugar.`)
