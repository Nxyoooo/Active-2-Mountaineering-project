// Lokaler Relay-Server (Node 18+) – zum Testen oder für einen eigenen Server.
// Nutzt denselben Code wie der Cloudflare Worker, speichert aber im Arbeitsspeicher
// (optional in einer JSON-Datei, siehe RELAY_FILE).
//
//   node relay/server.mjs            → http://localhost:8787
//   PORT=9000 RELAY_FILE=relay.json node relay/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import worker from './worker.js';

const FILE = process.env.RELAY_FILE;
const store = new Map(FILE && fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : []);
const persist = () => FILE && fs.writeFileSync(FILE, JSON.stringify([...store]));

const KV = {
  async get(k) {
    const e = store.get(k);
    if (!e || e.exp < Date.now()) return null;
    return e.value;
  },
  async put(k, value, { expirationTtl, metadata } = {}) {
    store.set(k, { value, metadata, exp: Date.now() + (expirationTtl || 1e9) * 1000 });
    persist();
  },
  async delete(k) { store.delete(k); persist(); },
  async list({ prefix }) {
    const keys = [];
    for (const [name, e] of store) if (name.startsWith(prefix) && e.exp > Date.now()) keys.push({ name, metadata: e.metadata });
    return { keys };
  },
};

const port = Number(process.env.PORT || 8787);
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, {
    method: req.method, headers: req.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : body,
  });
  const response = await worker.fetch(request, { KV });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`Matterwatch-Relay läuft auf http://localhost:${port}`));
