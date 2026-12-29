// Reads the text the panel copies. Everything in it is untrusted until it has passed
// the checks below: names become file names and code, so they follow strict patterns.

import { inflateSync } from "node:zlib";
import type { EventDefinition, NodeDefinition } from "../src/mornin/types.ts";

export interface CodePackage {
  nodes: NodeDefinition[];
  events: EventDefinition[];
}

/** A problem the person at the terminal can act on. */
export class PackageError extends Error {}

const PREFIX = "mrn1";
const MAX_UNPACKED_BYTES = 4 * 1024 * 1024;
const NAME = /^[a-z][a-zA-Z0-9_]{0,39}$/;
const JSON_PATH = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;
const URL_PATH = /^\/[^\s?#\\]*$/;
// Windows refuses these as file names, with any extension.
const DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const UNSAFE_PATH_PART = /^(__proto__|constructor|prototype)$/;

type Row = Record<string, unknown>;

function fail(where: string, problem: string): never {
  throw new PackageError(`The package is not valid: ${where} ${problem}. Copy the command again.`);
}

function row(value: unknown, where: string): Row {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(where, "is not an object");
  }
  return value as Row;
}

function list(value: unknown, where: string, max: number): unknown[] {
  if (!Array.isArray(value)) fail(where, "is not a list");
  if (value.length > max) fail(where, `has more than ${max} items`);
  return value;
}

function str(value: unknown, where: string, max = 2000): string {
  if (typeof value !== "string") fail(where, "is not text");
  if (value.length > max) fail(where, "is too long");
  return value;
}

function flag(value: unknown, where: string): boolean {
  if (typeof value !== "boolean") fail(where, "is not true or false");
  return value;
}

function whole(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    fail(where, "is not a whole number");
  }
  return value;
}

function oneOf<T extends string>(value: unknown, where: string, allowed: readonly T[]): T {
  const found = allowed.find((item) => item === value);
  if (found === undefined) fail(where, `is not one of ${allowed.join(", ")}`);
  return found;
}

function name(value: unknown, where: string): string {
  const found = str(value, where);
  if (!NAME.test(found)) fail(where, `is not a valid name (${JSON.stringify(found.slice(0, 60))})`);
  return found;
}

/** Names inside one list must differ. */
function unique<T extends { key: string }>(items: T[], where: string): T[] {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.key)) fail(where, `uses the name "${item.key}" twice`);
    seen.add(item.key);
  }
  return items;
}

const DATA_TYPES = ["string", "number", "boolean", "date"] as const;

function readNode(value: unknown, at: string): NodeDefinition {
  const node = row(value, at);
  const key = name(node.key, `${at}.key`);
  if (DEVICE_NAME.test(key)) {
    fail(`${at}.key`, `is "${key}", which Windows cannot store as a file. Rename the node`);
  }
  const path = str(node.path, `${at}.path`, 300);
  if (!URL_PATH.test(path)) fail(`${at}.path`, "is not a valid path");

  const outputs = unique(
    list(node.outputs, `${at}.outputs`, 10).map((item, i) => {
      const where = `${at}.outputs.${i}`;
      const output = row(item, where);
      return {
        key: name(output.key, `${where}.key`),
        label: str(output.label, `${where}.label`),
        kind: str(output.kind, `${where}.kind`, 40),
      };
    }),
    `${at}.outputs`,
  );
  if (outputs.length === 0) fail(`${at}.outputs`, "is empty");

  return {
    key,
    label: str(node.label, `${at}.label`),
    description: str(node.description, `${at}.description`),
    method: oneOf(node.method, `${at}.method`, ["GET", "POST", "PUT", "PATCH", "DELETE"]),
    path,
    timeoutMs: whole(node.timeoutMs, `${at}.timeoutMs`),
    ...(node.maxWaitMinutes !== undefined
      ? { maxWaitMinutes: whole(node.maxWaitMinutes, `${at}.maxWaitMinutes`) }
      : {}),
    context: list(node.context, `${at}.context`, 20).map((item, i) =>
      name(item, `${at}.context.${i}`),
    ),
    outputField: flag(node.outputField, `${at}.outputField`),
    fields: unique(
      list(node.fields, `${at}.fields`, 40).map((item, i) => {
        const where = `${at}.fields.${i}`;
        const field = row(item, where);
        return {
          key: name(field.key, `${where}.key`),
          label: str(field.label, `${where}.label`),
          kind: oneOf(field.kind, `${where}.kind`, [
            "text",
            "longText",
            "number",
            "toggle",
            "date",
            "select",
            "email",
          ]),
          required: flag(field.required, `${where}.required`),
          ...(field.options !== undefined
            ? {
                options: list(field.options, `${where}.options`, 500).map((option, j) =>
                  str(option, `${where}.options.${j}`),
                ),
              }
            : {}),
        };
      }),
      `${at}.fields`,
    ),
    outputs,
    data: unique(
      list(node.data, `${at}.data`, 50).map((item, i) => {
        const where = `${at}.data.${i}`;
        const data = row(item, where);
        const jsonPath = str(data.path, `${where}.path`, 200);
        if (
          !JSON_PATH.test(jsonPath) ||
          jsonPath.split(".").some((part) => UNSAFE_PATH_PART.test(part))
        ) {
          fail(`${where}.path`, "is not a valid JSON path");
        }
        return {
          key: name(data.key, `${where}.key`),
          label: str(data.label, `${where}.label`),
          type: oneOf(data.type, `${where}.type`, DATA_TYPES),
          path: jsonPath,
          required: flag(data.required, `${where}.required`),
          outputs: list(data.outputs, `${where}.outputs`, 10).map((output, j) => {
            const found = name(output, `${where}.outputs.${j}`);
            if (!outputs.some((known) => known.key === found)) {
              fail(`${where}.outputs.${j}`, `names an unknown output "${found}"`);
            }
            return found;
          }),
        };
      }),
      `${at}.data`,
    ),
  };
}

function readEvent(value: unknown, at: string): EventDefinition {
  const event = row(value, at);
  return {
    key: name(event.key, `${at}.key`),
    label: str(event.label, `${at}.label`),
    description: str(event.description, `${at}.description`),
    data: unique(
      list(event.data, `${at}.data`, 50).map((item, i) => {
        const where = `${at}.data.${i}`;
        const data = row(item, where);
        return {
          key: name(data.key, `${where}.key`),
          label: str(data.label, `${where}.label`),
          type: oneOf(data.type, `${where}.type`, DATA_TYPES),
        };
      }),
      `${at}.data`,
    ),
  };
}

/** The checked content of a package, or a `PackageError` that says what to do. */
export function readPackage(input: string): CodePackage {
  const text = input.trim();
  const dot = text.indexOf(".");
  const prefix = dot < 0 ? "" : text.slice(0, dot);
  if (!/^mrn\d+$/.test(prefix)) {
    throw new PackageError(
      "This is not a Mornin code package. In the panel open Nodes, press “Sync code” and paste the whole command.",
    );
  }
  if (prefix !== PREFIX) {
    throw new PackageError(
      `This template reads ${PREFIX} packages, the panel sent ${prefix}. Update the template first.`,
    );
  }
  const encoded = text.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) fail("the text", "has characters that do not belong to it");

  let content: unknown;
  try {
    const unpacked = inflateSync(Buffer.from(encoded, "base64url"), {
      maxOutputLength: MAX_UNPACKED_BYTES,
    });
    content = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(unpacked));
  } catch {
    fail("the text", "is damaged or was cut while copying");
  }

  const pkg = row(content, "the content");
  if (pkg.format !== 1) fail("format", "is not 1");
  const nodes = unique(
    list(pkg.nodes, "nodes", 50).map((item, i) => readNode(item, `nodes.${i}`)),
    "nodes",
  );
  // `getUser` and `getuser` are one file on macOS and Windows.
  const files = new Map<string, string>();
  for (const { key } of nodes) {
    const other = files.get(key.toLowerCase());
    if (other !== undefined) {
      fail("nodes", `"${other}" and "${key}" would share one file. Rename one of them`);
    }
    files.set(key.toLowerCase(), key);
  }
  return {
    nodes,
    events: unique(
      list(pkg.events, "events", 20).map((item, i) => readEvent(item, `events.${i}`)),
      "events",
    ),
  };
}
