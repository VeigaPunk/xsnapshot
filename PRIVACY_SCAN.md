# Identifier review and IPv6

The browser and API use the same exact-text publication gate. The collector's
allow-list and a person's review remain the primary controls. A clean scan is
not proof of anonymity, absence of secrets, safe provenance or authenticity.
The site never silently rewrites/redacts the selected snapshot. Correct the
source capture and reimport it; review consent must be given again.

## IPv6 gap addressed

Before this change, `2001:db8:abcd:12::7` in a snapshot string passed the gate even
though IPv4 forms were flagged. The shared scanner now checks conventional IPv6
address text in string values and object keys, including unknown fields and
JSON-escaped colons. The folder importer also uses this scanner on local
`etc/` and `applied/` config bodies. Those bodies remain local; only the original
snapshot JSON can be published.

Supported shapes include eight hexadecimal groups, one `::` compression of one
or more groups, and a final dotted IPv4 tail counting as two groups. Each hex
group is 1–4 digits; IPv4 octets are 0–255 with no ambiguous leading zeros.
Uppercase is allowed. Candidate text is bounded to 45 characters and then
structurally validated. There is no DNS, IP reputation lookup, URL visit,
telemetry, dependency or new network request.

The address portion is recognized inside bracketed URLs, before CIDR prefix
lengths, and before `%zone` identifiers (including escaped `%25` URL forms).
Zones/prefixes/ports are not themselves validated or interpreted. Findings remain
review-blocking regardless of public, private, link-local, multicast or loopback
scope; the scanner does not classify reachability or ownership. Bare `::` is
excluded because it is unspecified and frequently appears as namespace syntax,
not a host identifier. Full zero-filled address text may still be flagged.

Ordinary times, dates, package versions and common C++ namespace strings are
not IPv6 findings. A syntactically valid address-shaped label can still be a
false positive. Encodings such as arbitrary percent/base64 text, integers split
across fields, non-address hostnames and unusual concatenations are outside
this lexical check. Do not weaken the gate or assume an unlisted URL is private.
Existing published records are not automatically scanned, rewritten or deleted
by this change; publication checks apply to new requests.

## Verification

- Positive and negative grammar examples, all compression positions across
  1,184 deterministic forms, and an independent Node `isIP` comparison.
- Long non-address inputs, labels, timestamps and redaction placeholders.
- JSON keys/values, escaped separators, scoped endpoints, embedded IPv4, and
  privacy failures that never call R2 put or echo the matched address.
- A correctly sealed local config with raw IPv6 still fails review.
- Browser/Pages scenario: a complete, correctly sealed folder is blocked locally;
  direct API submission is rejected; a corrected reimport has no inherited
  consent and stores only the exact newly reviewed JSON.

Browser scenario completion is recorded by the relevant CI run, not by this
checklist. All fixtures use documentation/synthetic addresses. No personal
machine or production account is used.

Primary references reviewed 2026-11-07:
- [RFC 4291 §2.2–2.3](https://www.rfc-editor.org/rfc/rfc4291.html#section-2.2):
  conventional text forms, zero compression, embedded IPv4 and prefixes.
- [RFC 4007 §11](https://www.rfc-editor.org/rfc/rfc4007.html#section-11):
  scoped addresses and the `%zone_id` representation.
