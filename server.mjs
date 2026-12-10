import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const root = new URL('./public/', import.meta.url);
const types = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };

// The same public directory is served directly by Render Static Sites.
export function createApp() {
  return createServer(async (request, response) => {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    try {
      const path = new URL(request.url, 'http://localhost').pathname;
      const file = new URL('.' + (path === '/' ? '/index.html' : path), root);
      const type = types[extname(file.pathname)];
      if (!file.href.startsWith(root.href) || !type || file.pathname.includes('%')) throw new Error();
      const data = await readFile(file);
      response.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'GET' ? data : undefined);
    } catch {
      response.writeHead(404).end();
    }
  });
}

if (new URL(import.meta.url).pathname === process.argv[1]) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, process.env.HOST || '127.0.0.1', () => console.log('FaciliMate listening on port ' + port));
}
