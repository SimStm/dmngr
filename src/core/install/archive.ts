import { rm } from "node:fs/promises";
import { basename } from "node:path";
import { registerCleanup } from "../cleanup.ts";
import { InstallError, SecurityError } from "../errors.ts";
import type { ArchiveKind } from "../input/format.ts";
import { ui } from "../output.ts";
import { createTempDir } from "../paths.ts";
import { run } from "../process.ts";

/** bsdtar (libarchive) do sistema: lê zip, 7z, tar e tar comprimido (gz/bz2/xz). */
const BSDTAR = "/usr/bin/tar";
const LIST_TIMEOUT_MS = 120_000;
const EXTRACT_TIMEOUT_MS = 600_000;

/**
 * Lista as entradas, valida cada caminho, extrai num diretório temporário privado e
 * garante a remoção desse diretório em qualquer saída (inclusive sinais).
 */
export async function withExtractedArchive<T>(
  archivePath: string,
  kind: ArchiveKind,
  fn: (root: string) => Promise<T>,
): Promise<T> {
  const entries = await listArchiveEntries(archivePath);
  if (entries.length === 0) {
    throw new InstallError(`o arquivo compactado está vazio: ${basename(archivePath)}`);
  }
  const unsafe = entries.filter((entry) => !isSafeArchiveEntry(entry));
  if (unsafe.length > 0) {
    throw new SecurityError(`o arquivo compactado contém caminhos inseguros: ${basename(archivePath)}`, {
      hint: "entradas com caminho absoluto ou com '..' poderiam escrever fora do diretório de extração",
      details: { entries: unsafe.slice(0, 10) },
    });
  }

  const root = await createTempDir("extract");
  const unregister = registerCleanup(async () => {
    await rm(root, { recursive: true, force: true });
  });
  try {
    ui.info(`extraindo ${basename(archivePath)}`);
    await extractArchive(archivePath, kind, root);
    return await fn(root);
  } finally {
    unregister();
    await rm(root, { recursive: true, force: true }).catch(() => {
      ui.warn(`não foi possível remover o diretório temporário ${root}`);
    });
  }
}

export async function listArchiveEntries(archivePath: string): Promise<string[]> {
  const result = await run([BSDTAR, "-tf", archivePath], { timeoutMs: LIST_TIMEOUT_MS });
  if (result.code !== 0) {
    throw new InstallError(`não foi possível ler o arquivo compactado: ${basename(archivePath)}`, {
      hint: "o arquivo pode estar corrompido, protegido por senha ou num formato não suportado",
      details: tail(result.stderr || result.stdout),
    });
  }
  return result.stdout.split("\n").filter((line) => line.length > 0);
}

async function extractArchive(archivePath: string, kind: ArchiveKind, target: string): Promise<void> {
  // ZIP vai pelo ditto (mesmo extrator do Finder/Sparkle): preserva symlinks de frameworks e
  // metadados AppleDouble dos quais a assinatura de alguns apps depende.
  const command =
    kind === "zip"
      ? ["ditto", "-x", "-k", archivePath, target]
      : [BSDTAR, "-x", "-f", archivePath, "-C", target, "--no-same-owner"];
  const result = await run(command, { timeoutMs: EXTRACT_TIMEOUT_MS });
  if (result.code !== 0) {
    throw new InstallError(`não foi possível extrair ${basename(archivePath)}`, {
      details: { command: command[0], exitCode: result.code, output: tail(result.stderr || result.stdout) },
    });
  }
}

/**
 * Uma entrada é segura quando, extraída relativa ao diretório de destino, não pode
 * escrever fora dele. Recebe o nome exatamente como `tar -tf` o lista.
 */
export function isSafeArchiveEntry(entry: string): boolean {
  if (entry.length === 0 || entry.startsWith("/") || entry.startsWith("\\")) return false;
  // Barra invertida conta como separador: ZIPs criados no Windows podem trazê-la.
  const components = entry.split(/[\\/]+/);
  return !components.some((component) => component === "..");
}

function tail(text: string): string {
  return text.trim().split("\n").slice(-6).join("\n");
}
