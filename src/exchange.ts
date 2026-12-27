import type { Patch, Project } from "./protocol.js";

const documentBytes = 64 * 1024 * 1024;

// Count UTF-8 without allocating another large buffer for a near-limit project.
// The initial length already counts two units for any supplementary character.
function fits(text: string, limit: number): boolean {
  let bytes = text.length;
  if (bytes > limit) return false;
  if (bytes <= limit / 3) return true;
  for (let i = 0; i < text.length; i++) {
    const value = text.codePointAt(i)!;
    if (value > 0x7f) bytes += value < 0x800 ? 1 : 2;
    if (value > 0xffff) i++;
    if (bytes > limit) return false;
  }
  return true;
}

// Only call after validating the project or the complete set of edits.
// A caller can ask for a smaller budget. It cannot raise the import limit.
export function serializeDocument(value: Patch | Project, budget = documentBytes): string {
  const limit = Math.min(budget, documentBytes);
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error("Invalid document size limit.");
  let text = JSON.stringify(value, null, 2) + "\n";
  if (fits(text, limit)) return text;
  text = JSON.stringify(value) + "\n";
  if (fits(text, limit)) return text;
  throw new Error("Document is too large for the UTF-8 file size limit. Review a smaller group of messages.");
}
