import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createRouter } from "../src/mornin/router.ts";
import { signRequest } from "../src/mornin/signature.ts";
import { accepted, RetryLater } from "../src/mornin/types.ts";
import type { NodeDefinition } from "../src/mornin/types.ts";
import { createApp } from "../src/server.ts";
import { node, SECRET } from "./helpers.ts";

const server = createApp(SECRET);
let base = "";
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function send(path: string, rawBody: string, signature?: string) {
  const parts = { method: "POST", pathAndQuery: path, rawBody };
  const response = await fetch(base + path, {
    method: "POST",
    body: rawBody,
    headers: { "X-Mornin-Signature": signature ?? signRequest(SECRET, parts) },
  });
  return response.status;
}

test("a request without a valid signature gets 401, whatever its path", async () => {
  assert.equal((await fetch(`${base}/hello`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${base}/other`)).status, 401);
  assert.equal(await send("/hello", "{}", `t=1,v1=${"a".repeat(64)}`), 401);
});

test("a signed request to an unknown path gets 404, broken JSON 400, a huge body 413", async () => {
  assert.equal(await send("/nothing/here/at/all", "{}"), 404);
  assert.equal(await send("/nothing/here/at/all", "{"), 400);
  assert.equal(await send("/nothing/here/at/all", "a".repeat(300 * 1024)), 413);
});

/** One request straight through the router, with a made-up node. */
async function call(
  definition: NodeDefinition,
  handler: unknown,
  options: { url?: string; envelope?: object; headers?: Record<string, string>; sent?: unknown[] } = {},
) {
  const url = options.url ?? "/orders";
  const rawBody =
    definition.method === "GET"
      ? ""
      : JSON.stringify({ node: { key: definition.key }, ...options.envelope });
  const route = createRouter({
    secret: SECRET,
    nodes: [definition],
    handlers: { [definition.key]: handler },
    post: async (to, _secret, payload) => void options.sent?.push([to, payload]),
    log: () => undefined,
  });
  return route({
    method: definition.method,
    url,
    rawBody,
    headers: {
      ...options.headers,
      "x-mornin-signature": signRequest(SECRET, {
        method: definition.method,
        pathAndQuery: url,
        rawBody,
      }),
    },
  });
}

test("values go to the JSON paths of the panel; a forgotten required value is a server error", async () => {
  const good = await call(node(), () => ({ output: "created", data: { orderNo: "A-1" } }), {
    envelope: { fields: { title: "Desk" } },
  });
  assert.equal(good.status, 200);
  assert.equal(JSON.stringify(good.body), '{"order":{"no":"A-1"},"output":"created"}');
  const forgotten = await call(node(), () => ({ output: "created" }), {
    envelope: { fields: { title: "Desk" } },
  });
  assert.deepEqual(forgotten.body, { message: "The node failed on the app's server." });
  assert.equal(forgotten.status, 500);
});

test("a field of the wrong type is refused before your function runs", async () => {
  const answer = await call(node(), () => assert.fail("must not run"), {
    envelope: { fields: { title: 5 } },
  });
  assert.equal(answer.status, 422);
});

test("a GET node reads its fields from the query, with their types", async () => {
  let seen: unknown;
  const definition = node({ method: "GET", path: "/orders/{title}" });
  await call(
    definition,
    (request: { fields: unknown }) => {
      seen = request.fields;
      return { output: "created", data: { orderNo: "1" } };
    },
    { url: "/orders/A%20b?title=A+b&amount=12.5" },
  );
  assert.deepEqual(seen, { title: "A b", amount: 12.5 });
});

test("the function learns about a repeated delivery and a try", async () => {
  let seen: Record<string, unknown> = {};
  await call(
    node(),
    (request: Record<string, unknown>) => {
      seen = request;
      return { output: "created", data: { orderNo: "1" } };
    },
    {
      envelope: { fields: { title: "Desk" } },
      headers: { "idempotency-key": "step-1", "x-mornin-attempt": "2", "x-mornin-test": "1" },
    },
  );
  assert.equal(seen.idempotencyKey, "step-1");
  assert.equal(seen.attempt, 2);
  assert.equal(seen.test, true);
});

test("RetryLater asks for a repeat; any other error does not leak its text", async () => {
  const later = await call(
    node(),
    () => {
      throw new RetryLater("The stock service is busy.", 30);
    },
    { envelope: { fields: { title: "Desk" } } },
  );
  assert.equal(later.status, 503);
  assert.deepEqual(later.headers, { "Retry-After": "30" });
  const broken = await call(
    node(),
    () => {
      throw new Error("db password wrong");
    },
    { envelope: { fields: { title: "Desk" } } },
  );
  assert.equal(broken.status, 500);
  assert.ok(!JSON.stringify(broken.body).includes("password"));
});

test("a long job answers 202 and sends its result to the callback", async () => {
  const sent: unknown[] = [];
  let finish: ((reply: unknown) => Promise<void>) | undefined;
  const answer = await call(
    node({ maxWaitMinutes: 60 }),
    (request: { finish: (reply: unknown) => Promise<void> }) => {
      finish = request.finish;
      return accepted("job-7");
    },
    {
      sent,
      envelope: {
        fields: { title: "Desk" },
        callback: { url: "https://mornin.example/apps/v1/callback", token: "one-time" },
      },
    },
  );
  assert.deepEqual(answer, { status: 202, body: { status: "accepted", jobId: "job-7" } });
  await finish?.({ output: "created", data: { orderNo: "A-9" } });
  assert.equal(
    JSON.stringify(sent),
    JSON.stringify([
      [
        "https://mornin.example/apps/v1/callback",
        { order: { no: "A-9" }, output: "created", token: "one-time", status: "done" },
      ],
    ]),
  );
});
