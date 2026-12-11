# dev-codepoints

Text to Unicode code points and back (UTF-8). Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-codepoints.clvr`. It is generated from the `pkg:dev-codepoints` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `codePoints(t: &Bytes, sep: &Bytes): Bytes`
  The code point of each character of UTF-8 text, in decimal, with `sep` between them. A byte that is not part of a well-formed character counts as U+FFFD (65533), the replacement character.
- `charCount(t: &Bytes): U64`
  How many characters UTF-8 text has (each malformed byte counts as one).
- `fromCodePoints(t: &Bytes): Bytes`
  The text whose code points are the numbers in `t` (separated by anything that is not a digit). Empty when one of them is not a character code (see codesCheck).
- `codesCheck(t: &Bytes): U64`
  0 when every number in `t` is a character code; else where the first one that is not starts (1-based): above 1114111, or a surrogate 55296-57343.

## Laws

3 proven, 7 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `cp_utf8_roundtrip` | proven for all inputs (bv) | Every character's UTF-8 bytes decode back to the same character (proven for all 1,112,064 of them). |
| `cp_utf8_well_formed` | proven for all inputs (bv) | The bytes written for every character are well-formed UTF-8 by the Unicode Standard's Table 3-7, so the shortest form is always used (no overlong encodings). Proven for every character. |
| `cp_utf8_table_is_characters` | proven for all inputs (bv) | And the other way: every well-formed sequence of Table 3-7 is the encoding of exactly one character. |
| `cp_roundtrip` | tested on random inputs (clever test) | Text → codes → text gives back exactly the text, whichever separator is used. |
| `cp_one_code_per_char` | tested on random inputs (clever test) | There is one code per character: the codes are separated by exactly charCount - 1 separators. |
| `cp_ascii_codes` | tested on random inputs (clever test) | Plain ASCII: each code is the byte itself, and charCount is the length. |
| `cp_count_matches_codes` | tested on random inputs (clever test) | On any bytes at all (not only good UTF-8) there is one code per character counted. |
| `cp_bad_bytes_are_replacements` | tested on random inputs (clever test) | Bytes that can never start a character (F8-FF) each become one U+FFFD (65533). |
| `cp_reads_by_the_table` | tested on random inputs (clever test) | On any bytes (not only good UTF-8): each place that starts a well-formed character of Table 3-7 gives that character's code, and each other byte gives one U+FFFD (65533). Checked against a plain reading that uses the table itself, on bytes that mix stray continuation bytes, lead bytes and ASCII. |
| `cp_rejects` | tested on random inputs (clever test) | Numbers that are not characters are refused, at their own position. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
