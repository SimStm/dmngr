import { open, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathExists } from "../fsx.ts";

export type ArtifactFormat = "dmg" | "dmg-encrypted" | "pkg-flat" | "pkg-bundle" | "archive" | "unknown";

/** Tipo de arquivo compactado; gzip/bzip2/xz são tratados como tar comprimido. */
export type ArchiveKind = "zip" | "7z" | "tar" | "tar-gzip" | "tar-bzip2" | "tar-xz";

export interface ArtifactFormatInfo {
  format: ArtifactFormat;
  detail: string;
  /** Presente apenas quando format === "archive". */
  archive?: ArchiveKind;
}

const HEAD_BYTES = 512;
const SEVEN_ZIP_MAGIC = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c];
const XZ_MAGIC = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00];

function startsWith(bytes: Uint8Array, magic: number[], offset = 0): boolean {
  return magic.every((value, index) => bytes[offset + index] === value);
}

function archive(kind: ArchiveKind, detail: string): ArtifactFormatInfo {
  return { format: "archive", archive: kind, detail };
}

/**
 * Detecção por conteúdo, não por extensão/Content-Type.
 *  - XAR ("xar!") = pacote flat do macOS
 *  - trailer "koly" = imagem UDIF (DMG); "encrcdsa" = DMG criptografado
 *  - "PK" = ZIP; "7z\xBC\xAF" = 7-Zip; gzip/bzip2/xz/"ustar" = tar (comprimido ou não)
 *
 * Ordem importa: o trailer "koly" é checado ANTES das assinaturas de fluxo comprimido,
 * porque um DMG UDBZ começa com um bloco bzip2 ("BZh").
 */
export async function detectFormat(path: string): Promise<ArtifactFormatInfo> {
  const stats = await stat(path);

  if (stats.isDirectory()) {
    if (
      (await pathExists(join(path, "Contents", "PkgInfo"))) ||
      (await pathExists(join(path, "Contents", "Archive.pax.gz"))) ||
      (await pathExists(join(path, "Contents", "Archive.bom")))
    ) {
      return { format: "pkg-bundle", detail: "pacote no formato bundle" };
    }
    return { format: "unknown", detail: "diretório sem formato de pacote reconhecido" };
  }

  const handle = await open(path, "r");
  try {
    const head = new Uint8Array(HEAD_BYTES);
    const headRead = await handle.read(head, 0, HEAD_BYTES, 0);
    if (headRead.bytesRead >= 4) {
      const magic = String.fromCharCode(head[0] ?? 1, head[1] ?? 0, head[2] ?? 0, head[3] ?? 0);
      if (magic === "xar!") return { format: "pkg-flat", detail: "pacote flat (XAR)" };
      if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) return archive("zip", "arquivo ZIP");
      if (startsWith(head, SEVEN_ZIP_MAGIC)) return archive("7z", "arquivo 7-Zip");
    }

    if (stats.size >= 512) {
      const tail = new Uint8Array(512);
      const tailRead = await handle.read(tail, 0, 512, stats.size - 512);
      if (tailRead.bytesRead >= 4) {
        const trailer = String.fromCharCode(tail[0] ?? 1, tail[1] ?? 0, tail[2] ?? 0, tail[3] ?? 0);
        if (trailer === "koly") return { format: "dmg", detail: "imagem de disco UDIF" };
        if (trailer === "encr") return { format: "dmg-encrypted", detail: "imagem de disco criptografada" };
      }
    }

    if (startsWith(head, [0x1f, 0x8b])) return archive("tar-gzip", "arquivo tar.gz");
    if (startsWith(head, [0x42, 0x5a, 0x68])) return archive("tar-bzip2", "arquivo tar.bz2");
    if (startsWith(head, XZ_MAGIC)) return archive("tar-xz", "arquivo tar.xz");
    if (headRead.bytesRead >= 262 && startsWith(head, [0x75, 0x73, 0x74, 0x61, 0x72], 257)) {
      return archive("tar", "arquivo tar");
    }

    return { format: "unknown", detail: "formato não reconhecido" };
  } finally {
    await handle.close();
  }
}

export function isInstallableFormat(format: ArtifactFormat): boolean {
  return format === "dmg" || format === "pkg-flat" || format === "pkg-bundle" || format === "archive";
}
