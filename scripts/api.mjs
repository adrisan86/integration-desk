import { createTriageServer } from "../src/api.mjs";

const server = createTriageServer();
server.listen(3030, "127.0.0.1", () => {
  console.log("Integration Desk · http://127.0.0.1:3030/openapi.json");
});
