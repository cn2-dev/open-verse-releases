#!/usr/bin/env node
/**
 * Checks that the generated release metadata describes EVERY platform.
 *
 * Exits 0 when latest.json carries an entry for each platform and
 * SHA256SUMS.txt lists the artifact of each of those entries. Exits non-zero
 * otherwise.
 *
 * Why this exists: the checksum file and the manifest describe the WHOLE
 * release. A build that produced one platform's binary alone (the public
 * Linux CI builds the AppImage by itself) generates a partial pair, and
 * uploading that would erase the other platforms' entries from a manifest
 * that was complete — the website would stop offering macOS and the
 * checksums would stop covering Windows. The publisher asks this script
 * before it uploads those two files.
 *
 * Usage: node .github/scripts/check-release-complete.mjs <directory with the generated files>
 */
import fs from 'node:fs'
import path from 'node:path'

// The platforms the desktop ships for. Android is deliberately absent: the
// Mobile Companion is not distributed as an installer.
const REQUIRED = ['windows', 'macos', 'linux']

const dir = process.argv[2] || process.cwd()
const manifestPath = path.join(dir, 'latest.json')
const sumsPath = path.join(dir, 'SHA256SUMS.txt')

if (!fs.existsSync(manifestPath) || !fs.existsSync(sumsPath)) {
  console.error('[release-complete] latest.json or SHA256SUMS.txt is missing')
  process.exit(1)
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const platforms = manifest.platforms || {}

const withoutEntry = REQUIRED.filter(key => !platforms[key]?.url)
if (withoutEntry.length) {
  console.error(`[release-complete] the manifest has no entry for: ${withoutEntry.join(', ')}`)
  process.exit(1)
}

// Every artifact the manifest points at must also be listed in the checksum
// file, or the site would show a checksum the release never published.
const listed = new Set(
  fs
    .readFileSync(sumsPath, 'utf8')
    .split('\n')
    .map(line => line.trim().match(/^[0-9a-f]{64}\s+\*?(.+)$/i)?.[1])
    .filter(Boolean)
)

const unchecked = REQUIRED.filter(key => {
  const file = platforms[key].url.split('/').pop()
  return !listed.has(file)
})
if (unchecked.length) {
  console.error(`[release-complete] SHA256SUMS.txt does not list: ${unchecked.join(', ')}`)
  process.exit(1)
}

console.log('[release-complete] the manifest and the checksum file describe every platform')
process.exit(0)
