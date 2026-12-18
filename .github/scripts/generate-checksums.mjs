#!/usr/bin/env node
/**
 * Writes SHA256SUMS.txt for the release: one line per published installer,
 * "<UPPERCASE HEX>  <file name>".
 *
 * The format follows the v2.0.1 convention exactly (uppercase hex, two
 * spaces) so `sha256sum -c SHA256SUMS.txt` keeps working for anyone who
 * downloads the file next to the binaries. Only the artifacts that are
 * actually present in the directory are listed, so a stale line can never
 * point at a file the release does not ship.
 *
 * Usage: node .github/scripts/generate-checksums.mjs <directory with the binaries>
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

/**
 * The release this tooling publishes.
 *
 * The default is the version this repository was cut for; `RELEASE_VERSION`
 * overrides it, which is what lets the CI publish the artifact it actually
 * built without this file being edited for every release.
 */
const VERSION = process.env.RELEASE_VERSION || '2.0.4'

const dir = process.argv[2] || process.cwd()

/**
 * The version an artifact filename carries.
 * @param {string} file
 * @returns {string | null}
 */
function artifactVersion(file) {
  const match = file.match(/(\d+\.\d+\.\d+)/)
  return match ? match[1] : null
}

// The artifacts of each platform, newest first. A platform this release does
// not rebuild falls back to its last published build (the 2.0.3 macOS, Linux
// and Android artifacts here), so the checksum file always describes the bytes
// the download card links to.
//
// The Android companion ships as an APK and is listed like any other
// platform: the download card links to these exact bytes, so their checksum
// has to be in this file.
const platforms = [
  [`OPEN-VERSE-${VERSION}-win64-setup.exe`],
  [`OPEN-VERSE-${VERSION}-arm64.zip`, `OPEN-VERSE-${VERSION}-arm64.dmg`, 'OPEN-VERSE-2.0.3-arm64.zip', 'OPEN-VERSE-2.0.3-arm64.dmg', 'OPEN-VERSE-2.0.0-arm64.zip', 'OPEN-VERSE-2.0.0-arm64.dmg'],
  [`OPEN-VERSE-${VERSION}.AppImage`, 'OPEN-VERSE-2.0.3.AppImage', 'OPEN-VERSE-2.0.0.AppImage'],
  [`OPEN-VERSE-${VERSION}.apk`, 'OPEN-VERSE-2.0.3.apk']
]

const selected = []
for (const candidates of platforms) {
  const present = candidates.filter(candidate => fs.existsSync(path.join(dir, candidate)))
  if (!present.length) continue
  // The newest present artifact decides the version, and only the artifacts
  // of that one version are listed: a checksum file must not mix a 2.0.0
  // artifact into a 2.0.2 release.
  const version = artifactVersion(present[0])
  selected.push(...present.filter(candidate => artifactVersion(candidate) === version))
}

const lines = []
for (const name of selected) {
  const file = path.join(dir, name)
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase()
  lines.push(`${hash}  ${name}`)
  console.log(`[checksums] ${name} ${hash}`)
}

if (!lines.length) {
  throw new Error('[checksums] no installer found in ' + dir)
}

const output = path.join(dir, 'SHA256SUMS.txt')
fs.writeFileSync(output, `${lines.join('\n')}\n`, 'utf8')
console.log(`[checksums] wrote ${output}`)
