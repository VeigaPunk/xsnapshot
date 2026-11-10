// Cloudflare _headers applies to static assets, not Pages Function responses.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "font-src 'self'", "connect-src 'self'", "base-uri 'none'", "object-src 'none'",
  "frame-src 'none'", "frame-ancestors 'none'", "form-action 'self'",
].join('; ');
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

export function securityHeaders(extra = {}) {
  const headers = new Headers(extra);
  headers.set('content-security-policy', CONTENT_SECURITY_POLICY);
  headers.set('permissions-policy', PERMISSIONS_POLICY);
  headers.set('x-frame-options', 'DENY');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'no-referrer');
  if (!headers.get('cache-control')) headers.set('cache-control', 'no-store');
  if (!headers.get('x-robots-tag')) headers.set('x-robots-tag', 'noindex, nofollow');
  return headers;
}

// Browser navigation gets a designed document. API clients, absent Accept,
// */* and explicit q=0 retain the route's smaller negotiated representation.
export function acceptsHtml(request) {
  return (request.headers.get('accept') || '').split(',').some(part => {
    const [type, ...parameters] = part.trim().toLowerCase().split(';');
    if (type.trim() !== 'text/html') return false;
    return !parameters.some(parameter => {
      const match = /^q\s*=\s*(?:"([^"]*)"|([^;]*))$/.exec(parameter.trim());
      return match && Number(match[1] ?? match[2]) === 0;
    });
  });
}
