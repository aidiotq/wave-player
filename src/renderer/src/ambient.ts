const DEFAULT_COLORS: [string, string] = ['rgba(29, 185, 84, 0.55)', 'rgba(0, 245, 212, 0.42)']
const cache = new Map<string, [string, string]>()

function hashPalette(seed: string): [string, string] {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  const hue1 = h % 360
  const hue2 = (hue1 + 48) % 360
  return [`hsla(${hue1}, 78%, 48%, 0.52)`, `hsla(${hue2}, 82%, 44%, 0.38)`]
}

function boostColor(r: number, g: number, b: number, alpha: number): string {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const factor = max > 0 ? Math.min(1.35, 225 / max) : 1
  const rr = Math.min(255, Math.round(r * factor))
  const gg = Math.min(255, Math.round(g * factor))
  const bb = Math.min(255, Math.round(b * factor))
  if (max - min < 16 && max < 90) {
    return `rgba(29, 185, 84, ${alpha})`
  }
  return `rgba(${rr}, ${gg}, ${bb}, ${alpha})`
}

export async function extractAmbientColors(coverUrl?: string, fallbackSeed = ''): Promise<[string, string]> {
  if (!coverUrl) return fallbackSeed ? hashPalette(fallbackSeed) : DEFAULT_COLORS
  const hit = cache.get(coverUrl)
  if (hit) return hit

  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const size = 24
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const g = canvas.getContext('2d')
        if (!g) throw new Error('no ctx')
        g.drawImage(img, 0, 0, size, size)
        const data = g.getImageData(0, 0, size, size).data

        let r1 = 0,
          g1 = 0,
          b1 = 0,
          w1 = 0
        let r2 = 0,
          g2 = 0,
          b2 = 0,
          w2 = 0

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i]
          const gr = data[i + 1]
          const b = data[i + 2]
          const max = Math.max(r, gr, b)
          const min = Math.min(r, gr, b)
          const sat = max === 0 ? 0 : (max - min) / max
          const lum = (r + gr + b) / 3
          if (lum < 22 || lum > 240) continue
          const weight = 0.25 + sat * 2.5
          const pixelIdx = i / 4
          if (pixelIdx < (size * size) / 2) {
            r1 += r * weight
            g1 += gr * weight
            b1 += b * weight
            w1 += weight
          } else {
            r2 += r * weight
            g2 += gr * weight
            b2 += b * weight
            w2 += weight
          }
        }

        const c1 = w1 > 0 ? boostColor(r1 / w1, g1 / w1, b1 / w1, 0.56) : DEFAULT_COLORS[0]
        const c2 = w2 > 0 ? boostColor(r2 / w2, g2 / w2, b2 / w2, 0.4) : DEFAULT_COLORS[1]
        const pair: [string, string] = [c1, c2]
        cache.set(coverUrl, pair)
        resolve(pair)
      } catch {
        const pair = hashPalette(fallbackSeed || coverUrl)
        cache.set(coverUrl, pair)
        resolve(pair)
      }
    }
    img.onerror = () => {
      const pair = hashPalette(fallbackSeed || coverUrl)
      cache.set(coverUrl, pair)
      resolve(pair)
    }
    img.src = coverUrl
  })
}
