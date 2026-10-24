import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { publishCachedVideo } from "../cache";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    copyFileSync: vi.fn(actual.copyFileSync),
    renameSync: vi.fn(actual.renameSync),
  };
});

describe("video cache publication", () => {
  let dir: string;
  let source: string;
  let cache: string;

  beforeEach(async () => {
    const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
    vi.mocked(copyFileSync).mockReset().mockImplementation(actual.copyFileSync);
    vi.mocked(renameSync).mockReset().mockImplementation(actual.renameSync);
    dir = mkdtempSync(join(tmpdir(), "tiktok-video-cache-"));
    source = join(dir, "source.mp4");
    cache = join(dir, "cached.mp4");
    writeFileSync(source, "complete-video");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("publishes a complete video on the real filesystem without leftovers", () => {
    publishCachedVideo(source, cache);

    expect(readFileSync(cache, "utf8")).toBe("complete-video");
    expect(readFileSync(source, "utf8")).toBe("complete-video");
    expect(readdirSync(dir).sort()).toEqual(["cached.mp4", "source.mp4"]);
  });

  it("does not expose a partially copied video and cleans up after copy failure", () => {
    // Fault injection checks the publication guarantee, not Node's ENOSPC cleanup semantics.
    const failure = new Error("synthetic interrupted copy");
    vi.mocked(copyFileSync).mockImplementationOnce((_source, destination) => {
      writeFileSync(destination, "partial");
      expect(existsSync(cache)).toBe(false);
      expect(dirname(String(destination))).toBe(dirname(cache));
      throw failure;
    });

    expect(() => publishCachedVideo(source, cache)).toThrow(failure);

    expect(existsSync(cache)).toBe(false);
    expect(readdirSync(dir)).toEqual(["source.mp4"]);
  });

  it("preserves an existing valid cache when replacement copy fails", () => {
    writeFileSync(cache, "old-valid-video");
    vi.mocked(copyFileSync).mockImplementationOnce((_source, destination) => {
      writeFileSync(destination, "partial");
      throw new Error("synthetic interrupted copy");
    });

    expect(() => publishCachedVideo(source, cache)).toThrow("synthetic interrupted copy");

    expect(readFileSync(cache, "utf8")).toBe("old-valid-video");
    expect(readdirSync(dir).sort()).toEqual(["cached.mp4", "source.mp4"]);
  });

  it("keeps the old video readable until a complete replacement is atomically renamed", () => {
    writeFileSync(cache, "old-valid-video");
    vi.mocked(copyFileSync).mockImplementationOnce((_source, destination) => {
      writeFileSync(destination, "replacement-video");
      expect(readFileSync(cache, "utf8")).toBe("old-valid-video");
    });

    publishCachedVideo(source, cache);

    expect(readFileSync(cache, "utf8")).toBe("replacement-video");
    expect(renameSync).toHaveBeenCalledWith(expect.any(String), cache);
    expect(readdirSync(dir).sort()).toEqual(["cached.mp4", "source.mp4"]);
  });

  it("cleans up the temporary file and preserves the old cache if rename fails", () => {
    writeFileSync(cache, "old-valid-video");
    vi.mocked(renameSync).mockImplementationOnce(() => { throw new Error("synthetic rename failure"); });

    expect(() => publishCachedVideo(source, cache)).toThrow("synthetic rename failure");

    expect(readFileSync(cache, "utf8")).toBe("old-valid-video");
    expect(readdirSync(dir).sort()).toEqual(["cached.mp4", "source.mp4"]);
  });

  it("uses distinct sibling temporary files for repeated publications", () => {
    publishCachedVideo(source, cache);
    publishCachedVideo(source, cache);

    const destinations = vi.mocked(copyFileSync).mock.calls.map(([, destination]) => String(destination));
    expect(new Set(destinations).size).toBe(2);
    expect(destinations.every(destination => dirname(destination) === dir && destination !== cache)).toBe(true);
  });

  it("preserves an old cache when the source is missing", () => {
    writeFileSync(cache, "old-valid-video");

    expect(() => publishCachedVideo(join(dir, "missing.mp4"), cache)).toThrow();

    expect(readFileSync(cache, "utf8")).toBe("old-valid-video");
    expect(readdirSync(dir).sort()).toEqual(["cached.mp4", "source.mp4"]);
  });

  it.runIf(process.platform === "linux")("preserves the old cache on a real EFBIG copy failure", () => {
    writeFileSync(source, Buffer.alloc(8192));
    writeFileSync(cache, "old-valid-video");
    const child = spawnSync("/bin/sh", [
      "-c", 'ulimit -f 1; exec "$@"', "cache-test",
      process.execPath, "--import", "tsx", "-e",
      `try {
        require(process.argv[3]).publishCachedVideo(process.argv[1], process.argv[2]);
        process.exitCode = 1;
      } catch (error) {
        if (error.code !== "EFBIG") throw error;
        console.log(error.code);
      }`,
      source, cache, join(__dirname, "..", "cache.ts"),
    ], {
      encoding: "utf8",
      env: { ...process.env, TSX_DISABLE_CACHE: "1" },
      timeout: 10000,
    });

    expect(child.error).toBeUndefined();
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout.trim()).toBe("EFBIG");
    expect(readFileSync(cache, "utf8")).toBe("old-valid-video");
    expect(readdirSync(dir).sort()).toEqual(["cached.mp4", "source.mp4"]);
  });
});
