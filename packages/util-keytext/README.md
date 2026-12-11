# util-keytext

Hex and Base64 / Base64url (RFC 4648) for keys and random bytes. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/util-keytext.clvr`. It is generated from the `pkg:util-keytext` block in CleverTools's `cores/safety.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `hexEncode(b: &Bytes, upper: Bool): Bytes`
  Bytes as hex: two characters a byte.
- `hexDecode(t: &Bytes): Bytes`
  Hex back to bytes. Spaces and line breaks are skipped; anything else that is not hex, or an odd number of hex characters, gives no bytes at all.
- `b64Encode(b: &Bytes, url: Bool): Bytes`
  Bytes as Base64. Standard Base64 pads with = to a multiple of 4 characters; Base64url has no padding.
- `b64Decode(t: &Bytes): Bytes`
  Base64 or Base64url back to bytes. Padding (=), spaces and line breaks are skipped; any other character gives no bytes at all. Leftover bits at the end are dropped, as RFC 4648 §3.5 allows.

## Laws

6 proven for all inputs, 2 checked on fixed examples, 5 tested on random inputs. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `kt_hex_digit_round_trip` | proven for all inputs (bv) | Proven for every value: each 4-bit value has a character, and reading it back gives the value, in either case. |
| `kt_hex_digit_alphabet` | proven for all inputs (bv) | Proven: small letters give only 0-9 and a-f, and capitals are exactly the small ones made capital. |
| `kt_hex_only_hex` | proven for all inputs (bv) | Proven: only the 22 hex characters are read as hex. |
| `kt_b64_char_round_trip` | proven for all inputs (bv) | Proven for every 6-bit value and both alphabets: the character reads back as the same value (so no two values share a character). |
| `kt_b64_url_alphabet` | proven for all inputs (bv) | Proven: the URL-safe alphabet uses only letters, digits, - and _, which never need escaping in a web address. |
| `kt_b64_alphabets_agree` | proven for all inputs (bv) | Proven: the two alphabets differ only for the values 62 and 63. |
| `kt_hex_round_trip` | tested on random inputs (clever test) | Tested on thousands of random keys: decoding what we encode gives back exactly the same bytes … |
| `kt_b64_round_trip` | tested on random inputs (clever test) | Tested on thousands of random keys: decoding what we encode gives back exactly the same bytes … |
| `kt_hex_length` | tested on random inputs (clever test) | … the length is exact: 2 hex characters a byte; 4 Base64 characters for every 3 bytes (rounded up), and Base64url is the same without the = padding … |
| `kt_b64_length` | tested on random inputs (clever test) | … the length is exact: 2 hex characters a byte; 4 Base64 characters for every 3 bytes (rounded up), and Base64url is the same without the = padding … |
| `kt_alphabets` | tested on random inputs (clever test) | … and only the right characters appear. |
| `kt_rfc4648_vectors` | checked examples (decide) | The test vectors printed in RFC 4648 §10. |
| `kt_more_vectors` | checked examples (decide) | More vectors (checked against node's Buffer): high bits, every padding length in both alphabets, and decoding. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Checked examples" are fixed input/output pairs evaluated by the kernel. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
