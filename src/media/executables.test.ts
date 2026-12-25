import { describe, expect, it } from "bun:test";

import { runExecutable } from "./executables.js";

describe("runExecutable", () => {
  it("streams output before the process exits", async () => {
    let output = "";
    await runExecutable(["sh", "-c", "echo first; echo second"], {
      onOutput: async (chunk) => {
        output += chunk;
      },
    });
    expect(output).toBe("first\nsecond\n");
  });

  it("rejects with the error output", async () => {
    await expect(runExecutable(["sh", "-c", "echo broken >&2; exit 3"])).rejects.toThrow("broken");
    await expect(runExecutable(["sh", "-c", "exit 3"])).rejects.toThrow("sh exited with code 3");
  });

  it("stops a process that exceeds its timeout", async () => {
    await expect(runExecutable(["sleep", "30"], { timeoutMilliseconds: 50 })).rejects.toThrow(
      "sleep was stopped by SIGTERM",
    );
  });

  it("stops the process when the output handler fails", async () => {
    await expect(
      runExecutable(["sh", "-c", "echo ready; exec sleep 30"], {
        onOutput: () => Promise.reject(new Error("write failed")),
      }),
    ).rejects.toThrow("write failed");
  });

  it("rejects when the executable is missing", async () => {
    await expect(runExecutable(["missing-media-tool"])).rejects.toThrow();
  });
});
