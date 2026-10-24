import { renameSync, rmSync } from "node:fs";
import { runProcess } from "./process";

const MAX_IMAGE_EDGE = 5000;
const TELEGRAM_MAX_SIDE_SUM = 10000;

interface ImageStream {
  codec_name?: string;
  width?: number;
  height?: number;
}

async function inspectImage(file: string): Promise<ImageStream | null> {
  const { stdout } = await runProcess(
    "ffprobe",
    [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=codec_name,width,height",
      "-of", "json",
      file,
    ],
    { timeoutMs: 10000 },
  );
  const streams = (JSON.parse(stdout) as { streams?: ImageStream[] }).streams;
  return streams?.[0] ?? null;
}

export function isTelegramPhoto(stream: ImageStream | null): boolean {
  if (stream?.codec_name !== "mjpeg") return false;
  const width = Number(stream.width);
  const height = Number(stream.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    return false;
  }
  return (
    width + height < TELEGRAM_MAX_SIDE_SUM &&
    width / height <= 20 &&
    height / width <= 20
  );
}

export async function normalizeImageForTelegram(file: string): Promise<void> {
  const stream = await inspectImage(file);
  if (isTelegramPhoto(stream)) return;
  if (!stream) throw new Error("Unable to inspect downloaded image");

  const width = Number(stream.width);
  const height = Number(stream.height);
  const scale = Math.min(
    1,
    MAX_IMAGE_EDGE / width,
    MAX_IMAGE_EDGE / height,
    (TELEGRAM_MAX_SIDE_SUM - 2) / (width + height),
  );
  const targetWidth = Math.max(2, Math.floor(width * scale / 2) * 2);
  const targetHeight = Math.max(2, Math.floor(height * scale / 2) * 2);
  const converted = `${file}.converted.jpg`;
  const filter = [
    `[0:v:0]scale=w=${targetWidth}:h=${targetHeight},setsar=1[foreground]`,
    "color=c=white:s=1x1[background]",
    "[background][foreground]scale2ref[background_scaled][foreground_scaled]",
    "[background_scaled][foreground_scaled]overlay=shortest=1:format=auto,format=yuvj420p[composited]",
    "[composited]pad=w='max(iw,ceil(ih/20/2)*2)':h='max(ih,ceil(iw/20/2)*2)':x=(ow-iw)/2:y=(oh-ih)/2:color=white,setsar=1[out]",
  ].join(";");

  try {
    await runProcess(
      "ffmpeg",
      [
        "-v", "error",
        "-nostdin",
        "-y",
        "-i", file,
        "-filter_complex", filter,
        "-map", "[out]",
        "-frames:v", "1",
        "-q:v", "3",
        "-pix_fmt", "yuvj420p",
        "-f", "image2",
        converted,
      ],
      { timeoutMs: 20000 },
    );
    const normalized = await inspectImage(converted);
    if (!isTelegramPhoto(normalized)) {
      throw new Error("Normalized image still exceeds Telegram photo limits");
    }
    renameSync(converted, file);
  } finally {
    rmSync(converted, { force: true });
  }
}
