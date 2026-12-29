// npm run mornin:sync -- <package>
// npm run mornin:sync -- --file package.txt     (a very long package)
//
// Reads the command text the panel copied and updates the project. It never opens a
// network connection, never runs anything from the package and never changes a file in
// `src/nodes/` that already exists.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PackageError, readPackage } from "./package.ts";
import { renderGenerated, renderNodeFile } from "./render.ts";

export interface SyncResult {
  added: string[];
  updated: string[];
  untouched: string[];
  /** In `src/nodes/` but no longer in the panel. */
  leftOver: string[];
  notes: string[];
}

/** Applies a package to the project in `root`. A bad package changes nothing. */
export function sync(root: string, input: string): SyncResult {
  // Everything is read, checked and rendered before the first write.
  const pkg = readPackage(input);
  const generated = renderGenerated(pkg);
  const nodesDir = join(root, "src/nodes");
  const present = existsSync(nodesDir)
    ? readdirSync(nodesDir).filter((file) => file.endsWith(".ts"))
    : [];
  const taken = new Set(present.map((file) => file.toLowerCase()));

  const write = (file: string, content: string, flag: "w" | "wx") => {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    if (flag === "wx") {
      writeFileSync(target, content, { flag });
      return;
    }
    // A stopped run must not leave half a file behind.
    writeFileSync(`${target}.tmp`, content);
    renameSync(`${target}.tmp`, target);
  };

  const result: SyncResult = { added: [], updated: [], untouched: [], leftOver: [], notes: [] };
  for (const node of pkg.nodes) {
    const file = `${node.key}.ts`;
    if (taken.has(file.toLowerCase())) {
      result.untouched.push(`src/nodes/${file}`);
    } else {
      write(`src/nodes/${file}`, renderNodeFile(node), "wx");
      result.added.push(`src/nodes/${file}`);
    }
    if (!node.outputField) {
      result.notes.push(
        `"${node.key}" picks its output by the HTTP status (the panel's mapping rules): return a "status" too.`,
      );
    }
  }
  for (const [file, content] of generated) {
    const target = join(root, file);
    if (existsSync(target) && readFileSync(target, "utf8") === content) continue;
    write(file, content, "w");
    result.updated.push(file);
  }
  const wanted = new Set(pkg.nodes.map((node) => `${node.key}.ts`.toLowerCase()));
  result.leftOver = present
    .filter((file) => !wanted.has(file.toLowerCase()))
    .map((file) => `src/nodes/${file}`);
  return result;
}

export function describe(result: SyncResult): string {
  const lines: string[] = [];
  const group = (title: string, files: string[]) => {
    if (files.length > 0) lines.push(title, ...files.map((file) => `  ${file}`));
  };
  group("Added, write your code here:", result.added);
  group("Updated:", result.updated);
  group("Not touched:", result.untouched);
  group("No longer in the panel. Your file is kept, delete it when you are ready:", result.leftOver);
  lines.push(...result.notes);
  if (result.added.length + result.updated.length === 0) lines.push("Everything was up to date.");
  else lines.push("Next: npm run typecheck shows what changed for your functions.");
  return lines.join("\n");
}

function main(args: string[]): number {
  try {
    let input = args.join("");
    if (args[0] === "--file") {
      if (!args[1]) throw new PackageError("Give the file: npm run mornin:sync -- --file package.txt");
      // The file may hold the package alone or the whole copied command.
      input = readFileSync(args[1], "utf8").trim().split(/\s+/).at(-1) ?? "";
    }
    if (input === "") {
      throw new PackageError(
        "There is no package. In the panel open Nodes, press “Sync code” and paste the command here.",
      );
    }
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    console.log(describe(sync(root, input)));
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(error instanceof PackageError ? message : `The sync stopped: ${message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
