# @gauthamzz/data_jsonstr

Text inside the quotes of a JSON string, written exactly as JavaScript's `JSON.stringify` writes it, plus a checker and a reader for it. `"` and `\` get a backslash. Bytes 8, 9, 10, 12 and 13 become `\b \t \n \f \r`. Every other byte below 0x20 becomes `\u00xx` in lower-case hex. Every other byte, UTF-8 letters included, is kept as it is.

The source is generated from the `// pkg:data-jsonstr` block in `cores/data.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Exports

- `jsonEscape(text: Bytes): Bytes` gives the inside of a JSON string, without the quotes.
- `jsonStrBad(s: Bytes, bareQuotes: Bool): U64` returns 0 when `s` is correct inside a JSON string. Otherwise it returns 1 plus the offset of the first mistake. A mistake is one of these:
  - a control byte;
  - a backslash without a known letter after it;
  - `\u` without 4 hex digits after it;
  - a `"` with no backslash before it (allowed when `bareQuotes` is true).
- `jsonUnescape(s: Bytes): Bytes` reads the inside of a JSON string back into text. A `😀` surrogate pair becomes one character. A lone surrogate becomes U+FFFD. Bytes that are not correct are kept as they are, so it never fails.

## Laws

Proven for every input (`proof by bv`):

- `jsonstr_escape_no_control`: no byte of any escape is a control byte.
- `jsonstr_kept_is_safe`: a byte is kept as it is only when it is not a control byte, `"` or `\`.
- `jsonstr_escape_well_formed`: every escape is a backslash and then a letter JSON knows (`u` only for the 6-byte form).
- `jsonstr_short_round_trip`: a short escape reads back as the byte it came from.
- `jsonstr_u_round_trip`: a `\u00xx` escape reads back as the byte it came from.
- `jsonstr_hex_round_trip`, `jsonstr_hex_val_range`, `jsonstr_hex4_digits`: the hex digit writer and reader are inverses, and the 4-digit reader agrees with the single-digit one.

Tested on random inputs (`clever test`):

- `jsonstr_round_trip`: `jsonUnescape(jsonEscape(x)) == x` for any bytes.
- `jsonstr_escaped_valid`: the escaped text passes `jsonStrBad` and has no raw line break or NUL in it.
- `jsonstr_only_needed`: text with nothing to escape comes out unchanged, and other text only grows.
- `jsonstr_unescape_shrinks`: reading back never makes text longer.
- `jsonstr_bad_inside`: the place of a mistake is inside the text, and allowing bare quotes never adds a mistake.
- `jsonstr_plain_reads_as_is`: text without backslashes reads back as itself.
- `jsonstr_known`: worked answers that match `JSON.stringify` and `JSON.parse`.
