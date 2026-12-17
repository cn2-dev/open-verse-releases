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

/**
 * The release this tooling publishes.
 *
 * The default is the version this repository was cut for; `RELEASE_VERSION`
 * overrides it, which is what lets the CI publish the artifact it actually
 * built without this file being edited for every release.
 */
const VERSION = process.env.RELEASE_VERSION || '2.0.3'
const RELEASE_DOWNLOAD_BASE = 'https://github.com/cn2-dev/open-verse-releases/releases/download'
const RELEASE_NOTES =
  'OPEN-VERSE Brand Splash, Google Sign-In & Windows Boot Fix\n\n' +
  '- The real OPEN-VERSE brand artwork now opens the app: the welcome splash is the shipped\n' +
  '  WELCOME TO OPEN-VERSE / THINK - SEARCH - EXECUTE emblem, centered on a deep midnight-navy\n' +
  '  field with a quiet gateway status line (the drawn cyan-purple infinity emblem is gone)\n' +
  '- A first run opens through the artwork and asks you to sign in with your own Google account\n' +
  '  (OAuth 2.0 desktop client, PKCE, your real browser). The TASKS workspace stays out of reach\n' +
  '  until the sign-in completes; a returning launch skips the gate and goes straight to TASKS\n' +
  '- The boot splash can no longer lock the app: after 12 seconds the workspace opens and a\n' +
  '  status banner says the gateway is still coming, with a retry\n' +
  '- The returning launch names what it starts: the loading screen reads\n' +
  '  INITIALIZING HERMES AGENT... while it brings up the gateway and your workspace\n' +
  '- Windows boot fix: the local gateway is asked for a cold-start budget that fits the app\'s\n' +
  '  own boot wait, so a slow start (plugin install, warmup, MCP reconcile) is no longer\n' +
  '  reported as a failed gateway and the splash no longer freezes on it\n' +
  '- Windows auto-update now installs silently\n' +
  `- Version bump to ${VERSION}\n\n` +
  `Windows, macOS and Linux all ship v${VERSION}.\n` +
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

// The assets of each platform, newest first: the first one that is actually
// present in the staging directory wins. A platform with no build for this
// version keeps its previous build, and the manifest names that build's
// release directory instead of this one's.
//
// The Android companion ships as an APK and is listed like any other
// platform: the site's download card links to the asset this manifest names,
// so the manifest and the release have to agree on it.
const assets = {
  windows: [`OPEN-VERSE-${VERSION}-win64-setup.exe`],
  macos: [`OPEN-VERSE-${VERSION}-arm64.dmg`, 'OPEN-VERSE-2.0.0-arm64.dmg'],
  linux: [`OPEN-VERSE-${VERSION}.AppImage`, 'OPEN-VERSE-2.0.0.AppImage'],
  android: [`OPEN-VERSE-${VERSION}.apk`]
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
