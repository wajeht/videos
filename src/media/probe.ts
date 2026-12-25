import path from "node:path";

import { z } from "zod";

import { ffprobeExecutable, runExecutable } from "./executables.js";

export const videoExtensions = new Set([
  ".mp4",
  ".m4v",
  ".mkv",
  ".webm",
  ".mov",
  ".avi",
  ".mpeg",
  ".mpg",
]);

const probeStreamSchema = z.object({
  codec_type: z.string().optional(),
  codec_name: z.string().optional(),
  duration: z.string().optional(),
});

const probeOutputSchema = z.object({
  streams: z.array(probeStreamSchema).optional(),
  format: z
    .object({
      duration: z.string().optional(),
      format_name: z.string().optional(),
      size: z.string().optional(),
    })
    .optional(),
});

export interface VideoProbe {
  durationSeconds: number;
  sizeBytes: number;
  container: string;
  videoCodec: string;
  audioCodec: string | null;
  browserCompatible: boolean;
}

function isBrowserCompatible(
  container: string,
  videoCodec: string,
  audioCodec: string | null,
): boolean {
  const mp4Container = ["mp4", "m4v", "mov"].includes(container);
  const mp4Codecs =
    videoCodec === "h264" && (audioCodec === null || ["aac", "mp3"].includes(audioCodec));
  const webmContainer = container === "webm";
  const webmCodecs =
    ["vp8", "vp9", "av1"].includes(videoCodec) &&
    (audioCodec === null || ["opus", "vorbis"].includes(audioCodec));
  return (mp4Container && mp4Codecs) || (webmContainer && webmCodecs);
}

export async function probeVideo(filename: string): Promise<VideoProbe> {
  let stdout = "";
  await runExecutable(
    [ffprobeExecutable, "-v", "error", "-show_format", "-show_streams", "-of", "json", filename],
    {
      timeoutMilliseconds: 30_000,
      onOutput: async (chunk) => {
        stdout += chunk;
      },
    },
  );
  const output = probeOutputSchema.parse(JSON.parse(stdout));
  const videoStream = output.streams?.find((stream) => stream.codec_type === "video");
  const audioStream = output.streams?.find((stream) => stream.codec_type === "audio");
  const durationSeconds = Number(output.format?.duration ?? videoStream?.duration);
  const sizeBytes = Number(output.format?.size);
  const videoCodec = videoStream?.codec_name;
  const audioCodec = audioStream?.codec_name ?? null;
  const container = path.extname(filename).slice(1).toLowerCase();

  if (
    !videoCodec ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    !Number.isFinite(sizeBytes)
  ) {
    throw new Error("FFprobe did not return a valid video stream, duration, and size");
  }

  return {
    durationSeconds,
    sizeBytes,
    container,
    videoCodec,
    audioCodec,
    browserCompatible: isBrowserCompatible(container, videoCodec, audioCodec),
  };
}
