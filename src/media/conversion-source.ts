import type { VideoRecord } from "./types.js";

export function conversionGeneration(
  video: Pick<VideoRecord, "id" | "modifiedAt" | "sizeBytes">,
): string {
  return Bun.CryptoHasher.hash(
    "sha256",
    JSON.stringify([video.id, video.modifiedAt, video.sizeBytes]),
    "hex",
  ).slice(0, 24);
}
