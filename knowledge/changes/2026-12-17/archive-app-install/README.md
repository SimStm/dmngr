---
type: Reference
title: Install .app / .pkg from archives (zip, 7z, tar*)
description: Accept ZIP, 7-Zip and tar (plain/gz/bz2/xz) artifacts that contain a .app or .pkg.
tags: [change, okf, install, archive, zip]
---

# Install from archives

## Summary

dmngr refused ZIP artifacts (`arquivos ZIP ainda não são suportados`), which blocked apps that only
publish a zipped `.app` (e.g. `ReadmeLens-0.11.5-macOS-universal.zip`). This change detects ZIP,
7-Zip and tar-family archives by content, validates every entry path, extracts into a private temp
dir, and feeds the `.app`/`.pkg` found there through the same pipeline used for mounted DMGs.

## Affected repositories

- `dmngr`

## Related concepts

- [`spec.md`](./spec.md), [`plan.md`](./plan.md), [`tasks.md`](./tasks.md)
- [`knowledge/product/install-pipeline.md`](../../../product/install-pipeline.md)
- [`knowledge/product/known-limitations.md`](../../../product/known-limitations.md)
