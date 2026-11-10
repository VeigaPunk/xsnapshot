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

Matches in local `etc/` and `applied/` config bodies, `info` included, are
reported as local findings: rule and count per file, never the matched text.
Publishing then requires an explicit acknowledgement. Those bodies are never
uploaded. Matches in the exact snapshot JSON remain a hard block with no override.

## Precision exemptions for real collector captures

A genuine collector capture of an Arch Linux workstation was blocked by three
classes of false positive. Each exemption below is lexical and bounded; anything
outside its exact boundary keeps `review` severity and blocks publication.
`info` findings stay visible in the review list and do not block (`ok` depends
only on the `review` count). There is no publish-anyway override.

### systemd unit instance names are not e-mail addresses

`systemctl` listings contain template instances such as `user@1000.service` or
`app-walker@autostart.service`, which match the e-mail shape. Such a match is
recorded as an informational `systemd-unit` finding (the unit name, cut to 80
characters like every example in the review list, not blocking) instead of a `review` e-mail finding
only when **all** of these hold:

- The value is a string directly at `$.services.<key>` where `services` is an
  object (the collector's `systemctl` text). Object keys, arrays (including a
  `services` array), nested objects under `services`, and every other path keep
  the full e-mail rule.
- The match ends at whitespace or end of string, and the whole
  whitespace-delimited token (at most 255 characters, systemd's unit-name
  limit) is `name@instance.<type>`: systemd's unit-name characters
  (`A–Z a–z 0–9 : _ . -`) and `\xNN` escapes, exactly one `@`.
- `<type>` is `service`, `socket`, `timer` or `path` (instantiable unit types
  that appear in the collected listings). `target` is excluded because `.target`
  is a delegated TLD (IANA root zone list, checked 2026-11-09); `services` (a
  TLD) does not end a `.service` token. `scope`, `slice`, `mount` and other types
  are not exempt.

So `admin@example.org` in a unit description, `someone@corp.service-desk.io`,
`x@corp.service.example.com`, `user+tag@1000.service`, `admin@example.target`,
`secret@1000.service,` and any unit-shaped string outside `$.services.<key>`
still block. No real TLD among the four exempt suffixes means an exempt token
is not a deliverable address. Residual risk: instance names are chosen by the
machine owner and can carry user names (`syncthing@jane.service`), VPN or
network-profile names (`wg-quick@home-office.service`), or address-like text
(`jane@example.com.service`). They are shown as informational findings so the
person reviewing sees them, but they do not block publication. As for every
rule, the review list keeps up to 8 examples per rule and severity; the count
covers all of them, and the full listing is visible in the rendered snapshot.

### Loopback and unspecified IPv4 are informational

An IPv4 match is `info` instead of `review` when it is canonical dotted
decimal (octets 0–255, no leading zeros) and either in `127.0.0.0/8`
(loopback, RFC 1122 §3.2.1.3) or exactly `0.0.0.0` (unspecified/any). This
applies at every path. Every other address keeps `review`: public, private
(`10/8`, `172.16/12`, `192.168/16`), link-local (`169.254/16`), CGNAT
(`100.64/10`), multicast, `0.0.0.0/8` other than `0.0.0.0`, and non-canonical
loopback text such as `127.000.000.001`. Each address-shaped token is judged
separately, so a routable address next to a loopback one still blocks. IPv6
loopback `::1` is unchanged and still reviewed by the IPv6 parser.

### Package versions in `packages.largest`

Package versions often look like IPv4 (`1:1.3.4.258-1`). An IPv4-shaped token
is `info` only when it starts exactly at the version field (after an optional
`<digits>:` epoch) of one of these line shapes:

- `packages.all|explicit|foreign[i]`: `<name> <version>`.
- `packages.largest[i]`: the collector's `expac -H M '%m %n %v'` output,
  `<digits>.<2 digits> MiB <pacman name> <version>`, e.g.
  `386.43 MiB spotify 1:1.3.4.258-1`.

A second IPv4-shaped token in the same line, one in the package name, a line
that does not match the shape (other size units/precision, extra fields), any
other list under `packages`, and nested arrays stay `review`. This also
tightens the earlier rule, which made every IPv4 match in a matching
`all/explicit/foreign` line informational.

### Passwords in URLs

The `url-credential` rule (`review`) flags a password in URL userinfo:
`scheme://[user]:password@`, at any host, including `localhost` and loopback
(`postgres://app:S3cretPassw0rd@127.0.0.1:5432/app`, `redis://:pw@localhost`).
The finding never echoes the value. A colon before the first `/`, `?` or `#`
is required, so `scheme://host:port/path@x` and scp-style `user@host:path` do
not match. The collector placeholders `<redacted>`, `$VAR` and `${VAR}` as the
whole password are allowed. User and password are each bounded to 256
characters.

### Other precision fixes

- `uuid` also accepts systemd's escaped hyphen, the literal text `\x2d`, as a
  separator, so `systemd-cryptsetup@luks\x2d<uuid>.service` and
  `dev-disk-by\x2duuid-<uuid>` unit names block.
- The e-mail pattern is bounded (local part 1–64, the domain before its final label 1–253, final label
  2–63 characters) so scanning is linear: an 8 MiB dotted adversarial string
  scans in about a second instead of hours. An over-long local part still
  matches its last 64 characters.

### Residual risk

These are heuristics over text shapes, not proof of anonymity. A passing scan
does not show that unit names, descriptions, package names or versions reveal
nothing about a person or network; it only shows that no review-severity
pattern matched. Review the rendered snapshot before publishing.

## Verification

- Positive and negative grammar examples, all compression positions across
  1,184 deterministic forms, and an independent Node `isIP` comparison.
- Long non-address inputs, labels, timestamps and redaction placeholders.
- JSON keys/values, escaped separators, scoped endpoints, embedded IPv4, and
  privacy failures that never call R2 put or echo the matched address.
- A correctly sealed local config with raw IPv6 still fails review.
- `test/scan-precision.test.mjs`: observed collector shapes for the three
  exemptions publish (including through `POST /api/snapshots`), adversarial
  near-misses for each class still return `privacy_blocked`, URL credentials and
  escaped UUIDs block, and a 7.5 MB dotted string scans in bounded time.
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
