// Turns checked definitions into TypeScript source. Every text that people wrote is
// escaped: inside code it is a JSON string, inside a comment it cannot close it.

import type { DataType, FieldKind, NodeDefinition } from "../src/mornin/types.ts";
import type { CodePackage } from "./package.ts";

const HEADER = "// Written by `npm run mornin:sync`. Do not edit: your changes would be lost.\n";

function literal(value: unknown): string {
  return JSON.stringify(value, null, 2)
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function comment(text: string, indent = ""): string {
  const line = text
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replaceAll("*/", "*\\/")
    .trim();
  return line === "" ? "" : `${indent}/** ${line} */\n`;
}

function fieldType(field: { kind: FieldKind; options?: string[] }): string {
  if (field.kind === "number") return "number";
  if (field.kind === "toggle") return "boolean";
  if (field.kind === "select" && field.options && field.options.length > 0) {
    return [...new Set(field.options)].map(literal).join(" | ");
  }
  return "string";
}

const dataType = (type: DataType): string => (type === "date" ? "string" : type);

function replyType(node: NodeDefinition): string {
  return node.outputs
    .map((output) => {
      const data = node.data.filter((item) => item.outputs.includes(output.key));
      const rows = data
        .map(
          (item) =>
            comment(item.label, "            ") +
            `            ${item.key}${item.required ? "" : "?"}: ${dataType(item.type)};\n`,
        )
        .join("");
      const optional = data.every((item) => !item.required);
      const shape = data.length === 0 ? "Record<string, never>" : `{\n${rows}          }`;
      return (
        comment(output.label, "      ") +
        "      | {\n" +
        `          output: ${literal(output.key)};\n` +
        `          data${optional ? "?" : ""}: ${shape};\n` +
        "          message?: string;\n" +
        "          status?: number;\n" +
        "        }"
      );
    })
    .join("\n");
}

function typesFile(pkg: CodePackage): string {
  const nodes = pkg.nodes
    .map((node) => {
      const fields = node.fields
        .map(
          (field) =>
            comment(field.label, "      ") +
            `      ${field.key}${field.required ? "" : "?"}: ${fieldType(field)};\n`,
        )
        .join("");
      return (
        comment(node.description || node.label, "  ") +
        `  ${node.key}: {\n` +
        `    fields: ${fields === "" ? "Record<string, never>" : `{\n${fields}    }`};\n` +
        `    reply:\n${replyType(node)};\n` +
        `    longRunning: ${node.maxWaitMinutes !== undefined};\n` +
        "  };\n"
      );
    })
    .join("");
  const events = pkg.events
    .map((event) => {
      const data = event.data
        .map((item) => comment(item.label, "    ") + `    ${item.key}?: ${dataType(item.type)};\n`)
        .join("");
      return (
        comment(event.description || event.label, "  ") +
        `  ${event.key}: ${data === "" ? "Record<string, never>" : `{\n${data}  }`};\n`
      );
    })
    .join("");
  return (
    `${HEADER}\nexport interface NodeTypes {\n${nodes}}\n\n` +
    `export interface EventTypes {${events === "" ? "" : `\n${events}`}}\n`
  );
}

function definitionsFile(pkg: CodePackage): string {
  return (
    `${HEADER}\nimport type { EventDefinition, NodeDefinition } from "../mornin/types.ts";\n\n` +
    `export const nodes: NodeDefinition[] = ${literal(pkg.nodes)};\n\n` +
    `export const events: EventDefinition[] = ${literal(pkg.events)};\n`
  );
}

function routesFile(pkg: CodePackage): string {
  const imports = pkg.nodes
    .map((node) => `import node_${node.key} from "../nodes/${node.key}.ts";\n`)
    .join("");
  const rows = pkg.nodes.map((node) => `  ${node.key}: node_${node.key},\n`).join("");
  return (
    `${HEADER}\nimport type { NodeHandler } from "../mornin/node.ts";\n` +
    `import type { NodeTypes } from "./types.ts";\n${imports}\n` +
    `export const handlers: { [K in keyof NodeTypes]: NodeHandler<K> } = {${rows === "" ? "" : `\n${rows}`}};\n`
  );
}

/** The files the sync rewrites every time. */
export function renderGenerated(pkg: CodePackage): Map<string, string> {
  return new Map([
    ["src/generated/types.ts", typesFile(pkg)],
    ["src/generated/definitions.ts", definitionsFile(pkg)],
    ["src/generated/routes.ts", routesFile(pkg)],
  ]);
}

/** The first version of a node's own file. Written once, never touched again. */
export function renderNodeFile(node: NodeDefinition): string {
  const long = node.maxWaitMinutes !== undefined;
  return (
    `import type { NodeHandler } from "../mornin/node.ts";\n\n` +
    comment(node.description ? `${node.label}: ${node.description}` : node.label) +
    `const handler: NodeHandler<${literal(node.key)}> = async ({ fields${long ? ", finish" : ""} }) => {\n` +
    `  // Outputs: ${node.outputs.map((output) => output.key).join(", ")}.` +
    (long ? ` Long job: return accepted(), then call finish().\n` : "\n") +
    `  // Your editor shows what each one must carry: return { output: ${literal(node.outputs[0]?.key ?? "")}, … }.\n` +
    `  throw new Error(${literal(`"${node.key}" is not written yet: src/nodes/${node.key}.ts`)});\n` +
    `};\n\nexport default handler;\n`
  );
}
