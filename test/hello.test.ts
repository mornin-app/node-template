// An example of a test for one node. Change or delete it together with `src/nodes/hello.ts`.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { nodes } from "../src/generated/definitions.ts";
import { createRouter } from "../src/mornin/router.ts";
import { signRequest } from "../src/mornin/signature.ts";
import hello from "../src/nodes/hello.ts";
import { HELLO, SECRET } from "./helpers.ts";

const route = createRouter({ secret: SECRET, nodes: [HELLO], handlers: { hello } });

async function send(fields: object) {
  const rawBody = JSON.stringify({ node: { key: "hello" }, fields });
  const parts = { method: "POST", pathAndQuery: "/hello", rawBody };
  const headers = { "x-mornin-signature": signRequest(SECRET, parts) };
  const answer = await route({ method: "POST", url: "/hello", headers, rawBody });
  return { status: answer.status, body: { ...answer.body } };
}

test("Hello World greets the name", async () => {
  assert.deepEqual(await send({ name: " Ada " }), {
    status: 200,
    body: { message: "Hello, Ada!", output: "success" },
  });
});

test("an empty or missing name leaves through the failed output", async () => {
  for (const fields of [{ name: "  " }, {}]) {
    const { status, body } = await send(fields);
    assert.equal(status, 200);
    assert.equal(body.output, "failed");
  }
});

test("the sample node is the panel's sample node", () => {
  // The panel's own tests hold the same digest. If this fails, one side changed alone.
  const digest = (definition: unknown) =>
    createHash("sha256").update(JSON.stringify(definition)).digest("hex");
  const expected = "cb633e220f2514aff90c7bab7767a1f0a6f1e922da01c357e99b70cd7a99234e";
  assert.equal(digest(HELLO), expected);
  const untouched = nodes.length === 1 && nodes[0]?.key === "hello";
  if (untouched) assert.equal(digest(nodes[0]), expected);
});
