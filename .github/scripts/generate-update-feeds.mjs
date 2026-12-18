#!/usr/bin/env node
/**
 * Writes the electron-updater feed files for the OPEN-VERSE release:
 * stable.yml (Windows), stable-mac.yml (macOS) and stable-linux.yml (Linux),
 * plus the same three under the `latest` channel name.
 *
 * The desktop app's updater CHECKS for these files against the
 * version-independent base (https://github.com/cn2-dev/open-verse-releases/
 * releases/latest/download — the URL baked into app-update.yml), while the
 * asset URLs INSIDE each feed are absolute and point at the versioned release
 * directory that owns the bytes (https://github.com/cn2-dev/open-verse-releases/
 * releases/download/vX.Y.Z). That split is what lets an already-installed
 * build always find the newest feed without ever pinning its downloads to a
 * directory that may later hold different files. electron-builder also
 * writes these files during a --publish build, but with relative URLs; this
 * script always overwrites them so the shipped feeds are the absolute ones.
 *
 * The channel name is the one the app asks for at runtime: the install stamp
 * resolves to 'stable', and electron-updater's generic provider requests
 * <channel>.yml (Windows), <channel>-mac.yml and <channel>-linux.yml.
 * The `latest` spellings are written too: a build that predates the channel
 * contract (or any client that asks for electron-builder's default channel)
 * requests `latest.yml`, and a 404 there reads as "no update" rather than
 * "an update is available".
 *
 * Each feed carries the version OF THE ARTIFACT it points at, not the version
 * of the release that happens to host the feed file. A macOS feed that says
 * `version: 2.0.2` while its file URL still serves the 2.0.0 .dmg would make
 * a 2.0.0 client download itself forever: it sees 2.0.2, installs the 2.0.0
 * binary, and the next check offers 2.0.2 again. The artifact version is
 * read off the filename, and the release directory in the asset URL follows
 * it, so a feed can never point at bytes that disagree with its own version.
 *
 * Usage: node .github/scripts/generate-update-feeds.mjs <directory with the binaries>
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
const CHANNEL = 'stable'
// electron-updater's default channel name. A client that does not pin one
// asks for `latest.yml`; publishing it costs one file per platform.
const CHANNELS = [CHANNEL, 'latest']
const RELEASE_DOWNLOAD_BASE = 'https://github.com/cn2-dev/open-verse-releases/releases/download'

// The suffix electron-updater appends to the channel name per platform:
// none on Windows, `-mac` on macOS and `-linux` on Linux. The candidates are
// ordered by preference: the first one that is present ships in the feed, and
// a platform this release does not rebuild falls back to its last published
// build (the 2.0.3 macOS and Linux artifacts here).
const feeds = [
  { suffix: '', candidates: [`OPEN-VERSE-${VERSION}-win64-setup.exe`] },
  { suffix: '-mac', candidates: [`OPEN-VERSE-${VERSION}-arm64.zip`, `OPEN-VERSE-${VERSION}-arm64.dmg`, 'OPEN-VERSE-2.0.3-arm64.zip', 'OPEN-VERSE-2.0.3-arm64.dmg', 'OPEN-VERSE-2.0.0-arm64.zip', 'OPEN-VERSE-2.0.0-arm64.dmg'] },
  { suffix: '-linux', candidates: [`OPEN-VERSE-${VERSION}.AppImage`, 'OPEN-VERSE-2.0.3.AppImage', 'OPEN-VERSE-2.0.0.AppImage'] }
]

const dir = process.argv[2] || process.cwd()
const releaseDate = new Date().toISOString()

/**
 * The version an artifact filename carries: OPEN-VERSE-2.0.2-win64-setup.exe
 * and OPEN-VERSE-2.0.2.AppImage both yield 2.0.2.
 * @param {string} file
 * @returns {string | null}
 */
function artifactVersion(file) {
  const match = file.match(/OPEN-VERSE-(\d+\.\d+\.\d+)/)
  return match ? match[1] : null
}

/**
 * @param {string} file
 * @returns {{ sha512: string, size: number }}
 */
function digest(file) {
  const data = fs.readFileSync(file)
  return {
    sha512: crypto.createHash('sha512').update(data).digest('base64'),
    size: data.length
  }
}

let written = 0
for (const { suffix, candidates } of feeds) {
  // The newest candidate that is actually present decides the version, and
  // ONLY the artifacts of that same version join the feed. Mixing versions
  // would put a 2.0.0 artifact under a feed that says `version: 2.0.2` —
  // the exact disagreement that makes a client download itself forever.
  const present = candidates.filter(candidate => fs.existsSync(path.join(dir, candidate)))
  if (!present.length) {
    console.log(`[update-feed] no installer for ${CHANNEL}${suffix} (looked for ${candidates.join(', ')}) - skipped`)
    continue
  }
  const version = artifactVersion(present[0])
  if (!version) {
    throw new Error(`[update-feed] cannot read a version out of ${present[0]}`)
  }
  // EVERY artifact of that one version ships in the feed: macOS has two for
  // one build (the .zip the updater installs and the .dmg a person
  // downloads), and the published v2.0.0 mac feed listed both.
  const names = present.filter(candidate => artifactVersion(candidate) === version)
  const entries = names.map(name => {
    const { sha512, size } = digest(path.join(dir, name))
    // The bytes live in the release that OWNS them, not in the release that
    // happens to serve this feed file.
    return { name, sha512, size, url: `${RELEASE_DOWNLOAD_BASE}/v${artifactVersion(name)}/${name}` }
  })
  for (const channel of CHANNELS) {
    const target = path.join(dir, `${channel}${suffix}.yml`)
    const yaml = [
      `version: ${version}`,
      'files:',
      ...entries.flatMap(entry => [
        `  - url: ${entry.url}`,
        `    sha512: ${entry.sha512}`,
        `    size: ${entry.size}`
      ]),
      // The single-file fields describe the artifact electron-updater picks.
      // With more than one file they would be ambiguous, so they are left out
      // exactly as the published v2.0.0 mac feed left them out.
      ...(entries.length === 1
        ? [`path: ${entries[0].name}`, `sha512: ${entries[0].sha512}`]
        : []),
      `releaseDate: '${releaseDate}'`,
      ''
    ].join('\n')
    fs.writeFileSync(target, yaml)
    written += 1
    console.log(`[update-feed] wrote ${target} (${entries.map(entry => `${entry.name} @ ${entry.url}, ${entry.size} bytes`).join('; ')}, version ${version})`)
  }
}
console.log(`[update-feed] ${written} feed file(s) written`)
