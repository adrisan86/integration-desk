import { readFileSync } from "node:fs";
import { createServer, STATUS_CODES } from "node:http";
import { classify, ValidationError } from "./triage.mjs";

const contract = JSON.parse(readFileSync(new URL("../openapi.json", import.meta.url), "utf8"));
const maxBytes = 256 * 1024;

function send(res, status, value) {
  res.writeHead(status, {
    "Content-Type": status === 200 ? "application/json" : "application/problem+json",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(value));
}

function problem(res, status, code, detail, row) {
  send(res, status, { type: "about:blank", title: STATUS_CODES[status], status, code, detail, row });
}

export function createTriageServer() {
  return createServer((req, res) => {
    const path = req.url.split("?")[0];
    const method = path === "/v1/triage" ? "POST" : path === "/openapi.json" ? "GET" : null;
    if (!method) return problem(res, 404, "NOT_FOUND", "Unknown path");
    if (method !== req.method) {
      res.setHeader("Allow", method);
      return problem(res, 405, "METHOD_NOT_ALLOWED", "Use " + method + " for this path");
    }
    if (method === "GET") return send(res, 200, contract);
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return problem(res, 415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json");
    }

    // Count bytes as they arrive, including requests without Content-Length.
    const chunks = [];
    let bytes = 0;
    req.on("error", () => res.destroy());
    req.on("data", chunk => {
      bytes += chunk.length;
      if (bytes <= maxBytes) chunks.push(chunk);
      else if (!res.writableEnded) problem(res, 413, "BODY_TOO_LARGE", "Limit is 256 KiB");
    });
    req.on("end", () => {
      if (res.writableEnded) return;
      let messages;
      try {
        const json = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
        messages = JSON.parse(json);
      } catch {
        return problem(res, 400, "INVALID_JSON", "Provide valid UTF-8 JSON");
      }
      try {
        send(res, 200, classify(messages));
      } catch (error) {
        if (error instanceof ValidationError) {
          return problem(res, 422, error.code, error.message, error.row);
        }
        problem(res, 500, "INTERNAL_ERROR", "Could not process batch");
      }
    });
  });
}
