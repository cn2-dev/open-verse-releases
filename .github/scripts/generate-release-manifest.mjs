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
const VERSION = process.env.RELEASE_VERSION || '2.0.4'
const RELEASE_DOWNLOAD_BASE = 'https://github.com/cn2-dev/open-verse-releases/releases/download'
const RELEASE_NOTES =
  'OPEN-VERSE v2.0.4 - the Windows package wears its own name\n\n' +
  '- The Windows installer now installs as OPEN-VERSE: the executable is OPEN-VERSE.exe,\n' +
  '  and the Start menu and desktop entries are named OPEN-VERSE and carry the real\n' +
  '  OPEN-VERSE artwork instead of the stock Electron icon\n' +
  '- The package identity is checked while the build runs: a package whose product name,\n' +
  '  app id, executable, shortcut name or Windows icon is not the OPEN-VERSE one refuses\n' +
  '  to be built, so a mis-branded installer cannot ship\n' +
  '- The splash names CN2 in every locale: the boot line reads INITIALIZING CN2...\n' +
  '- The OpenCode pairing server (opencode_server) ships with the desktop: GET /health\n' +
  '  and GET /pair are the endpoints the QR companion talks to\n' +
  `- Version bump to ${VERSION}\n\n` +
  `Windows ships v${VERSION}; macOS, Linux and Android keep their v2.0.3 builds.\n` +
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
  macos: [`OPEN-VERSE-${VERSION}-arm64.dmg`, 'OPEN-VERSE-2.0.3-arm64.dmg', 'OPEN-VERSE-2.0.0-arm64.dmg'],
  linux: [`OPEN-VERSE-${VERSION}.AppImage`, 'OPEN-VERSE-2.0.3.AppImage', 'OPEN-VERSE-2.0.0.AppImage'],
  android: [`OPEN-VERSE-${VERSION}.apk`, 'OPEN-VERSE-2.0.3.apk']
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
    sha256: checksums[file] || null,
    // The version OF THE ARTIFACT this entry points at, which is not the
    // manifest's version when this release does not rebuild that platform.
    // A client that asks "is there a newer build for ME?" has to compare
    // against this one: the desktop release's version would tell the mobile
    // companion that an update it already runs is available.
    version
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
