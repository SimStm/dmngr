import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SecurityError } from "../../src/core/errors.ts";
import { isSafeArchiveEntry, withExtractedArchive } from "../../src/core/install/archive.ts";
import { cleanupDir, createAppBundle, envFor, readJson, runCli, runCommand, tempRoot } from "../helpers/fixtures.ts";

setDefaultTimeout(60_000);

describe("isSafeArchiveEntry", () => {
  test("aceita caminhos relativos normais", () => {
    for (const entry of [
      "Foo.app/",
      "Foo.app/Contents/Info.plist",
      "./Foo.app/Contents/MacOS/Foo",
      "dir/Foo..bar.app/",
      "Foo.app/Contents/Frameworks/X.framework/Versions/Current",
    ]) {
      expect(isSafeArchiveEntry(entry)).toBe(true);
    }
  });

  test("rejeita caminhos absolutos e com '..'", () => {
    for (const entry of ["/etc/passwd", "../evil", "Foo.app/../../evil", "a/..", "..", "a\\..\\..\\evil", ""]) {
      expect(isSafeArchiveEntry(entry)).toBe(false);
    }
  });
});

describe("instalação a partir de arquivos compactados", () => {
  let root: string;
  let appParent: string;

  beforeAll(async () => {
    root = await tempRoot("dmngr-archive");
    appParent = join(root, "src");
    await createAppBundle(appParent, { name: "Zipado", bundleId: "com.dmngr.zipado", shortVersion: "1.2.3" });
  });

  afterAll(async () => {
    await cleanupDir(root);
  });

  async function build(kind: "zip" | "7z" | "tgz" | "tbz" | "txz"): Promise<string> {
    const out = join(root, `Zipado-macOS.${kind}`);
    const cmd =
      kind === "zip"
        ? ["ditto", "-c", "-k", "--keepParent", join(appParent, "Zipado.app"), out]
        : kind === "7z"
          ? ["/usr/bin/tar", "--format", "7zip", "-cf", out, "-C", appParent, "Zipado.app"]
          : ["/usr/bin/tar", kind === "tgz" ? "-czf" : kind === "tbz" ? "-cjf" : "-cJf", out, "-C", appParent, "Zipado.app"];
    const result = await runCommand(cmd);
    if (result.code !== 0) throw new Error(result.stderr);
    return out;
  }

  for (const kind of ["zip", "7z", "tgz", "tbz", "txz"] as const) {
    test(`instala o .app de um .${kind}`, async () => {
      const archive = await build(kind);
      const stateDir = join(root, `state-${kind}`);
      const dest = join(root, `dest-${kind}`);
      await mkdir(dest, { recursive: true });
      const result = await runCli(
        ["install", archive, "--destination", dest, "--allow-unverified", "--yes", "--json"],
        envFor(stateDir),
      );
      expect(result.code).toBe(0);
      expect(await Bun.file(join(dest, "Zipado.app", "Contents", "Info.plist")).exists()).toBe(true);
      const registry = (await readJson(join(stateDir, "registry.json"))) as {
        items: { bundleId: string; artifactType: string; installedVersion: string }[];
      };
      expect(registry.items[0]).toMatchObject({
        bundleId: "com.dmngr.zipado",
        artifactType: "archive",
        installedVersion: "1.2.3",
      });
      // nenhum diretório de extração sobra no estado
      expect((await readdir(join(stateDir, "tmp"))).filter((name) => name.startsWith("extract-"))).toEqual([]);
    });
  }

  test("compactado sem .app falha com código 6 e limpa a extração", async () => {
    const emptyDir = join(root, "vazio");
    await mkdir(emptyDir, { recursive: true });
    await writeFile(join(emptyDir, "LEIAME.txt"), "nada aqui");
    const archive = join(root, "vazio.zip");
    await runCommand(["ditto", "-c", "-k", emptyDir, archive]);
    const stateDir = join(root, "state-vazio");
    const result = await runCli(["install", archive, "--destination", join(root, "dest-vazio"), "--yes"], envFor(stateDir));
    expect(result.code).toBe(6);
    expect((await readdir(join(stateDir, "tmp"))).filter((name) => name.startsWith("extract-"))).toEqual([]);
  });

  test("entrada com '..' é recusada antes de extrair", async () => {
    const work = join(root, "evil");
    await mkdir(join(work, "a"), { recursive: true });
    await writeFile(join(work, "evil.txt"), "x");
    const archive = join(root, "evil.tar");
    // -s reescreve o nome gravado; -P mantém o '..' no arquivo
    const built = await runCommand(["/usr/bin/tar", "-cPf", archive, "-C", work, "-s", ",^evil.txt$,../evil.txt,", "evil.txt"]);
    expect(built.code).toBe(0);
    let extracted = false;
    await expect(
      withExtractedArchive(archive, "tar", async () => {
        extracted = true;
      }),
    ).rejects.toBeInstanceOf(SecurityError);
    expect(extracted).toBe(false);
    expect(await Bun.file(join(root, "evil.txt")).exists()).toBe(false);
  });
});
