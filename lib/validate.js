'use strict';

const dns = require('dns').promises;
const net = require('net');

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.internal',
]);

function userError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function normalizeUrl(input) {
  let value = String(input || '').trim();
  if (!value) throw userError('Enter a website URL.');
  if (value.length > 2000) throw userError('That URL is too long.');
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  return value;
}

function isPrivateIp(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (family === 6) {
    const value = address.toLowerCase();
    if (value === '::1' || value === '::') return true;
    if (value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80')) return true;
    if (value.startsWith('::ffff:')) return isPrivateIp(value.slice(7));
    return false;
  }
  return false;
}

function hostBlocked(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith('.localhost') || host.endsWith('.local')) {
    return true;
  }
  if (net.isIP(host)) return isPrivateIp(host);
  return false;
}

async function assertPublicHttpUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw userError('Enter a valid http or https URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw userError('Enter a valid http or https URL.');
  }
  if (url.username || url.password) {
    throw userError('URLs with a username or password are not allowed.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (hostBlocked(host)) throw userError('That address is not allowed.');
  if (!net.isIP(host)) {
    let records;
    try {
      records = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      throw userError('Could not resolve that host.');
    }
    if (!records.length || records.some((record) => isPrivateIp(record.address))) {
      throw userError('That address is not allowed.');
    }
  }
  url.hash = '';
  return url.href;
}

module.exports = {
  userError,
  normalizeUrl,
  assertPublicHttpUrl,
  hostBlocked,
  isPrivateIp,
};
