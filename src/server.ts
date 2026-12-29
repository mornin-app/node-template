import { createServer, type IncomingMessage, type Server } from "node:http";
import { pathToFileURL } from "node:url";
import { nodes } from "./generated/definitions.ts";
import { handlers } from "./generated/routes.ts";
import { createRouter } from "./mornin/router.ts";

/** Mornin never sends more than 256 KB. */
const MAX_BODY_BYTES = 256 * 1024;

/** The body as it arrived (the signature covers these exact bytes), or `null` if too large. */
async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createApp(secret: string): Server {
  const route = createRouter({ secret, nodes, handlers });
  return createServer(async (request, response) => {
    try {
      const rawBody = await readBody(request);
      const answer =
        rawBody === null
          ? { status: 413, body: { message: "The body is too large." }, headers: { Connection: "close" } }
          : await route({
              method: request.method ?? "GET",
              url: request.url ?? "/",
              headers: request.headers,
              rawBody,
            });
      response.writeHead(answer.status, {
        "Content-Type": "application/json; charset=utf-8",
        ...answer.headers,
      });
      response.end(JSON.stringify(answer.body));
    } catch (error) {
      console.error(error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const secret = process.env.MORNIN_SIGNING_SECRET?.trim() ?? "";
  if (secret === "") {
    console.error("MORNIN_SIGNING_SECRET is empty. Copy .env.example to .env and fill it in.");
    process.exit(1);
  }
  const port = Number(process.env.PORT || 3000);
  createApp(secret).listen(port, () => {
    console.log(`Listening on http://localhost:${port}`);
    for (const node of nodes) console.log(`  ${node.method} ${node.path}  ${node.label}`);
  });
}
