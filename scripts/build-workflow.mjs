import { readFile,writeFile } from "node:fs/promises";
function node(id,name,type,typeVersion,x,parameters){
  return {id,name,type,typeVersion,position:[x,0],parameters};
}
export function generate(core,fixtures){
  const implementation=core.replace(/\nexport \{ classify, ValidationError \};\s*$/,"");
  const names=["Start manually","Mock inbox","Triage and audit preview"];
  const nodes=[
    node("be100000-8560-4593-9c4a-700c9a15f001",names[0],"n8n-nodes-base.manualTrigger",1,0,{}),
    node("be100000-8560-4593-9c4a-700c9a15f002",names[1],"n8n-nodes-base.code",2,260,{jsCode:"return ("+JSON.stringify(fixtures,null,2)+").map(message => ({ json: message }));"}),
    node("be100000-8560-4593-9c4a-700c9a15f003",names[2],"n8n-nodes-base.code",2,520,{jsCode:implementation+"\nreturn classify($input.all().map(item => item.json)).map((json, index) => ({ json, pairedItem: { item: index } }));"})
  ];
  return {name:"Integration Desk Demo — synthetic inbox",nodes,pinData:{},connections:{
    [names[0]]:{main:[[{node:names[1],type:"main",index:0}]]},
    [names[1]]:{main:[[{node:names[2],type:"main",index:0}]]}
  },active:false,settings:{executionOrder:"v1"}};
}
const root=new URL("../",import.meta.url);
export async function build(){
  return JSON.stringify(generate(await readFile(new URL("src/triage.mjs",root),"utf8"),
    JSON.parse(await readFile(new URL("samples/inbox.json",root),"utf8"))),null,2)+"\n";
}
if (process.argv[1] && new URL("file://"+process.argv[1]).href===import.meta.url) {
  await writeFile(new URL("n8n/integration-desk-demo.json",root),await build(),"utf8");
}
