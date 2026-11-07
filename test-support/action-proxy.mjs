import { createServer, request } from 'node:http';
import { once } from 'node:events';

/** Test-only loopback proxy. WebKit cannot fulfill mocked redirect responses.
 * Serve the real local Pages app through a test origin so a synthetic redirect
 * is an actual HTTP response with the same origin as the action request.
 * There is no arbitrary upstream, public listener or production route.
 */
export async function actionProxy({ method, path }) {
  let redirected = false, forwarded = 0;
  const server = createServer((incoming, outgoing) => {
    if (!incoming.url?.startsWith('/') || incoming.url.startsWith('//')) {
      outgoing.writeHead(400).end(); return;
    }
    if (incoming.url === '/__unexpected_action_target') {
      forwarded++; incoming.resume(); outgoing.writeHead(200, { 'content-type': 'application/json' }).end('{}'); return;
    }
    if (!redirected && incoming.method === method && incoming.url === path) {
      redirected = true; incoming.resume();
      outgoing.writeHead(307, { location: '/__unexpected_action_target', 'cache-control': 'no-store' }).end(); return;
    }
    const upstream = request({
      host: '127.0.0.1', port: 8788, method: incoming.method, path: incoming.url,
      headers: { ...incoming.headers, host: '127.0.0.1:8788' },
    }, response => { outgoing.writeHead(response.statusCode, response.headers); response.pipe(outgoing); });
    upstream.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    incoming.on('aborted', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    get forwarded() { return forwarded; },
    get redirected() { return redirected; },
    async close() { const closed = new Promise(resolve => server.close(resolve)); server.closeAllConnections(); await closed; },
  };
}
