# Mornin node template

A small Node.js + TypeScript server for a Mornin app. An app adds its own nodes (steps) to
a company's workflows. When a workflow reaches your node, Mornin sends a signed request to
your server and your answer decides how the workflow goes on.

This project does the repeated work: it checks the signature, finds the right node and
builds the answer. You write one function per node.

[Türkçe](#türkçe)

## Start

You need Node.js 22.18 or newer.

```sh
git clone https://github.com/mornin-app/node-template.git my-app
cd my-app
npm install
cp .env.example .env
```

1. **Create an app** in the Mornin developer panel. The panel shows the signing secret once.
2. **Put the secret into `.env`** as `MORNIN_SIGNING_SECRET`. Never commit this file.
3. **Run the server:** `npm run dev`. It restarts when you save a file.
4. **Open it to the internet** with a tunnel you trust, for example
   `cloudflared tunnel --url http://localhost:3000`. The panel accepts only `https` addresses.
   Write the address it gives you into the app's **Connection** section.
5. **Add the Hello World node** in the **Nodes** section and press **Try**. This server
   already answers it: `Ada` → `Hello, Ada!`.

## Add your own node

1. In the panel, add a node with its fields, outputs and data, then save.
2. Press **Sync code**. It copies a command.
3. Paste the command into a terminal in this folder:

   ```sh
   npm run mornin:sync -- mrn1.…
   ```

4. Open the new file in `src/nodes/` and write the function. Your editor knows the fields and
   what each output must carry.

```ts
import type { NodeHandler } from "../mornin/node.ts";

const handler: NodeHandler<"create_order"> = async ({ fields }) => {
  if (fields.amount > 10_000) return { output: "rejected", message: "Over the limit." };
  const order = await saveOrder(fields.title, fields.amount);
  return { output: "created", data: { orderNo: order.no } };
};

export default handler;
```

What the sync does, every time:

| Files | |
| --- | --- |
| `src/generated/` | Rewritten: definitions, types and routes. Do not edit them. |
| `src/nodes/<node>.ts` | Created if it is missing. **An existing file is never changed.** |
| A node you removed in the panel | Its file stays. The terminal tells you, you delete it. |

If a field or an output changed in the panel, `npm run typecheck` shows the places in your
functions that need a change.

The command holds only the definitions of your nodes and events: no secret, no address, no
company data. The script opens no network connection and runs nothing from the command. If
your terminal cuts a very long command, save it in a file and use
`npm run mornin:sync -- --file package.txt`.

## Answers

| Your function | What the workflow does |
| --- | --- |
| returns `{ output, data }` | Leaves through that output and keeps the data for later steps. |
| throws `new RetryLater("…", 30)` | Repeats the step a little later, up to 4 deliveries in total. |
| throws any other error | Leaves through **Error**. The details stay in your log. |

`message` is optional: one short line that people see in the workflow. If the panel chooses
the output of a node by the HTTP status, return `status` as well.

## Repeated deliveries

A network can fail after your server did its work but before Mornin heard the answer. Mornin
then sends the same step again. `idempotencyKey` is the same each time, so keep it with your
result and answer the second delivery from there:

```ts
const handler: NodeHandler<"create_order"> = async ({ fields, idempotencyKey }) => {
  const known = await orders.findByKey(idempotencyKey);
  const order = known ?? (await orders.create({ ...fields, idempotencyKey }));
  return { output: "created", data: { orderNo: order.no } };
};
```

Keep the key in your database, with a unique index. Memory is lost when the server restarts.

`test` is `true` for a request from the **Try** button. Use it to avoid real side effects.

## Long jobs

A node must answer within its time limit (15 seconds unless you change it, 30 at most). For
longer work, turn on the callback for that node in the panel. Then say that you have started,
and send the result later:

```ts
import { accepted, type NodeHandler } from "../mornin/node.ts";

const handler: NodeHandler<"build_report"> = async ({ fields, finish }) => {
  void buildReport(fields.month)
    .then((report) => finish({ output: "ready", data: { url: report.url } }))
    .catch(() => finish({ output: "failed" }))
    .catch(console.error);
  return accepted();
};

export default handler;
```

This example loses the job if the server restarts. For real work, put it into a queue. The
workflow waits as long as the panel says, then leaves through **Error**.

## Incoming events

An app can also start workflows. Define the event in the panel, sync, then:

```ts
import { sendEvent } from "./mornin/send.ts";

await sendEvent({ url, connection, secret }, "ticket_closed", { ticketNo: "T-42" }, "evt-42");
```

`url`, `connection` and `secret` belong to one company's connection to your app. Keep them
like a password. The last value is the id of the event: with the same id, a workflow never
starts twice within 7 days.

## The signature

Every request carries `X-Mornin-Signature: t=<unix seconds>,v1=<hex>`, an HMAC-SHA256 of
`<t>.<METHOD>.<path and query>.<raw body>` with your signing secret. A request that is not
signed, was changed, or is older than 5 minutes gets `401`. While you renew the secret,
Mornin signs with the old and the new one, so you can change `.env` without a pause.

If you put a proxy in front of the server, it must pass the path and the body on unchanged.

## Folders

```
src/server.ts      the HTTP server
src/nodes/         your functions, one file per node
src/generated/     written by the sync
src/mornin/        signature, routing, answers, callbacks
scripts/           the sync
test/              npm test
```

## License

[MIT](LICENSE)

## Türkçe

Mornin uygulamaları için küçük bir Node.js + TypeScript sunucusu. İmza kontrolü, yönlendirme
ve cevap hazır gelir; siz her düğüm için tek bir fonksiyon yazarsınız.

1. Node.js 22.18 ya da yenisi gerekir. Projeyi indirin, `npm install` çalıştırın,
   `.env.example` dosyasını `.env` adıyla kopyalayın.
2. Geliştirici panelinde uygulama oluşturun. Bir kez gösterilen imza sırrını `.env` içindeki
   `MORNIN_SIGNING_SECRET` satırına yazın. Bu dosyayı kimseyle paylaşmayın.
3. `npm run dev` ile çalıştırın, sunucuyu bir `https` tünel adresiyle açın ve adresi panelde
   **Bağlantı** bölümüne yazın.
4. **Düğümler** bölümünde Merhaba Dünya düğümünü ekleyip **Dene**'ye basın.
5. Yeni düğüm ekleyip kaydedince **Kodu eşitle**'ye basın, kopyalanan komutu bu klasörde
   terminale yapıştırın ve `src/nodes/` içinde oluşan dosyayı doldurun.

Eşitleme `src/generated/` klasörünü her seferinde yeniden yazar, `src/nodes/` içindeki mevcut
dosyalarınıza dokunmaz. Aynı adım ikinci kez gelebilir: `idempotencyKey` değerini
sonucunuzla birlikte saklayın. Uzun süren işlerde önce `accepted()` döndürün, sonucu
`finish()` ile gönderin.
