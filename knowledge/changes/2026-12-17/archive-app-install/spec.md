---
type: concept
title: Archive install — spec
description: Contract for installing a .app/.pkg delivered inside zip/7z/tar archives.
tags: [change, archive, install, spec]
---

# Spec — install from archives

## Problem

`applyArtifact()` throws `InstallError` for ZIP, and any other archive is `unknown`. GitHub asset
selection only considers `.dmg`/`.pkg`, so a release that ships only `App-macOS.zip` is reported as
"no installable asset". Many macOS apps (Sparkle-style distribution) ship only a zipped `.app`.

## Goal

`dmngr install <url-or-file>` (and `update`/`check`) accept archives that contain a `.app` or `.pkg`,
with the same identity, signature, architecture and registry guarantees as a DMG.

## Scope

### In scope

- Content-based detection of: ZIP (`PK\x03\x04`), 7-Zip (`7z\xBC\xAF\x27\x1C`), gzip (`1F 8B`),
  bzip2 (`BZh`), xz (`FD 37 7A 58 5A 00`), plain tar (`ustar` at offset 257). Compressed streams are
  treated as tar (`.tar.gz`, `.tgz`, `.tar.bz2`, `.tar.xz`).
- Entry validation **before** extraction: absolute paths and `..` components reject the whole archive
  (exit 5, security).
- Extraction to a private temp dir under the state dir; always removed afterwards (also on signals).
- Candidate scan identical to DMGs (≤ 2 levels, skip dotfiles/symlinks/`__MACOSX`, real-path
  containment); multiple candidates → choice or exit 3.
- Registry: `.app` installed from an archive is recorded with `artifactType: "archive"`.
- GitHub: archive assets are eligible; `.dmg`/`.pkg` keep priority when both exist; by heuristic an
  archive must name macOS explicitly in its file name; an exact asset name (URL / `--pin` / saved
  pattern) is honoured for any non-Windows/Linux archive.
- Docs (pt-BR README, product docs), CHANGELOG, unit tests.

### Out of scope

- Nested containers (a `.dmg` or archive inside an archive).
- RAR, `.xip`, zstd and password-protected archives.
- Extraction size limits beyond `maxDownloadBytes` of the download itself.

## Expected behavior

1. Local or downloaded ZIP containing `Foo.app` installs `Foo.app` (unsigned → same risk prompts as
   DMG; `--allow-unverified` waives as before).
2. Same for 7z and `.tar.gz` / `.tar.bz2` / `.tar.xz` / `.tar`.
3. Archive with an entry `../x` or `/x` → exit 5, nothing extracted or installed.
4. Archive with no `.app`/`.pkg` → exit 6 with a message naming the archive.
5. Archive with a `.pkg` → PKG flow (same prompts/elevation).
6. GitHub release with `App.dmg` + `App-macOS.zip` → `App.dmg` chosen (no new ambiguity).
7. GitHub release with only `App-1.0-macOS-universal.zip` → that asset chosen.
8. GitHub release with only `source.tar.gz` → still "no installable asset".
9. A DMG whose first chunk is bzip2 (`BZh`) is still detected as DMG (koly trailer wins).

## Acceptance criteria

- [x] `detectFormat` recognises each archive kind and keeps DMG precedence (unit).
- [x] Unsafe entry names are rejected (unit, pure function + crafted tar).
- [x] ZIP / 7z / tar.gz containing a fixture `.app` install into a temp destination via the CLI (unit,
      offline, no `/Applications`).
- [x] Extraction temp dir is removed after success and failure.
- [x] GitHub selection rules 6–8 (unit).
- [x] `artifactType: "archive"` accepted by the registry validator.
- [x] `bun run typecheck && bun test tests/unit` pass; README/product docs/CHANGELOG updated.
- [x] Manual: the ReadmeLens ZIP installs with `--destination` in a temp dir.
