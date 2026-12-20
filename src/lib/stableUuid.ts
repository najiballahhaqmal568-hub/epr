export function stableUuid(seed: string): string {
  const hashes = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35]
  for (let i = 0; i < seed.length; i++) for (let j = 0; j < hashes.length; j++) {
    hashes[j] = Math.imul(hashes[j] ^ (seed.charCodeAt(i) + j * 97), 0x01000193 + j * 2)
    hashes[j] ^= hashes[j] >>> 13
  }
  const raw = hashes.map(value => (value >>> 0).toString(16).padStart(8, '0')).join('')
  const versioned = `${raw.slice(0, 12)}5${raw.slice(13)}`
  const variant = ((parseInt(versioned[16], 16) & 3) | 8).toString(16)
  const hex = `${versioned.slice(0, 16)}${variant}${versioned.slice(17)}`
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
