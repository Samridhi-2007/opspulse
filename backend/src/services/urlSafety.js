const dns = require('node:dns').promises;
const net = require('node:net');

function ipv4Number(ip) {
  return ip.split('.').reduce((n, part) => ((n * 256) + Number(part)) >>> 0, 0);
}

function isUnsafeIPv4(ip) {
  const n = ipv4Number(ip);
  const ranges = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
    ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
  ];
  return ranges.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) === (ipv4Number(base) & mask);
  });
}

function isUnsafeIPv6(ip) {
  const lower = ip.toLowerCase().split('%')[0];
  if (lower === '::' || lower === '::1') return true;
  // IPv4-mapped addresses inherit the IPv4 policy.
  const mapped = lower.match(/^(?:::ffff:)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isUnsafeIPv4(mapped[1]);
  if (/^(?:2001:0:|2001:db8:|2001:10:|2001:20:|2002:|64:ff9b:)/.test(lower)) return true;
  const first = parseInt(lower.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 // unique-local
    || (first & 0xffc0) === 0xfe80 // link-local
    || (first & 0xff00) === 0xff00 // multicast
    || (first & 0xe000) !== 0x2000; // only global 2000::/3 is allowed
}

function isUnsafeIP(ip) {
  const version = net.isIP(ip);
  return version === 4 ? isUnsafeIPv4(ip) : version === 6 ? isUnsafeIPv6(ip) : true;
}

async function validateAndResolveUrl(rawUrl) {
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw new Error('Enter a valid HTTP or HTTPS URL.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('Only HTTP/HTTPS URLs without embedded credentials are allowed.');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname === 'metadata.google.internal') {
    throw new Error('Local and cloud metadata destinations are not allowed.');
  }
  let records;
  const literalVersion = net.isIP(hostname);
  try {
    records = literalVersion ? [{ address: hostname, family: literalVersion }] : await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error('The URL hostname could not be resolved.');
  }
  if (!records.length || records.some(({ address }) => isUnsafeIP(address))) {
    throw new Error('Private, loopback, link-local, reserved, and metadata destinations are not allowed.');
  }
  return { parsed, hostname, records };
}

module.exports = { validateAndResolveUrl };
