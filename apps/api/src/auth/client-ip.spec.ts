import { clientIpFromForwardedFor, describeForwardedFor } from './client-ip.js';

// The client address from X-Forwarded-For with TRUSTED_PROXY_HOPS public
// proxies in front (Vercel, then Render's proxy: docs/deploy-free.md).
describe('clientIpFromForwardedFor', () => {
  it('skips our private hops, then the public proxies, and takes the next entry', () => {
    // Vercel puts the visitor in, Render's proxy adds Vercel's address, then a private hop.
    expect(clientIpFromForwardedFor('203.0.113.7, 76.76.21.9, 10.214.3.4', 1)).toBe('203.0.113.7');
    expect(clientIpFromForwardedFor('203.0.113.7, 76.76.21.9', 1)).toBe('203.0.113.7');
  });

  it('with no hops takes the right-most public entry, as before', () => {
    expect(clientIpFromForwardedFor('203.0.113.7, 76.76.21.9, 10.214.3.4', 0)).toBe('76.76.21.9');
  });

  it('never reads an entry a client prepended', () => {
    expect(clientIpFromForwardedFor('6.6.6.6, 203.0.113.7, 76.76.21.9', 1)).toBe('203.0.113.7');
    expect(clientIpFromForwardedFor('6.6.6.6, 7.7.7.7, 203.0.113.7, 76.76.21.9, 10.0.0.1', 1)).toBe('203.0.113.7');
  });

  it('finds no client when the chain is shorter than the hops', () => {
    expect(clientIpFromForwardedFor('76.76.21.9, 10.0.0.1', 1)).toBeNull();
    expect(clientIpFromForwardedFor('', 1)).toBeNull();
  });

  it('finds no client when an entry it reads is not an address', () => {
    expect(clientIpFromForwardedFor('203.0.113.7, not-an-ip', 1)).toBeNull();
    expect(clientIpFromForwardedFor('not-an-ip, 76.76.21.9', 1)).toBeNull();
  });

  it('reads IPv6 entries', () => {
    expect(clientIpFromForwardedFor('2001:db8::7, 76.76.21.9, fc00::1', 1)).toBe('2001:db8::7');
  });
});

// TEMPORARY, with LOG_FORWARDED_FOR=true: the shape of the chain, never the addresses.
describe('describeForwardedFor', () => {
  it('counts the entries and lists which positions are public, from 1 on the left', () => {
    expect(describeForwardedFor('203.0.113.7, 76.76.21.9, 10.214.3.4')).toBe('X-Forwarded-For: 3 entries, public at 1, 2');
    expect(describeForwardedFor('10.0.0.1')).toBe('X-Forwarded-For: 1 entry, public at none');
  });
});
