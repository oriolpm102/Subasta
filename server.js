// La Gran Subasta - servidor sin dependencias (Node 18+).
const os = require('os'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const ROUNDS = 20, PER = 3, MS = 30000, COINS = 100, MAX_TEAMS = 20, GRACE = 400;
const CATS = {
  a: { e: '👀', items: ["Tiene forma de árbol de Navidad.", "Tiene forma de estrella de cinco puntas.", "Tiene forma de corazón.", "Tiene la piel cubierta de lunares.", "Es de color azul brillante.", "Tiene rayas de varios colores.", "Tiene forma de espiral.", "Parece una pequeña nube.", "Tiene pinchos blanditos por toda la superficie.", "Tiene el tamaño de una sandía gigante.", "Tiene forma de seta.", "Su piel cambia de color según la luz.", "Tiene aspecto de copo de nieve.", "Tiene forma de luna creciente.", "Parece un reno.", "Su interior tiene forma de mosaico.", "Tiene una corteza que brilla en la oscuridad.", "Parece estar hecha de madera.", "Tiene hojas que parecen alas.", "Tiene tres colores diferentes en capas."] },
  s: { e: '👅', items: ["Sabe a canela.", "Tiene sabor a chocolate.", "Sabe a algodón de azúcar.", "Tiene un sabor parecido al de la pizza.", "Sabe a caramelo de fresa.", "Tiene un toque de limón y menta.", "Sabe a palomitas de maíz.", "Tiene sabor a vainilla.", "Sabe a galletas recién horneadas.", "Tiene un sabor ligeramente picante.", "Sabe a helado de coco.", "Tiene un toque de miel.", "Sabe a regaliz.", "Tiene sabor a queso.", "Sabe a café con leche.", "Tiene sabor a tarta de manzana.", "Sabe a hierbabuena.", "Tiene un toque de galleta de jengibre.", "Sabe a dulce de leche.", "Cambia de sabor cada vez que la masticas."] },
  c: { e: '🌱', items: ["Se cultiva especialmente bien en climas fríos.", "Solo crece durante la noche.", "Necesita mucha luz solar para crecer.", "Crece mejor bajo tierra.", "Se desarrolla perfectamente en zonas desérticas.", "Puede crecer sin necesidad de tierra.", "Crece más rápido cuando escucha música.", "Solo germina durante la primavera.", "Necesita temperaturas bajo cero para desarrollarse.", "Crece en árboles muy altos.", "Se cultiva en pequeñas macetas.", "Solo crece en terrenos de montaña.", "Puede crecer en cualquier estación del año.", "Necesita muy poca agua para sobrevivir.", "Crece mejor cuando recibe cuidados diarios.", "Se desarrolla bajo el agua.", "Solo da frutos una vez cada cinco años.", "Puede crecer en cuestión de horas.", "Necesita temperaturas muy elevadas.", "Sus semillas deben congelarse antes de plantarlas."] }
};

const games = {};
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rnd = n => Array.from({ length: n }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.random() * 31 | 0]).join('');
const cur = g => g.deck.slice(g.r * PER, g.r * PER + PER);

function newGame() {
  let code; do code = rnd(4); while (games[code]);
  const cols = Object.keys(CATS).map(k => shuffle(CATS[k].items).map(n => ({ k, e: CATS[k].e, n })));
  const deck = []; for (let r = 0; r < ROUNDS; r++) cols.forEach(c => deck.push(c[r]));
  return games[code] = { code, key: crypto.randomBytes(8).toString('hex'), ph: 'lobby', r: 0, teams: {}, bids: {}, end: 0, res: null,
    deck, timer: null, cl: new Set(), at: Date.now() };
}

function snap(g, c) {
  const T = Object.values(g.teams);
  const bidders = Object.keys(g.bids).filter(id => g.bids[id].some(x => x.a > 0));
  const s = { ph: g.ph, code: g.code, r: g.r, left: Math.max(0, g.end - Date.now()),
    cards: g.ph === 'bidding' || g.ph === 'results' ? cur(g) : [],
    teams: T.map(t => ({ id: t.id, n: t.name, c: t.coins, k: t.cards.length, ...(g.ph === 'final' ? { cl: t.cards.map(x => x.e + ' ' + x.n) } : {}) })),
    nb: bidders.length, res: g.ph === 'results' ? g.res : null };
  if (c.role === 'host') { s.bidders = bidders; s.descs = {}; T.forEach(t => { if (t.desc) s.descs[t.id] = t.desc; }); }
  else { s.sent = bidders.includes(c.id); if (g.teams[c.id]) { s.my = g.teams[c.id].cards.map(x => x.e + ' ' + x.n); s.mydesc = g.teams[c.id].desc || null; } if (g.bids[c.id]) s.mine = g.bids[c.id].map(x => x.a); }
  return s;
}
function push(g) { for (const c of g.cl) c.res.write('data: ' + JSON.stringify(snap(g, c)) + '\n\n'); }

function startRound(g) {
  g.ph = 'bidding'; g.bids = {}; g.res = null; g.end = Date.now() + MS;
  clearTimeout(g.timer); g.timer = setTimeout(() => resolve(g), MS + GRACE); push(g);
}
function resolve(g) {
  if (g.ph !== 'bidding') return;
  clearTimeout(g.timer); g.ph = 'results';
  g.res = cur(g).map((card, i) => {
    const c = Object.keys(g.bids).map(id => ({ id, a: g.bids[id][i].a, t: g.bids[id][i].t })).filter(x => x.a > 0).sort((x, y) => y.a - x.a || x.t - y.t);
    if (!c.length) return { w: null, b: [] };
    const w = g.teams[c[0].id]; w.coins -= c[0].a; w.cards.push(card);
    return { w: w.id, m: c[0].a, tie: !!c[1] && c[1].a === c[0].a, b: c.map(x => [x.id, x.a]) };
  });
  push(g);
}

const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const clean = s => String(s || '').replace(/[<>]/g, '').trim().slice(0, 20);

const actions = {
  create: () => { const g = newGame(); return { code: g.code, key: g.key }; },
  check: (b, g) => ({ ok: true, ph: g.ph }),
  join: (b, g) => {
    const id = String(b.id || '').slice(0, 12), name = clean(b.name) || 'Equipo';
    if (!id) return { error: 'Falta el identificador.' };
    const t = g.teams[id];
    if (t) { if (g.ph === 'lobby') t.name = name; }
    else if (g.ph !== 'lobby') return { error: 'La subasta ya ha empezado.' };
    else if (Object.keys(g.teams).length >= MAX_TEAMS) return { error: 'La sala está llena (20 equipos).' };
    else g.teams[id] = { id, name, coins: COINS, cards: [] };
    push(g); return { ok: true };
  },
  bid: (b, g) => {
    const t = g.teams[b.id];
    if (!t || g.ph !== 'bidding' || Date.now() > g.end + GRACE) return { error: 'La ronda ya ha terminado.' };
    if (!Array.isArray(b.b) || b.b.length < PER) return { error: 'Pujas no válidas.' };
    const v = b.b.slice(0, PER).map(x => Math.max(0, Math.floor(+x) || 0));
    if (v.reduce((a, c) => a + c, 0) > t.coins) return { error: 'Te pasas de créditos.' };
    const prev = g.bids[t.id] || v.map(() => ({ a: 0, t: 0 }));
    g.bids[t.id] = v.map((a, i) => a === prev[i].a ? prev[i] : { a, t: Date.now() });
    push(g); return { ok: true };
  },
  start: (b, g) => {
    if (b.key !== g.key) return { error: 'No autorizado.' };
    if (g.ph !== 'lobby' || Object.keys(g.teams).length < 2) return { error: 'Hacen falta al menos 2 equipos.' };
    startRound(g); return { ok: true };
  },
  describe: (b, g) => {
    const t = g.teams[b.id];
    if (!t || g.ph !== 'final') return { error: 'Todavía no se puede enviar la descripción.' };
    const text = String(b.text || '').replace(/[<>]/g, '').trim().slice(0, 1500);
    if (!text) return { error: 'Escribe la descripción.' };
    t.desc = { name: String(b.name || '').replace(/[<>]/g, '').trim().slice(0, 60), text };
    push(g); return { ok: true };
  },
  close: (b, g) => { if (b.key !== g.key) return { error: 'No autorizado.' }; resolve(g); return { ok: true }; },
  next: (b, g) => {
    if (b.key !== g.key) return { error: 'No autorizado.' };
    if (g.ph !== 'results') return { error: 'Aún no ha terminado la ronda.' };
    if (g.r >= ROUNDS - 1) { g.ph = 'final'; push(g); } else { g.r++; startRound(g); }
    return { ok: true };
  }
};

const lanIPs = () => Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
let page = null;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'GET' && u.pathname === '/api/events') {
    const g = games[(u.searchParams.get('code') || '').toLowerCase()];
    const role = u.searchParams.get('role'), id = u.searchParams.get('id') || '';
    if (!g || (role === 'host' ? u.searchParams.get('key') !== g.key : !g.teams[id])) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const c = { res, role: role === 'host' ? 'host' : 'team', id };
    g.cl.add(c); res.write('data: ' + JSON.stringify(snap(g, c)) + '\n\n');
    req.on('close', () => g.cl.delete(c)); return;
  }
  if (req.method === 'GET' && u.pathname === '/api/lan') return send(res, 200, { ips: lanIPs() });
  if (req.method === 'POST' && u.pathname.startsWith('/api/')) {
    let body = ''; req.on('data', d => { body += d; if (body.length > 8000) req.destroy(); });
    req.on('end', () => {
      let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) { return send(res, 400, { error: 'Datos no válidos.' }); }
      const act = actions[u.pathname.slice(5)];
      if (!act) return send(res, 404, { error: 'No existe.' });
      const g = games[String(b.code || '').toLowerCase()];
      if (u.pathname !== '/api/create' && !g) return send(res, 404, { error: 'No existe esa subasta. Revisa el código.' });
      send(res, 200, act(b, g));
    });
    return;
  }
  if (!page) page = fs.readFileSync(path.join(__dirname, 'index.html'));
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page);
});
setInterval(() => { for (const c in games) { const g = games[c]; for (const x of g.cl) x.res.write(': ping\n\n'); if (Date.now() - g.at > 8 * 3600e3) { clearTimeout(g.timer); delete games[c]; } } }, 15000);
server.listen(PORT, () => {
  console.log('\nLa Gran Subasta está en marcha.\n');
  console.log('Presentador (en este ordenador): http://localhost:' + PORT);
  lanIPs().forEach(ip => console.log('Equipos (misma wifi):            http://' + ip + ':' + PORT));
  console.log('\nNo cierres esta ventana mientras dure la subasta.\n');
});
