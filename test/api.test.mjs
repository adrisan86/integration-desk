import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createTriageServer } from "../src/api.mjs";
import { classify } from "../src/triage.mjs";

const server = createTriageServer();
let base;
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => new Promise(resolve => server.close(resolve)));

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const post = (body, type = "application/json") => fetch(base + "/v1/triage", {
  method: "POST",
  headers: { "Content-Type": type },
  body
});

async function expectProblem(response, status, code, row) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("content-type"), "application/problem+json");
  const problem = await response.json();
  assert.equal(problem.status, status);
  assert.equal(problem.code, code);
  assert.equal(problem.row, row);
  assert.doesNotMatch(JSON.stringify(problem), /PRIVATE/);
}

test("HTTP, CLI and the n8n code node agree on every sample batch", async () => {
  const script = fileURLToPath(new URL("../scripts/triage.mjs", import.meta.url));
  const workflow = JSON.parse(await read("../n8n/integration-desk-demo.json"));
  const code = workflow.nodes[2].parameters.jsCode;
  for (const sample of ["inbox", "rate-limits", "status-updates"]) {
    const file = new URL("../samples/" + sample + ".json", import.meta.url);
    const expected = JSON.parse(execFileSync(process.execPath, [script, fileURLToPath(file)]));
    const body = await readFile(file);
    const messages = JSON.parse(body).map(json => ({ json }));
    const nodes = runInNewContext("(() => {" + code + "})()", {
      $input: { all: () => messages }
    }, { timeout: 1000 });
    assert.deepEqual(JSON.parse(JSON.stringify(nodes.map(n => n.json))), expected);
    const response = await post(body, "application/json; charset=utf-8");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), expected);
  }
});

test("served contract matches the repository and its example is executable", async () => {
  const contract = await (await fetch(base + "/openapi.json")).json();
  assert.deepEqual(contract, JSON.parse(await read("../openapi.json")));
  assert.equal(contract.info.version, JSON.parse(await read("../package.json")).version);
  const example = contract.paths["/v1/triage"].post.requestBody.content["application/json"].example;
  const results = await (await post(JSON.stringify(example))).json();
  assert.deepEqual(results.map(x => [x.id, x.category, x.faq_occurrences]), [
    ["demo-202", "client_issue", 2], ["demo-203", "faq_candidate", 2]
  ]);
  const schema = contract.components.schemas.Decision;
  for (const result of results) {
    assert.deepEqual(Object.keys(result).sort(), [...schema.required].sort());
    for (const [key, rule] of Object.entries(schema.properties)) {
      if (rule.enum) assert.ok(rule.enum.includes(result[key]));
      if ("const" in rule) assert.equal(result[key], rule.const);
    }
  }
});

test("invalid batches fail atomically without echoing IDs, subjects or bodies", async () => {
  const message = { id: "PRIVATE", subject: "PRIVATE TEXT", body: "PRIVATE BODY" };
  for (const [row, code] of [
    [null, "INVALID_ROW"],
    [message, "DUPLICATE_ID"],
    [{ ...message, id: "?" }, "INVALID_ID"],
    [{ ...message, id: "unique", body: null }, "INVALID_TEXT"],
    [{ ...message, id: "unique", body: "a".repeat(10001) }, "TEXT_TOO_LONG"]
  ]) {
    await expectProblem(await post(JSON.stringify([message, row])), 422, code, 2);
  }
  await expectProblem(await post("[]"), 422, "INVALID_BATCH");
});

test("invalid UTF-8, malformed JSON, unsupported media and oversized bodies are distinct", async () => {
  await expectProblem(await post('"PRIVATE'), 400, "INVALID_JSON");
  await expectProblem(await post(Buffer.from([0x22, 0xff, 0x22])), 400, "INVALID_JSON");
  await expectProblem(await post("[]", "text/plain"), 415, "UNSUPPORTED_MEDIA_TYPE");
  await expectProblem(await post("é".repeat(131073)), 413, "BODY_TOO_LARGE");
});

test("unsupported methods advertise the allowed method and unknown paths return 404", async () => {
  const wrong = await fetch(base + "/v1/triage");
  assert.equal(wrong.headers.get("allow"), "POST");
  await expectProblem(wrong, 405, "METHOD_NOT_ALLOWED");
  await expectProblem(await fetch(base + "/missing"), 404, "NOT_FOUND");
});

test("batch and Unicode limits are inclusive", async () => {
  const rows = Array.from({ length: 200 }, (_, id) => ({ id: String(id), subject: "Hello" }));
  rows[0].subject = "🌐".repeat(10000);
  const response = await post(JSON.stringify(rows));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).length, 200);
  rows.push({ id: "extra", subject: "" });
  await expectProblem(await post(JSON.stringify(rows)), 422, "INVALID_BATCH");
});

test("distinguish production outage, throttling and documentation questions", async () => {
  const rows = JSON.parse(await read("../samples/rate-limits.json"));
  const results = classify(rows);
  assert.deepEqual(results.map(x => [x.priority, x.category, x.faq_occurrences]), [
    ["P1", "client_issue", 0], ["P2", "client_issue", 2], ["P2", "faq_candidate", 2]
  ]);
  assert.match(results[1].draft, /Retry-After/);
  assert.equal(classify([rows[1]])[0].faq_occurrences, 1);
});

test("negation, resolution and unrelated sandbox failures do not escalate to P1", async () => {
  const rows = JSON.parse(await read("../samples/status-updates.json"));
  const results = classify(rows);
  assert.deepEqual(results.map(x => [x.priority, x.category]), [
    ["P3", "fyi"], ["P3", "fyi"], ["P2", "client_issue"],
    ["P1", "client_issue"], ["P1", "client_issue"], ["P1", "client_issue"],
    ["P2", "client_issue"]
  ]);
  assert.ok(results.every(x => x.review_required && !x.archive_recommended));
});
