/** Local lexical check for RFC 4291 address text. No DNS or network lookup. */
export function isIPv6Address(text) {
  if (typeof text !== 'string' || text.length < 2 || text.length > 45 || !/^[0-9a-f:.]+$/i.test(text)) return false;
  const compressed = text.includes('::');
  const halves = text.split('::');
  if (halves.length > 2) return false;
  const parts = halves.flatMap(half => half === '' ? [] : half.split(':'));
  let units = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.includes('.')) {
      if (i !== parts.length - 1 || !text.endsWith(part)) return false;
      const octets = part.split('.');
      if (octets.length !== 4 || octets.some(n => !/^(?:0|[1-9][0-9]{0,2})$/.test(n) || Number(n) > 255)) return false;
      units += 2;
    } else {
      if (!/^[0-9a-f]{1,4}$/i.test(part)) return false;
      units++;
    }
  }
  return compressed ? units < 8 : units === 8;
}

/** Bounded candidates, including addresses before %zone, /prefix or ]:port.
 * Bare :: is unspecified, not a host identifier, and commonly namespace syntax.
 * This is a best-effort identifier scan, not a parser for arbitrary encodings.
 */
export function* ipv6Addresses(text) {
  for (const match of text.matchAll(/(?<!\w)[0-9a-f:.]{2,45}(?!\w)/gi)) {
    const address = match[0].replace(/^\.+|\.+$/g, '');
    if (address !== '::' && isIPv6Address(address)) yield address;
  }
}
