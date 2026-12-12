import http from 'node:http';
import net from 'node:net';
import { checkHost } from './netGuard.js';

/**
 * A small HTTP proxy that every browser request goes through.
 * It checks each host (including redirects, images and scripts), then connects to the
 * exact IP it checked. Blocked requests get a 403 and are reported to onBlocked.
 * Returns { port, close }.
 */
export async function startGuardProxy({ allowlist, lookup, onBlocked = () => {} } = {}) {
  const sockets = new Set();
  const server = http.createServer(async (req, res) => {
    // Plain http: the request line holds the full address.
    let target;
    try {
      target = new URL(req.url);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const port = Number(target.port || 80);
    const check = await checkHost(target.hostname, String(port), { allowlist, lookup });
    if (!check.ok) {
      onBlocked({ url: target.href, reason: check.reason });
      res.writeHead(403, { 'content-type': 'text/plain' }).end(`Blocked by QA Copilot: ${check.reason}`);
      return;
    }
    const headers = { ...req.headers, host: target.host };
    delete headers['proxy-connection'];
    const upstream = http.request({ host: check.address, port, method: req.method, path: target.pathname + target.search, headers, setHost: false }, (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });

  // https: the browser asks for a tunnel to host:port.
  server.on('connect', async (req, clientSocket, head) => {
    sockets.add(clientSocket);
    clientSocket.on('close', () => sockets.delete(clientSocket));
    clientSocket.on('error', () => {});
    const [host, portText] = splitHostPort(req.url);
    const check = await checkHost(host, portText, { allowlist, lookup });
    if (!check.ok) {
      onBlocked({ url: `https://${req.url}`, reason: check.reason });
      clientSocket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = net.connect(Number(portText), check.address, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    sockets.add(upstream);
    upstream.on('close', () => sockets.delete(upstream));
    upstream.on('error', () => clientSocket.destroy());
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => {
      for (const s of sockets) s.destroy();
      server.close(() => resolve());
    }),
  };
}

function splitHostPort(value) {
  const m = /^\[(.+)\]:(\d+)$/.exec(value) ?? /^([^:]+):(\d+)$/.exec(value);
  return m ? [m[1], m[2]] : [value, '443'];
}
