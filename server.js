// Tiny local server for the app.
// - Serves the files, so the browser allows microphone access (it requires localhost or HTTPS).
// - Relays /m13/* to the Match13 API, which does not allow direct browser requests.
// Run: node server.js   then open http://localhost:8080
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8080;
const ROOT = __dirname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const PASS_HEADERS = ['content-type', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after'];

async function relayMatch13(req, res) {
  const target = 'https://actions.match13.com' + req.url.replace(/^\/m13/, '');
  if (req.method !== 'GET' || !/^https:\/\/actions\.match13\.com\/v1\//.test(target)) {
    res.writeHead(404); return res.end();
  }
  try {
    const key = process.env.MATCH13_KEY;
    const auth = key ? 'Bearer ' + key : req.headers.authorization;
    const upstream = await fetch(target, { headers: auth ? { Authorization: auth } : {} });
    const headers = {};
    for (const h of PASS_HEADERS) if (upstream.headers.get(h)) headers[h] = upstream.headers.get(h);
    res.writeHead(upstream.status, headers);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (e) {
    res.writeHead(502, { 'content-type': 'text/plain' });
    res.end('Match13 relay error: ' + e.message);
  }
}

http.createServer((req, res) => {
  if (req.url.startsWith('/m13/')) return relayMatch13(req, res);
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  const file = path.normalize(path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Game Strategist AI running at http://localhost:${PORT}`));
