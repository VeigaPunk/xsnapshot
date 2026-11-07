import test from 'node:test';
import assert from 'node:assert/strict';
import { isIP } from 'node:net';
import { isIPv6Address, ipv6Addresses } from '../public/assets/ipv6.js';

const valid = ['::', '::1', '1::', '2001:DB8:0:0:8:800:200C:417A', '2001:DB8::8:800:200C:417A',
  'ABCD:EF01:2345:6789:ABCD:EF01:2345:6789', 'fe80::abcd', 'fd00:1234:5678:9abc::1',
  'ff02::1', '1:2:3:4:5:6:7::', '::1:2:3:4:5:6:7', '1:2:3:4::5:6:7',
  '::ffff:192.0.2.1', '0:0:0:0:0:ffff:192.0.2.1', '::192.0.2.1',
  'ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255'];
test('conventional IPv6 forms match the independent Node parser', () => {
  for (const address of valid) { assert.equal(isIP(address), 6, address); assert.equal(isIPv6Address(address), true, address);
    if (address !== '::') assert.deepEqual([...ipv6Addresses('[' + address + ']')], [address]);
  }
});
test('malformed addresses, excessive compression and non-addresses are not IPv6', () => {
  for (const address of ['', ':', '1:2', '12:34:56', '00:11:22:33:44:55', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7:8::', '1::2::3', ':::1', '1:::', ':1:2:3:4:5:6:7', '1:2:3:4:5:6:7:',
    '12345::1', 'gggg::1', '::ffff:256.0.2.1', '::ffff:192.00.2.1', '::ffff:192.0.2',
    '::ffff:192.0.2.1:1', '192.0.2.1::', '[2001:db8::1]', 'fe80::1%eth0', '2001:db8::/64', null, {}]) {
    assert.equal(isIPv6Address(address), false, String(address));
  }
});
test('all compression positions agree with Node across deterministic addresses', () => {
  let checked = 0;
  for (let seed = 1; seed <= 32; seed++) {
    const groups = Array.from({ length: 8 }, (_, i) => ((seed * 859 + i * 1009) % 65536).toString(16));
    const forms = [groups.join(':')];
    for (let start = 0; start < 8; start++) for (let end = start + 1; end <= 8; end++) {
      forms.push(groups.slice(0, start).join(':') + '::' + groups.slice(end).join(':'));
    }
    for (const address of forms) {
      assert.equal(isIPv6Address(address), isIP(address) === 6, address); checked++;
      if (address !== '::') assert.deepEqual([...ipv6Addresses('address=' + address)], [address]);
    }
  }
  assert.equal(checked, 1184);
});
test('scanner finds addresses in endpoints, prefixes, zones, keys and prose', () => {
  for (const [text, address] of [
    ['https://[2001:db8::1]:8443/path', '2001:db8::1'], ['fe80::abcd%enp4s0', 'fe80::abcd'],
    ['[fe80::1%25eth0]:22', 'fe80::1'], ['2001:db8:abcd::/64', '2001:db8:abcd::'],
    ['The endpoint is 2001:db8::1.', '2001:db8::1'], ['address:2001:db8::1', '2001:db8::1'],
    ['(::ffff:192.0.2.1)', '::ffff:192.0.2.1'], ['"2001:db8::1":"label"', '2001:db8::1'],
  ]) assert.deepEqual([...ipv6Addresses(text)], [address], text);
});
test('ordinary labels, time strings and redaction placeholders avoid IPv6 findings', () => {
  for (const text of ['std::vector', 'std::filesystem::path', 'std::abc::def', 'namespace :: identifier',
    '2026-11-07T08:14:02Z', '12:34:56', 'libc++ 1:2.3-4', 'aa:bb:cc:dd:ee:ff', '<ipv6>', '<redacted>',
    'a'.repeat(100000) + ':' + 'b'.repeat(100000), ':'.repeat(100000)]) {
    assert.deepEqual([...ipv6Addresses(text)], [], text.slice(0, 60));
  }
});
