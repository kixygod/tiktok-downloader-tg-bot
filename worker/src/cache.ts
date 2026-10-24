import { copyFileSync, renameSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";

export function publishCachedVideo(sourcePath: string, cachePath: string): void {
  const temporaryPath = `${cachePath}.${randomUUID()}.tmp`;
  try {
    copyFileSync(sourcePath, temporaryPath);
    renameSync(temporaryPath, cachePath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}
