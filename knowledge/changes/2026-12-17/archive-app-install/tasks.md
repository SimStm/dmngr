---
type: concept
title: Archive install — tasks
description: Ordered tasks for archive support.
tags: [change, archive, install, tasks]
---

# Tasks

| # | Task | Verify | Status |
| --- | --- | --- | --- |
| 1 | OKF bundle | files exist | done |
| 2 | Archive detection in `format.ts` | `bun test tests/unit/input.test.ts` | done |
| 3 | `install/archive.ts` (list → validate → extract → cleanup) | `bun test tests/unit/archive.test.ts` | done |
| 4 | `apply.ts` archive branch + `artifactType: "archive"` | `bun run typecheck` | done |
| 5 | GitHub asset selection with archives | `bun test tests/unit/github.test.ts` | done |
| 6 | CLI install from zip/7z/tgz (offline) | `bun test tests/unit/archive.test.ts` | done |
| 7 | README / product docs / CHANGELOG | review | done |
| 8 | Full gate + manual ReadmeLens install in temp dest | `bun run typecheck && bun test tests/unit` | done |

## Results

- `bun run typecheck` clean; `bun test tests/unit` → 158 pass, 0 fail (13 new tests).
- CLI installs from `.zip`, `.7z`, `.tgz`, `.tbz`, `.txz` into temp destinations; no `extract-*` left.
- Manual: `ReadmeLens-0.11.5-macOS-universal.zip` → `io.dhruvex.readmelens` 0.11.5, universal,
  `integrityOk: true`; blocked with exit 5 until `--allow-unverified` (the app is not notarized).

## Limitations

- No nested containers, RAR, `.xip`, zstd or encrypted archives.
- No extraction size cap beyond `maxDownloadBytes`.
