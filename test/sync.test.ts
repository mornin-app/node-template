import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { readPackage } from "../scripts/package.ts";
import { describe, sync } from "../scripts/sync.ts";
import { HELLO, node, pack } from "./helpers.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const made: string[] = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const HELLO_FILE = `import type { NodeHandler } from "../mornin/node.ts";
const hello: NodeHandler<"hello"> = ({ fields }) => ({
  output: "success",
  data: { greeting: fields.name },
});
export default hello;
`;

/** A fresh project with only the Hello World node, whatever you have in yours. */
function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "mornin-sync-"));
  made.push(dir);
  for (const item of ["src/mornin", "src/server.ts", "scripts", "tsconfig.json", "package.json"]) {
    cpSync(join(ROOT, item), join(dir, item), { recursive: true });
  }
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  mkdirSync(join(dir, "src/nodes"));
  writeFileSync(join(dir, "src/nodes/hello.ts"), HELLO_FILE);
  sync(dir, pack({ format: 1, nodes: [HELLO], events: [] }));
  return dir;
}

const files = (dir: string) =>
  readdirSync(join(dir, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => `${path}\n${readFileSync(path, "utf8")}`)
    .join("\n");

function typecheck(dir: string): string {
  try {
    execFileSync(join(ROOT, "node_modules/.bin/tsc"), ["--noEmit"], { cwd: dir, stdio: "pipe" });
    return "";
  } catch (error) {
    return String((error as { stdout: Buffer }).stdout);
  }
}

test("the same package again changes nothing", () => {
  const dir = project();
  const before = files(dir);
  const result = sync(dir, pack({ format: 1, nodes: [HELLO], events: [] }));
  assert.equal(files(dir), before);
  assert.deepEqual(result.untouched, ["src/nodes/hello.ts"]);
  assert.match(describe(result), /Everything was up to date/);
});

test("a new node gets its own file; a hand-written line survives every later sync", () => {
  const dir = project();
  const mine = `${readFileSync(join(dir, "src/nodes/hello.ts"), "utf8")}// my own line\n`;
  writeFileSync(join(dir, "src/nodes/hello.ts"), mine);
  const text = pack({ format: 1, nodes: [HELLO, node()], events: [] });
  const result = sync(dir, text);
  assert.deepEqual(result.added, ["src/nodes/create_order.ts"]);
  assert.equal(readFileSync(join(dir, "src/nodes/hello.ts"), "utf8"), mine);
  assert.equal(typecheck(dir), "");

  const written = readFileSync(join(dir, "src/nodes/create_order.ts"), "utf8");
  assert.deepEqual(sync(dir, text).added, []);
  assert.equal(readFileSync(join(dir, "src/nodes/create_order.ts"), "utf8"), written);
});

test("a changed field shows up as a TypeScript error in the function that uses it", () => {
  const dir = project();
  const renamed = { ...HELLO, fields: [{ ...HELLO.fields[0], key: "fullName" }] };
  sync(dir, pack({ format: 1, nodes: [renamed], events: [] }));
  assert.match(typecheck(dir), /hello\.ts.*'name' does not exist/s);
});

test("a node removed in the panel: its file stays and the terminal says so", () => {
  const dir = project();
  const result = sync(dir, pack({ format: 1, nodes: [node()], events: [] }));
  assert.deepEqual(result.leftOver, ["src/nodes/hello.ts"]);
  assert.ok(existsSync(join(dir, "src/nodes/hello.ts")));
  assert.match(describe(result), /No longer in the panel[^\n]*\n {2}src\/nodes\/hello\.ts/);
});

test("texts from the panel cannot leave their string or comment", () => {
  const dir = project();
  const evil = '*/ process.exit(9); /* ` ${x} " \n \u2028 \\';
  const text = pack({
    format: 1,
    nodes: [
      HELLO,
      node({
        label: evil,
        description: evil,
        maxWaitMinutes: 5,
        fields: [{ key: "pick", label: evil, kind: "select", required: true, options: [evil, "b"] }],
        outputs: [{ key: "created", label: evil, kind: "success" }],
      }),
    ],
    events: [
      { key: "closed", label: evil, description: evil, data: [{ key: "no", label: evil, type: "date" }] },
    ],
  });
  sync(dir, text);
  assert.equal(typecheck(dir), "");
  const out = execFileSync(
    process.execPath,
    ["-e", 'import("./src/generated/definitions.ts").then((m) => process.stdout.write(m.nodes[1].label))'],
    { cwd: dir },
  );
  assert.equal(out.toString(), evil);
});

test("a name can never become a path, a reserved file or a second spelling of a file", () => {
  const dir = project();
  const before = files(dir);
  const bad = ["../evil", "/etc/x", "a/b", "a.b", "", "Hello", "con", "nul", "x".repeat(41), 5, null];
  for (const key of bad) {
    const text = pack({ format: 1, nodes: [{ ...node(), key }], events: [] });
    assert.throws(() => sync(dir, text), /not valid/, String(key));
  }
  const twins = pack({ format: 1, nodes: [node({ key: "getUser" }), node({ key: "getuser" })], events: [] });
  assert.throws(() => sync(dir, twins), /share one file/);
  const proto = node();
  proto.data[0]!.path = "constructor.prototype";
  assert.throws(() => sync(dir, pack({ format: 1, nodes: [proto], events: [] })), /JSON path/);
  assert.equal(files(dir), before);
});

test("a cut, damaged, foreign or newer package explains itself and changes nothing", () => {
  const dir = project();
  const before = files(dir);
  const good = pack({ format: 1, nodes: [HELLO, node()], events: [] });
  assert.throws(() => sync(dir, good.slice(0, -10)), /damaged or was cut/);
  assert.throws(() => sync(dir, `${good.slice(0, 60)}AAAA${good.slice(64)}`), /damaged or was cut/);
  assert.throws(() => sync(dir, "hello"), /not a Mornin code package/);
  assert.throws(() => sync(dir, pack({ format: 2 }, "mrn2")), /Update the template/);
  assert.throws(() => sync(dir, "mrn1.$(whoami)"), /do not belong/);
  assert.throws(() => sync(dir, pack({ format: 1, nodes: "x", events: [] })), /not a list/);
  // A few KB that unpack to many MB are refused before they fill the memory.
  assert.throws(() => sync(dir, pack({ a: "a".repeat(8 * 1024 * 1024) })), /damaged or was cut/);
  assert.equal(files(dir), before);
});

test("a full-size package is read whole", () => {
  const nodes = Array.from({ length: 50 }, (_, i) =>
    node({
      key: `node_${i}`,
      path: `/n/${i}`,
      fields: Array.from({ length: 40 }, (_, j) => ({
        key: `field_${j}`,
        label: `Field ${i} ${j}`,
        kind: "text" as const,
        required: j % 2 === 0,
      })),
    }),
  );
  assert.equal(readPackage(pack({ format: 1, nodes, events: [] })).nodes.length, 50);
});
