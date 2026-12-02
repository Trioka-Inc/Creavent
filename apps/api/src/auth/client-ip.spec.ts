import { clientIp } from './client-ip.js';

describe('clientIp', () => {
  it('takes the right-most entry our own proxies did not add', () => {
    expect(clientIp('203.0.113.5, 198.51.100.9, 10.0.0.4', '127.0.0.1')).toBe('198.51.100.9');
  });

  it('ignores entries a client wrote to the left of the one our proxy appended', () => {
    expect(clientIp('1.2.3.4, 198.51.100.9', '127.0.0.1')).toBe(clientIp('5.6.7.8, 198.51.100.9', '127.0.0.1'));
  });

  it('skips IPv6 and IPv4-mapped proxy addresses', () => {
    expect(clientIp('2001:db8::1, ::1, ::ffff:127.0.0.1', '::1')).toBe('2001:db8::1');
  });

  it('falls back to the socket address with no header, or only our proxies in it', () => {
    expect(clientIp(undefined, '198.51.100.20')).toBe('198.51.100.20');
    expect(clientIp('10.0.0.4, 127.0.0.1', '198.51.100.20')).toBe('198.51.100.20');
  });

  it('reads a header sent more than once', () => {
    expect(clientIp(['203.0.113.5', '198.51.100.9, 127.0.0.1'], '127.0.0.1')).toBe('198.51.100.9');
  });
});
