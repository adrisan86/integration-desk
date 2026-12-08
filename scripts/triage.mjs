import { readFile } from "node:fs/promises";
import { classify } from "../src/triage.mjs";
const input = process.argv[2] ?? new URL("../samples/inbox.json", import.meta.url);
try {
  const messages = JSON.parse(await readFile(input, "utf8"));
  const decisions = classify(messages);
  process.stdout.write(JSON.stringify(decisions, null, 2) + "\n");
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid JSON input" : error.message);
  process.exitCode = 1;
}
