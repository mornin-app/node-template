import assert from "node:assert/strict";
import { test } from "node:test";
import { signRequest, verifySignature } from "../src/mornin/signature.ts";
import { SECRET } from "./helpers.ts";

const NOW = 1_800_000_000;
const PARTS = { method: "POST", pathAndQuery: "/hello?x=1", rawBody: '{"a":"ğ"}' };

test("the signature is the documented HMAC over time, method, path and raw body", () => {
  // Worked out separately with: printf '%s' '<text>' | openssl dgst -sha256 -hmac '<secret>'
  assert.equal(
    signRequest("abc", { method: "post", pathAndQuery: "/hello", rawBody: "{}" }, 1700000000),
    "t=1700000000,v1=7203d90ec394fd634318a5f924293f6c161db0f7d952af6b1b5beca34415b99a",
  );
});

test("accepts its own signature, and either of two while the secret is renewed", () => {
  const header = signRequest(SECRET, PARTS, NOW);
  assert.equal(verifySignature(header, SECRET, PARTS, NOW), true);
  const [, oldV1] = signRequest("another-secret", PARTS, NOW).split(",");
  const [time, newV1] = header.split(",");
  assert.equal(verifySignature(`${time},${oldV1},${newV1}`, SECRET, PARTS, NOW), true);
  assert.equal(verifySignature(`${time},${newV1},${oldV1}`, SECRET, PARTS, NOW), true);
});

test("refuses a changed body, path or method, another secret, and an old or future time", () => {
  const header = signRequest(SECRET, PARTS, NOW);
  const check = (over: object, secret = SECRET, now = NOW) =>
    verifySignature(header, secret, { ...PARTS, ...over }, now);
  assert.equal(check({ rawBody: '{"a":"g"}' }), false);
  assert.equal(check({ pathAndQuery: "/hello?x=2" }), false);
  assert.equal(check({ method: "PUT" }), false);
  assert.equal(check({}, "another-secret"), false);
  assert.equal(check({}, ""), false);
  assert.equal(check({}, SECRET, NOW + 300), true);
  assert.equal(check({}, SECRET, NOW + 301), false);
  assert.equal(check({}, SECRET, NOW - 301), false);
});

test("refuses a missing or malformed header", () => {
  for (const header of [undefined, "", "t=1", "v1=00", `t=x,v1=${"a".repeat(64)}`, "nonsense"]) {
    assert.equal(verifySignature(header, SECRET, PARTS, NOW), false);
  }
});
