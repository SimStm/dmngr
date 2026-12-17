---
type: concept
title: Archive install — plan
description: Implementation plan for archive (zip/7z/tar) support.
tags: [change, archive, install, plan]
---

# Plan — install from archives

## Current code (facts)

- `src/core/input/format.ts` → `detectFormat()` returns `"zip"` for `PK`; nothing else for archives.
- `src/core/ops/apply.ts` → `applyArtifact()` throws for `"zip"`; DMG path uses `withMountedDmg()` +
  `scanMountedImage()` + `chooseCandidate()`; `applyAppBundle()` hardcodes `artifactType: "dmg"`.
- `src/core/install/dmg.ts` → `scanMountedImage(root)` is a generic directory scan (no hdiutil).
- `src/core/providers/github.ts` → `isInstallableAssetName()` only `.dmg|.pkg`; `selectReleaseAsset()`
  filters on it; `classifyAssetPlatform()` treats `.dmg/.pkg` extension as a macOS hint.
- `src/core/registry/schema.ts` → `ArtifactType = "dmg" | "pkg" | "dir"`, validated with `oneOf`.
- `/usr/bin/tar` is bsdtar (libarchive 3.7.x): lists/extracts zip, 7z, tar, gz, bz2, xz.
- `ditto -x -k` is the system ZIP extractor (Finder/Sparkle); it keeps symlinks and AppleDouble
  metadata, which framework bundles and code signatures depend on.

## Decisions

1. **New `src/core/install/archive.ts`** with `withExtractedArchive(path, fn)`:
   list entries with `tar -tf` (works for every supported kind) → validate each with
   `isSafeArchiveEntry()` → extract (`ditto -x -k` for ZIP, `tar -xf … -C` otherwise) into
   `createTempDir("extract")` → `fn(root)` → `rm -rf` in `finally`, registered with `registerCleanup`.
2. **Detection order**: XAR, ZIP, 7z first (unambiguous head magics) → `koly` trailer → gzip / bzip2 /
   xz / ustar. UDBZ DMG chunks start with `BZh`, so the trailer must be checked before stream magics.
3. **`ArtifactFormat`**: replace `"zip"` with `"archive"` plus `archive: ArchiveKind` in the info
   object (internal type, not a public contract).
4. **Registry**: add `"archive"` to `ArtifactType`. Risk: dmngr ≤ 0.3.1 fails to load a registry that
   contains it (exit 7) — acceptable because `update-self` exists and downgrades are rare; noted in
   CHANGELOG. No `SCHEMA_VERSION` bump (additive value).
5. **Scan reuse**: `scanMountedImage()` also skips `__MACOSX`. `chooseCandidate()` wording becomes
   artifact-neutral.
6. **GitHub**: `isInstallableAssetName` accepts `.zip/.7z/.tar/.tgz/.tar.gz/.tar.bz2/.tbz2/.tar.xz/.txz`.
   `selectReleaseAsset` builds `native` (dmg/pkg) and `archives` pools; exact-name/saved-pattern match
   searches both; heuristic uses `native` when non-empty, else archives whose name says macOS.
7. Error messages that say ".dmg/.pkg" become ".dmg/.pkg/.zip".

## Risks

- Zip bombs can fill the disk inside the state temp dir; mitigated only by the download limit.
- `ditto` behaviour with hostile ZIP names is not documented → entries are validated first (fail closed).

## Sequence

1. OKF bundle. 2. format.ts + tests. 3. archive.ts + tests. 4. apply.ts + schema. 5. github.ts + tests.
6. CLI e2e unit test (zip/7z/tgz). 7. Docs/CHANGELOG. 8. typecheck + unit + manual ReadmeLens run.

## Deviations

- `scanMountedImage()` is reused unchanged except for the `__MACOSX` skip; it was not renamed to keep
  the diff small.
- `isSafeArchiveEntry()` treats `\` as a separator too (Windows-made ZIPs), stricter than the spec
  wording. bsdtar already refuses `..` on extract, but with a generic error (exit 6) and `ditto`'s
  behaviour is undocumented, so our pre-check is what guarantees exit 5 and fail-closed.
