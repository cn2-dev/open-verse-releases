#!/usr/bin/env node
/**
 * Builds the release manifest (latest.json) that the desktop auto-updater and
 * the website read. It is published next to the installers it points at, so
 * the manifest can never point at an asset that is not in the same release.
 *
 * Every platform entry names the artifact that EXISTS for that platform and
 * the release directory that owns those bytes. A platform whose binary was
 * not rebuilt for this version keeps pointing at its last build (macOS and
 * Linux can ship independently of Windows), and the manifest says so rather
 * than naming a version that has no artifact behind it.
 *
 * The file is written WITHOUT a byte-order mark: it is parsed as JSON by the
 * mobile companion and by the website's fetch, and a BOM in front of the
 * first '{' makes a strict JSON.parse fail.
 *
 * Usage: node .github/scripts/generate-release-manifest.mjs <directory with the binaries>
 */
import fs from 'node:fs'
import path from 'node:path'

const VERSION = '2.0.2'
const RELEASE_DOWNLOAD_BASE = 'https://github.com/cn2-dev/open-verse-releases/releases/download'
const RELEASE_NOTES =
  'CN2 Infinity Visual Overhaul\n\n' +
  '- Live animated CN2 Infinity splash screen with particle system\n' +
  '- One-time welcome screen with provider configuration (API key/Ollama/custom)\n' +
  '- TASKS terminology across all 9 locales (Chats → TASKS)\n' +
  '- Feather/wing icons replaced by infinity emblem in sidebar, splash, and workspace\n' +
  '- Landing dashboard: animated infinity hero, capability cards, telemetry strip, ACTIVE TASKS section\n' +
  '- Window default size: 1440×900 (wide layout)\n' +
  '- Version bump to 2.0.2\n\n' +
  'Windows and Linux ship v2.0.2. The macOS build remains at v2.0.0 — no macOS build runner was available for this release.\n' +
  'SHA256: see SHA256SUMS.txt'

const dir = process.argv[2] || process.cwd()
const checksums = {}

const sumsFile = path.join(dir, 'SHA256SUMS.txt')
if (fs.existsSync(sumsFile)) {
  for (const line of fs.readFileSync(sumsFile, 'utf8').split('\n')) {
    const match = line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i)
    if (match) checksums[match[2].trim()] = match[1].toLowerCase()
  }
}

/**
 * The release that owns an artifact: the version in its filename.
 * @param {string} file
 * @returns {string | null}
 */
function artifactVersion(file) {
  const match = file.match(/(\d+\.\d+\.\d+)/)
  return match ? match[1] : null
}

// The candidates are ordered newest-first: the first one that is actually
// present in the staging directory wins. A platform with no build for this
// version keeps its previous build, and the manifest names that build's
// release directory instead of this one's.
const assets = {
  windows: [`OPEN-VERSE-${VERSION}-win64-setup.exe`],
  macos: [`OPEN-VERSE-${VERSION}-arm64.dmg`, 'OPEN-VERSE-2.0.0-arm64.dmg'],
  linux: [`OPEN-VERSE-${VERSION}.AppImage`, 'OPEN-VERSE-2.0.0.AppImage']
}

// The Android updater only prompts when platforms.android carries a URL, so
// the key is emitted ONLY when this release actually ships an APK — a key
// pointing at a missing asset would make every installed app prompt for a
// download that 404s.
const apk = `OPEN-VERSE-${VERSION}.apk`
if (fs.existsSync(path.join(dir, apk))) {
  assets.android = [apk]
}

const platforms = {}
for (const [platform, candidates] of Object.entries(assets)) {
  const file = candidates.find(candidate => fs.existsSync(path.join(dir, candidate)))
  if (!file) {
    console.log(`[release-manifest] no artifact for ${platform} (looked for ${candidates.join(', ')}) - skipped`)
    continue
  }
  const version = artifactVersion(file)
  if (!version) {
    throw new Error(`[release-manifest] cannot read a version out of ${file}`)
  }
  platforms[platform] = {
    url: `${RELEASE_DOWNLOAD_BASE}/v${version}/${file}`,
    sha256: checksums[file] || null
  }
}

const manifest = {
  version: VERSION,
  status: 'released',
  releaseNotes: RELEASE_NOTES,
  platforms,
  checksums: {
    url: `${RELEASE_DOWNLOAD_BASE}/v${VERSION}/SHA256SUMS.txt`
  }
}

const output = path.join(dir, 'latest.json')
// UTF-8, no BOM.
fs.writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`[release-manifest] wrote ${output}`)
console.log(JSON.stringify(manifest, null, 2))
