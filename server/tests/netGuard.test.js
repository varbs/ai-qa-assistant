import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isBlockedAddress, checkUrl, checkHost } from '../src/live/netGuard.js';
import { startGuardProxy } from '../src/live/proxy.js';

test('private, local, link-local and metadata addresses are blocked', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1',
    '::1', '::', 'fe80::1', 'fd00:ec2::254', 'fc00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::a9fe:a9fe', 'ff02::1']) {
    assert.ok(isBlockedAddress(ip), ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '2606:4700::1111']) assert.ok(!isBlockedAddress(ip), ip);
});

const fakeDns = (map) => async (host) => {
  if (!(host in map)) throw new Error('ENOTFOUND');
  return map[host].map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
};

test('checkUrl blocks local names, private IPs, DNS that points inside, and bad schemes', async () => {
  const lookup = fakeDns({ 'shop.example.com': ['93.184.216.34'], 'sneaky.example.com': ['93.184.216.34', '10.0.0.5'] });
  const opts = { allowlist: [], lookup };
  assert.equal((await checkUrl('https://shop.example.com/login', opts)).ok, true);
  for (const url of ['http://localhost:3001', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data',
    'http://intranet/', 'http://build.corp/', 'https://sneaky.example.com/', 'file:///etc/passwd', 'ftp://shop.example.com', 'https://user:pw@shop.example.com/']) {
    const r = await checkUrl(url, opts);
    assert.equal(r.ok, false, url);
  }
  assert.match((await checkUrl('https://sneaky.example.com/', opts)).reason, /private or local address \(10\.0\.0\.5\)/);
  assert.match((await checkUrl('https://nowhere.example.com/', opts)).reason, /could not be found/);
});

test('an admin allow-list entry lets one local host:port through', async () => {
  const r = await checkHost('127.0.0.1', '4400', { allowlist: ['127.0.0.1:4400'] });
  assert.equal(r.ok, true);
  assert.equal((await checkHost('127.0.0.1', '4401', { allowlist: ['127.0.0.1:4400'] })).ok, false);
});

test('the proxy refuses blocked hosts and forwards allowed ones to the checked IP', async () => {
  const site = http.createServer((req, res) => res.end(`hello ${req.headers.host}`));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const port = site.address().port;
  const blocked = [];
  const proxy = await startGuardProxy({ allowlist: [`127.0.0.1:${port}`], onBlocked: (b) => blocked.push(b) });
  const get = (url) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: proxy.port, path: url, headers: { host: new URL(url).host } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
  const ok = await get(`http://127.0.0.1:${port}/x`);
  assert.equal(ok.status, 200);
  assert.match(ok.body, /hello/);
  const no = await get('http://127.0.0.1:9/secret');
  assert.equal(no.status, 403);
  assert.equal(blocked.length, 1);
  await proxy.close();
  site.close();
});
