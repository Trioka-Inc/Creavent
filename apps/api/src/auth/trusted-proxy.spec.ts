import { clientIp } from './client-ip.js';
import { trustWebProxy } from './trusted-proxy.js';

const SECRET = 'a-proxy-secret-of-at-least-32-characters';

describe('trustWebProxy', () => {
  it('uses the client address the web app sent when its secret matches', () => {
    const headers: Record<string, string | string[] | undefined> = {
      'x-forwarded-for': '203.0.113.5, 76.76.21.9',
      'x-creavent-proxy-secret': SECRET,
      'x-creavent-client-ip': '112.198.0.7',
    };
    trustWebProxy(headers, SECRET);
    expect(clientIp(headers['x-forwarded-for'], '10.0.0.4')).toBe('112.198.0.7');
  });

  it('ignores the client address without the right secret', () => {
    const headers: Record<string, string | string[] | undefined> = {
      'x-forwarded-for': '76.76.21.9',
      'x-creavent-proxy-secret': 'wrong',
      'x-creavent-client-ip': '112.198.0.7',
    };
    trustWebProxy(headers, SECRET);
    expect(clientIp(headers['x-forwarded-for'], '10.0.0.4')).toBe('76.76.21.9');
  });

  it('ignores the client address when no secret is configured', () => {
    const headers: Record<string, string | string[] | undefined> = {
      'x-forwarded-for': '76.76.21.9',
      'x-creavent-proxy-secret': '',
      'x-creavent-client-ip': '112.198.0.7',
    };
    trustWebProxy(headers, undefined);
    expect(clientIp(headers['x-forwarded-for'], '10.0.0.4')).toBe('76.76.21.9');
  });

  it('ignores a client address that is not an IP', () => {
    const headers: Record<string, string | string[] | undefined> = {
      'x-forwarded-for': '76.76.21.9',
      'x-creavent-proxy-secret': SECRET,
      'x-creavent-client-ip': 'not-an-ip',
    };
    trustWebProxy(headers, SECRET);
    expect(clientIp(headers['x-forwarded-for'], '10.0.0.4')).toBe('76.76.21.9');
  });

  it('never passes the secret or the client address on', () => {
    const headers: Record<string, string | string[] | undefined> = {
      'x-creavent-proxy-secret': SECRET,
      'x-creavent-client-ip': '112.198.0.7',
    };
    trustWebProxy(headers, SECRET);
    expect(headers['x-creavent-proxy-secret']).toBeUndefined();
    expect(headers['x-creavent-client-ip']).toBeUndefined();
  });
});
