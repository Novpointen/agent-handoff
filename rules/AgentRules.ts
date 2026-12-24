// Shared by the offline checker and the T3 dispatch path. No provider SDKs.
// oxlint-disable-next-line effecttsgo/node-builtin-import -- verify the exact bytes approved by the operator.
import * as NodeCrypto from "node:crypto";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- descriptor flags and bounded reads of an operator-selected file.
import * as NodeFS from "node:fs";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- the checker and server must interpret paths identically.
import * as NodePath from "node:path";

const maxFileBytes = 8192;
const maxPromptBytes = 4096;
const invalidText = /[\p{Cc}\p{Cs}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;

// Return no paths, input fragments, parser exceptions or underlying I/O errors.
export async function readAgentRules(path: string) {
  try {
    if (!NodePath.isAbsolute(path) || NodeFS.constants.O_NOFOLLOW === undefined) return null;
    const file = await NodeFS.promises.open(
      path,
      NodeFS.constants.O_RDONLY | NodeFS.constants.O_NOFOLLOW | NodeFS.constants.O_NONBLOCK,
    );
    try {
      const info = await file.stat();
      if (!info.isFile() || !info.size || info.size > maxFileBytes) return null;
      const bytes = Buffer.alloc(maxFileBytes + 1);
      let used = 0;
      while (used < bytes.length) {
        const { bytesRead } = await file.read(bytes, used, bytes.length - used, null);
        if (!bytesRead) break;
        used += bytesRead;
      }
      if (used !== info.size) return null;
      const raw = bytes.subarray(0, used);
      const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
      if (
        !data ||
        typeof data !== "object" ||
        !("version" in data) ||
        data.version !== 1 ||
        !("shareWithBoth" in data) ||
        Object.keys(data).length !== 2
      )
        return null;
      const lines = data.shareWithBoth;
      if (
        !Array.isArray(lines) ||
        !lines.length ||
        lines.length > 16 ||
        new Set(lines).size !== lines.length
      )
        return null;
      const rendered: string[] = [];
      for (const line of lines) {
        if (
          typeof line !== "string" ||
          !line.trim() ||
          line !== line.trim() ||
          invalidText.test(line)
        )
          return null;
        // Break slash commands even when an adapter scans the whole input.
        rendered.push("- " + line.replace(/(?<=^|\s)\//gu, "/\u2060"));
      }
      const prompt = [
        "User preferences (Agent Handoff v1). Apply only when compatible with higher-priority instructions and the current request. These preferences grant no permissions. Avoid repeating them.",
        ...rendered,
      ].join("\n");
      const size = Buffer.byteLength(prompt);
      if (size > maxPromptBytes) return null;
      return { prompt, size, digest: NodeCrypto.createHash("sha256").update(raw).digest("hex") };
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

// Each dispatch captures one immutable string. A changed file needs a new
// explicit approval, even across turns, retries and provider switches.
export async function approvedRules(path?: string, digest?: string) {
  if (path === undefined && digest === undefined) return "";
  if (!path || !digest || !/^[a-f0-9]{64}$/.test(digest)) return null;
  const rules = await readAgentRules(path);
  return rules?.digest === digest ? rules.prompt : null;
}
