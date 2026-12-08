import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { classify } from "../src/triage.mjs";
import { build } from "../scripts/build-workflow.mjs";
const get=path=>readFile(new URL(path,import.meta.url),"utf8");
const fixture=JSON.parse(await get("../samples/inbox.json"));
const expected=[["P1","client_issue"],["P2","partner_request"],["P2","faq_candidate"],["P2","faq_candidate"],["P3","newsletter"],["P3","fyi"],["P3","unknown"]];
test("known scenarios match triage ladder and find repeat topics",()=>{
 const decisions=classify(fixture);
 assert.deepEqual(decisions.map(x=>[x.priority,x.category]),expected);
 assert.equal(decisions[2].faq_occurrences,2);
 assert.equal(decisions[3].faq_occurrences,2);
 assert.ok(decisions.every(x=>x.review_required&&!x.archive_recommended));
});
test("records contain no raw subject, body or mail address",()=>{
 const result=JSON.stringify(classify([{id:"print-safe",subject:"SECRET SUBJECT",body:"SECRET BODY example@example.invalid"}]));
 assert.doesNotMatch(result,/SECRET|example@example/);
});
test("rejects malformed, oversized and duplicate input",()=>{
 for(const bad of [null, [], [null], Array(201).fill(fixture[0]), [fixture[0], fixture[0]], [{id:"../../x",subject:"bad"}]])assert.throws(()=>classify(bad));
});
test("workflow is generated from source, inert, and returns identical decisions", async()=>{
 const file=await get("../n8n/integration-desk-demo.json");
 assert.equal(file,await build());
 const w=JSON.parse(file);
 assert.equal(w.active,false);
 assert.ok(w.nodes.every(n=>!n.credentials&&/\.(manualTrigger|code)$/.test(n.type)));
 const [mock, triage]=w.nodes.slice(1).map(n=>n.parameters.jsCode);
 const messages=vm.runInNewContext(`(() => {${mock}})()`,{},{timeout:1000});
 const result=vm.runInNewContext(`(() => {${triage}})()`,{$input:{all:()=>messages}},{timeout:1000});
 assert.deepEqual(JSON.parse(JSON.stringify(result.map(x=>x.json))),classify(fixture));
 assert.deepEqual(JSON.parse(JSON.stringify(result.map(x=>x.pairedItem.item))),fixture.map((_,i)=>i));
});
