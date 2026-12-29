import { deflateSync } from "node:zlib";
import type { NodeDefinition } from "../src/mornin/types.ts";

export const SECRET = "test-secret-not-real";

export function pack(content: unknown, prefix = "mrn1"): string {
  return `${prefix}.${deflateSync(JSON.stringify(content)).toString("base64url")}`;
}

/** The Hello World node exactly as the panel puts it in a package. */
export const HELLO: NodeDefinition = {
  key: "hello",
  label: "Hello World",
  description: "Writes a greeting for the given name.",
  method: "POST",
  path: "/hello",
  timeoutMs: 15000,
  context: [],
  outputField: true,
  fields: [{ key: "name", label: "Name", kind: "text", required: true }],
  outputs: [
    { key: "success", label: "Greeted", kind: "success" },
    { key: "failed", label: "Not greeted", kind: "failure" },
  ],
  data: [
    {
      key: "greeting",
      label: "Greeting",
      type: "string",
      path: "message",
      required: true,
      outputs: ["success"],
    },
  ],
};

export function node(over: Partial<NodeDefinition> = {}): NodeDefinition {
  return {
    key: "create_order",
    label: "Create order",
    description: "",
    method: "POST",
    path: "/orders",
    timeoutMs: 15000,
    context: [],
    outputField: true,
    fields: [
      { key: "title", label: "Title", kind: "text", required: true },
      { key: "amount", label: "Amount", kind: "number", required: false },
    ],
    outputs: [{ key: "created", label: "Created", kind: "success" }],
    data: [
      {
        key: "orderNo",
        label: "Order no",
        type: "string",
        path: "order.no",
        required: true,
        outputs: ["created"],
      },
    ],
    ...over,
  };
}
