// Matterwatch-Relay: tauscht Touren (Handy → Uhr) sowie Aufzeichnungen und Schlafberichte (Uhr → Handy) aus.
// Läuft als Cloudflare Worker mit einem KV-Namespace namens "KV" (kostenloser Plan reicht).
//
// Jede Uhr hat einen zufälligen 8-stelligen Kopplungscode ("Slot"). Wer den Code kennt,
// kann die Daten dieses Slots lesen. Daten verfallen automatisch nach 30 Tagen.
//
//   GET    /v1/ping
//   GET    /v1/:slot/:kind            Liste   (kind = tours | recs | sleep)
//   PUT    /v1/:slot/:kind/:id        Hochladen (Header X-Name: Anzeigename, URL-kodiert)
//   GET    /v1/:slot/:kind/:id        Herunterladen
//   DELETE /v1/:slot/:kind/:id        Löschen

const TTL = 60 * 60 * 24 * 30;
const MAX = { tours: 3 * 1024 * 1024, recs: 8 * 1024 * 1024, sleep: 512 * 1024 };
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Name',
  'Access-Control-Max-Age': '86400',
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const fail = (msg, status) => json({ error: msg }, status);

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts[0] !== 'v1') return fail('Nicht gefunden', 404);
    if (parts[1] === 'ping') return json({ ok: true, service: 'matterwatch-relay' });

    const [, slot, kind, id] = parts;
    if (!/^[A-Z0-9]{8}$/.test(slot || '')) return fail('Ungültiger Kopplungscode', 400);
    if (!MAX[kind]) return fail('Unbekannter Typ', 404);
    if (id !== undefined && !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return fail('Ungültige ID', 400);
    const prefix = `${kind}:${slot}:`;

    if (!id) {
      if (request.method !== 'GET') return fail('Methode nicht erlaubt', 405);
      const list = await env.KV.list({ prefix });
      return json(list.keys.map((k) => ({ id: k.name.slice(prefix.length), ...(k.metadata || {}) }))
        .sort((a, b) => (b.ts || 0) - (a.ts || 0)));
    }

    const key = prefix + id;
    switch (request.method) {
      case 'GET': {
        const body = await env.KV.get(key);
        if (body === null) return fail('Nicht gefunden', 404);
        return new Response(body, { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
      }
      case 'PUT': {
        const body = await request.text();
        if (body.length > MAX[kind]) return fail('Datei zu groß', 413);
        try { JSON.parse(body); } catch (e) { return fail('Kein gültiges JSON', 400); }
        let name = '';
        try { name = decodeURIComponent(request.headers.get('X-Name') || '').slice(0, 120); } catch (e) { /* egal */ }
        await env.KV.put(key, body, { expirationTtl: TTL, metadata: { name, size: body.length, ts: Date.now() } });
        return json({ ok: true, id });
      }
      case 'DELETE':
        await env.KV.delete(key);
        return json({ ok: true });
      default:
        return fail('Methode nicht erlaubt', 405);
    }
  },
};
