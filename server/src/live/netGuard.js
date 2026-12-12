import dns from 'node:dns/promises';
import net from 'node:net';

// Blocks requests to our own machine and internal networks (SSRF protection).
// Every address is checked after the DNS lookup, so a public name that points
// at an internal address is blocked too.

const BLOCKED_NAMES = [/^localhost$/, /\.localhost$/, /\.local$/, /\.internal$/, /\.intranet$/, /\.lan$/, /\.home$/, /\.corp$/, /\.home\.arpa$/, /^metadata\./];

function ipv4ToInt(ip) {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}
function inV4Range(ip, base, bits) {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}
const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
];

// Expands an IPv6 address to 8 groups of 16 bits.
function ipv6Groups(ip) {
  let address = ip.toLowerCase().split('%')[0];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (v4) {
    const n = ipv4ToInt(v4[1]);
    address = address.replace(v4[1], `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`);
  }
  const [head, tail] = address.split('::');
  const a = head ? head.split(':') : [];
  const b = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const fill = tail === undefined ? [] : new Array(8 - a.length - b.length).fill('0');
  return [...a, ...fill, ...b].map((g) => parseInt(g || '0', 16));
}

/** True for loopback, private, link-local, metadata, multicast and other non-public addresses. */
export function isBlockedAddress(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return V4_BLOCKED.some(([base, bits]) => inV4Range(ip, base, bits));
  if (kind !== 6) return true;
  const g = ipv6Groups(ip);
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::/96): check the IPv4 part.
  if ((g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) || (g[0] === 0x64 && g[1] === 0xff9b)) {
    const v4 = `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
    return isBlockedAddress(v4);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local (includes AWS fd00:ec2::254)
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return false;
}

/** Host[:port] entries an admin allowed in LIVE_URL_ALLOWLIST, such as "127.0.0.1:4400". */
export function readAllowlist(value = process.env.LIVE_URL_ALLOWLIST ?? '') {
  return value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}
export function isAllowlisted(hostname, port, allowlist) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return allowlist.includes(host) || allowlist.includes(`${host}:${port}`);
}

export function blockedHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (net.isIP(host)) return isBlockedAddress(host) ? 'is a private or local address' : '';
  if (!host.includes('.')) return 'is an internal hostname';
  if (BLOCKED_NAMES.some((re) => re.test(host))) return 'is an internal hostname';
  return '';
}

/**
 * Checks a host before connecting. Returns { ok, reason, address } where address is the
 * checked IP to connect to (pinned, so DNS cannot change it afterwards).
 */
export async function checkHost(hostname, port, { allowlist = readAllowlist(), lookup = dns.lookup } = {}) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowed = isAllowlisted(host, port, allowlist);
  if (!allowed) {
    const reason = blockedHostname(host);
    if (reason) return { ok: false, reason: `${host} ${reason}` };
  }
  let addresses;
  try {
    addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  } catch {
    return { ok: false, reason: `${host} could not be found (DNS lookup failed)` };
  }
  if (!addresses.length) return { ok: false, reason: `${host} has no address` };
  if (!allowed) {
    const bad = addresses.find((a) => isBlockedAddress(a.address));
    if (bad) return { ok: false, reason: `${host} points to a private or local address (${bad.address})` };
  }
  return { ok: true, address: addresses[0].address };
}

/** Checks a whole URL: http(s) only, no user:password in it, and a public host. */
export async function checkUrl(raw, options) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'This is not a valid web address.' };
  }
  if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, reason: 'Only http and https addresses can be inspected.' };
  if (url.username || url.password) return { ok: false, reason: 'Addresses with a user name or password in them are not allowed.' };
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  const result = await checkHost(url.hostname, port, options);
  return result.ok ? { ok: true, url: url.href, host: url.hostname.toLowerCase() } : { ok: false, reason: `Blocked: ${result.reason}.` };
}
