import { existsSync, readFileSync } from "node:fs";

const rubricCache = new Map<string, Map<string, string>>();

/**
 * Parses `data/rubric.md` into a map of lowercase question IDs ("q1", "q2", ...)
 * to their full 0-4 scoring criteria text.
 */
export function loadRubricMap(path = "data/rubric.md"): Map<string, string> {
  const cached = rubricCache.get(path);
  if (cached) return cached;

  const map = new Map<string, string>();
  if (!existsSync(path)) {
    return map;
  }

  const content = readFileSync(path, "utf8");
  const lines = content.split(/\r?\n/);

  let currentId: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (currentId && buffer.length > 0) {
      const text = buffer.join("\n").trim();
      if (text.length > 0) {
        map.set(currentId, text);
      }
    }
    buffer = [];
  };

  for (const line of lines) {
    const headerMatch = line.match(/^##\s+(Q\d+)\b/i);
    if (headerMatch) {
      flush();
      currentId = headerMatch[1].toLowerCase();
      continue;
    }
    if (currentId !== null) {
      buffer.push(line);
    }
  }
  flush();

  rubricCache.set(path, map);
  return map;
}

export function getQuestionRubric(questionId: string, path = "data/rubric.md"): string | null {
  const map = loadRubricMap(path);
  return map.get(questionId.toLowerCase()) ?? null;
}

export function clearRubricCache(): void {
  rubricCache.clear();
}
