import type { AnyReply, NodeDefinition } from "./types.ts";

function put(body: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  const last = parts.pop();
  if (last === undefined) return;
  let at = body;
  for (const part of parts) {
    const next = Object.hasOwn(at, part) ? at[part] : undefined;
    if (typeof next === "object" && next !== null) {
      at = next as Record<string, unknown>;
    } else {
      const made: Record<string, unknown> = Object.create(null);
      at[part] = made;
      at = made;
    }
  }
  at[last] = value;
}

/**
 * Turns what a node function returned into the JSON body Mornin reads: every value
 * goes to the JSON path the panel gives for it, `output` names the exit.
 */
export function replyBody(node: NodeDefinition, reply: AnyReply): Record<string, unknown> {
  const output = node.outputs.find((item) => item.key === reply.output);
  if (!output) {
    throw new Error(
      `"${node.key}" returned the output "${reply.output}". Known outputs: ${node.outputs.map((item) => item.key).join(", ")}.`
    );
  }
  const body: Record<string, unknown> = Object.create(null);
  if (reply.message !== undefined) body.message = reply.message;
  for (const item of node.data) {
    if (!item.outputs.includes(output.key)) continue;
    const value = reply.data?.[item.key];
    if (value !== undefined) put(body, item.path, value);
    else if (item.required) {
      throw new Error(`"${node.key}" did not return the required value "${item.key}".`);
    }
  }
  body.output = output.key;
  return body;
}
