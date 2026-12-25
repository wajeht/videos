import path from "node:path";

export const ffmpegExecutable = "ffmpeg";
export const ffprobeExecutable = "ffprobe";

const errorTailCharacters = 8_000;

/** Runs a media tool, streams its output to `onOutput`, and rejects with its error output. */
export async function runExecutable(
  command: [executable: string, ...arguments_: string[]],
  options: { timeoutMilliseconds?: number; onOutput?: (chunk: string) => Promise<void> } = {},
): Promise<void> {
  await using subprocess = Bun.spawn(command, {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: options.timeoutMilliseconds,
  });
  const errorOutput = readTail(subprocess.stderr);
  for await (const chunk of subprocess.stdout.pipeThrough(new TextDecoderStream())) {
    await options.onOutput?.(chunk);
  }
  if ((await subprocess.exited) === 0) return;
  const name = path.basename(command[0]);
  const reason = subprocess.signalCode
    ? `was stopped by ${subprocess.signalCode}`
    : `exited with code ${subprocess.exitCode}`;
  throw new Error((await errorOutput).trim() || `${name} ${reason}`);
}

async function readTail(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  let tail = "";
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    tail = `${tail}${chunk}`.slice(-errorTailCharacters);
  }
  return tail;
}
