// La Gran Subasta - servidor sin dependencias (Node 18+).
const os = require('os'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const ROUNDS = 20, PER = 3, MS = 30000, COINS = 100, MAX_TEAMS = 20, GRACE = 400;
const RAR = { c: 2, r: 4, e: 7, l: 11 };
const POOL = {
c:'🗡️ Daga oxidada;🥾 Botas gastadas;🕯️ Vela eterna;🧺 Cesta de mimbre;💰 Moneda antigua;🔔 Campana rota;🍞 Pan duro;🧦 Calcetín de la suerte;🌳 Tronco hueco;🗝️ Llave sin cerradura;📜 Pergamino borroso;🥄 Cuchara de plata;🪶 Pluma de cuervo;🧭 Brújula torcida;🍄 Seta curiosa;🔍 Lupa agrietada;🧪 Poción dudosa;🎲 Dado trucado;🧵 Cuerda larga;🔦 Linterna vieja;🧣 Bufanda de lana;🥕 Zanahoria dorada;⛏️ Pico mellado;🎻 Violín desafinado',
r:'🛡️ Escudo de roble;🏹 Arco élfico;📖 Libro de hechizos;💍 Anillo de cobre;🧙 Sombrero de mago;🦉 Búho mensajero;🗺️ Mapa del tesoro;🍷 Vino ancestral;✨ Varita de fresno;🔮 Bola de cristal;🧤 Guantes de sigilo;👑 Corona menor;🐴 Corcel veloz;⚗️ Elixir de fuerza;🕰️ Reloj encantado;🦴 Hueso de dragón;🎭 Máscara veneciana;🎸 Laúd del bardo',
e:'⚔️ Espada de fuego;🧿 Amuleto del ojo;🥚 Huevo de dragón;🌙 Capa lunar;💎 Gema de tormenta;🏺 Ánfora de los dioses;🔱 Tridente marino;🦄 Cuerno de unicornio;🕊️ Alas de ángel;📿 Collar de ámbar;🌋 Corazón volcánico;🎐 Campanilla astral',
l:'👑 Corona del Rey Eterno;🌟 Estrella caída;🗡️ Excalibur;🏆 Santo Grial;☀️ Orbe solar;🐲 Dragón dorado' };

const games = {};
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pts = t => t.cards.reduce((s, c) => s + RAR[c.k], 0);
const rnd = n => Array.from({ length: n }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.random() * 31 | 0]).join('');
const cur = g => g.deck.slice(g.r * PER, g.r * PER + PER);

function newGame() {
  let code; do code = rnd(4); while (games[code]);
  const all = [];
  for (const k in POOL) POOL[k].split(';').forEach(s => { const i = s.indexOf(' '); all.push({ k, e: s.slice(0, i), n: s.slice(i + 1) }); });
  return games[code] = { code, key: crypto.randomBytes(8).toString('hex'), ph: 'lobby', r: 0, teams: {}, bids: {}, end: 0, res: null,
    deck: shuffle(all).slice(0, ROUNDS * PER), timer: null, cl: new Set(), at: Date.now() };
}

function snap(g, c) {
  const T = Object.values(g.teams);
  const bidders = Object.keys(g.bids).filter(id => g.bids[id].some(x => x.a > 0));
  const s = { ph: g.ph, code: g.code, r: g.r, left: Math.max(0, g.end - Date.now()),
    cards: g.ph === 'bidding' || g.ph === 'results' ? cur(g) : [],
    teams: T.map(t => ({ id: t.id, n: t.name, c: t.coins, p: pts(t), k: t.cards.length, ...(g.ph === 'final' ? { cl: t.cards.map(x => x.e + ' ' + x.n) } : {}) })),
    nb: bidders.length, res: g.ph === 'results' ? g.res : null };
  if (c.role === 'host') s.bidders = bidders;
  else { s.sent = bidders.includes(c.id); if (g.bids[c.id]) s.mine = g.bids[c.id].map(x => x.a); }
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
    let body = ''; req.on('data', d => { body += d; if (body.length > 5000) req.destroy(); });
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
