import { copyFileSync, linkSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { extname, join } from "node:path";

export function publishCachedVideo(sourcePath: string, cachePath: string): void {
  const temporaryPath = `${cachePath}.${randomUUID()}.tmp`;
  try {
    copyFileSync(sourcePath, temporaryPath);
    renameSync(temporaryPath, cachePath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}

export function publishCachedAlbum(imagePaths: string[], cacheDir: string): void {
  const stagingDir = `${cacheDir}.${randomUUID()}.tmp`;
  mkdirSync(stagingDir);
  try {
    for (const [index, imagePath] of imagePaths.entries()) {
      copyFileSync(imagePath, join(stagingDir, `${index}.jpg`));
    }
    writeFileSync(
      join(stagingDir, "manifest.json"),
      JSON.stringify({ type: "images", count: imagePaths.length }),
    );
    // The caller only replaces a stale or incomplete album under the URL lock.
    rmSync(cacheDir, { recursive: true, force: true });
    renameSync(stagingDir, cacheDir);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
}

// Job and cache directories share a volume. Hard links keep uploads readable
// even when cache cleanup unlinks the original names.
export function pinCachedFiles(paths: string[], jobDir: string): string[] | null {
  const pinned: string[] = [];
  try {
    for (const [index, path] of paths.entries()) {
      const target = join(jobDir, `cached-${index}${extname(path)}`);
      linkSync(path, target);
      pinned.push(target);
    }
    return pinned;
  } catch (error) {
    for (const path of pinned) rmSync(path, { force: true });
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
