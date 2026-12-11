# dev-query

Query strings, read and written like URLSearchParams. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-query.clvr`. It is generated from the `pkg:dev-query` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `qsEncode(b: &Bytes): Bytes`
  One name or value, written for a query string (as URLSearchParams writes it).
- `qsDecode(t: &Bytes): Bytes`
  One name or value read from a query string: + is a space, %XX is a byte; a % without two hex digits stays as it is.
- `queryCount(q: &Bytes): U64`
  How many name=value pairs the query holds (empty pieces, as in a&&b, do not count).
- `queryName(q: &Bytes, k: U64): Bytes`
  The name of pair k (decoded). Empty when there is no pair k.
- `queryValue(q: &Bytes, k: U64): Bytes`
  The value of pair k (decoded): everything after the first =, or empty when there is no =.
- `queryAppend(q: &Bytes, name: &Bytes, value: &Bytes): Bytes`
  The query with one more pair at the end: q&name=value.

## Laws

6 proven, 11 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `qs_hex_roundtrip` | proven for all inputs (bv) | (see the source) |
| `qs_hex_digits_exact` | proven for all inputs (bv) | The hex digits read are exactly 0-9, A-F and a-f, and a small letter means the same as its capital. |
| `qs_hex_lower_same` | proven for all inputs (bv) | The hex digits read are exactly 0-9, A-F and a-f, and a small letter means the same as its capital. |
| `qs_hex_byte_roundtrip` | proven for all inputs (bv) | The hex digits read are exactly 0-9, A-F and a-f, and a small letter means the same as its capital. |
| `qs_safe_is_the_standard_set` | proven for all inputs (bv) | The bytes kept as they are are exactly those outside the WHATWG URL standard's application/x-www-form-urlencoded percent-encode set, built up the way the standard builds it: C0 controls and above ~ ; then the query set (space " # < >), path set (? ` { }), userinfo set (/ : ; = @ [ \ ] ^ \|), component set ($ % & + ,) and finally ! ' ( ) ~. Proven for every byte. |
| `qs_safe_has_no_specials` | proven for all inputs (bv) | The characters kept as they are never include the ones with a meaning in a query: % + & = # and space. |
| `qs_roundtrip` | tested on random inputs (clever test) | Any name or value, written and read back, is exactly what it was (every byte, spaces, %, +, & and =). |
| `qs_roundtrip_small_hex` | tested on random inputs (clever test) | %xx codes may be written with small letters too (%e2%82%ac is the same as %E2%82%AC). |
| `qs_output_safe` | tested on random inputs (clever test) | What is written only holds safe characters, + and %XX: never a raw & = # or space that would break the query. |
| `qs_safe_unchanged` | tested on random inputs (clever test) | Safe text is left exactly as it is. |
| `qs_append_counts` | tested on random inputs (clever test) | Adding a pair to any query adds exactly one pair, keeps the ones before it, and reads back as what was added. |
| `qs_append_reads_back` | tested on random inputs (clever test) | Adding a pair to any query adds exactly one pair, keeps the ones before it, and reads back as what was added. |
| `qs_append_keeps_earlier` | tested on random inputs (clever test) | Adding a pair to any query adds exactly one pair, keeps the ones before it, and reads back as what was added. |
| `qs_first_pair_bare` | tested on random inputs (clever test) | A query built from pairs reads back as the same pairs, in order. The first pair has no & before it: a built query is exactly name=value&name=value. |
| `qs_build_then_read` | tested on random inputs (clever test) | (see the source) |
| `qs_read_examples` | tested on random inputs (clever test) | Reading is the same as the browser's rules on these examples. |
| `qs_write_examples` | tested on random inputs (clever test) | Reading is the same as the browser's rules on these examples. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
