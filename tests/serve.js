// A tiny static server that behaves like the Vercel deploy: real files are
// served with 200, and every unknown path gets 404.html with status 404.
// Usage: node tests/serve.js [port]   (default 8405)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.argv[2]) || 8405;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8'
};

function send(res, status, file) {
  res.writeHead(status, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  const inside = file.startsWith(ROOT + path.sep);
  const hidden = /[\\/](tests|node_modules|\.git)([\\/]|$)/.test(file.slice(ROOT.length));
  if (inside && !hidden && fs.existsSync(file) && fs.statSync(file).isFile()) return send(res, 200, file);
  send(res, 404, path.join(ROOT, '404.html'));
});

if (require.main === module) server.listen(PORT, '127.0.0.1', () => console.log(`Station 404 on http://127.0.0.1:${PORT}`));
module.exports = { server, PORT };
