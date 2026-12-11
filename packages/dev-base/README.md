# dev-base

Whole numbers of any size in any base from 2 to 36. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-base.clvr`. It is generated from the `pkg:dev-base` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `baseCheck(t: &Bytes, base: U32): U64`
  0 when every character of `t` is a digit below `base` (and t is not empty); else the 1-based position of the first character that is not.
- `baseConvert(t: &Bytes, from: U32, to: U32): Bytes`
  The number written by the digits `t` in base `from`, written in base `to` (lower case, no leading zeros, "0" for zero). Empty when a base is not 2..36 or `t` is not a number in base `from`.
- `digitsGroup(t: &Bytes, n: U32, sep: U8): Bytes`
  `t` with `sep` put between every group of `n` characters, counting from the right (1234567 → 1,234,567).

## Laws

4 proven, 12 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `nb_digit_roundtrip` | proven for all inputs (bv) | Every value 0..35 has a digit, and reading that digit gives the value back. |
| `nb_digit_exact` | proven for all inputs (bv) | Every character that reads as a digit is that digit's character, in lower or upper case. |
| `nb_digit_alnum` | proven for all inputs (bv) | The digit characters are exactly 0-9, a-z and A-Z (no more, no fewer). |
| `nb_digit_case` | proven for all inputs (bv) | A capital letter means the same digit as its small letter (A = a = 10, Z = z = 35). |
| `nb_roundtrip` | tested on random inputs (clever test) | Converting to any base and back gives the same number (for every pair of bases 2..36). |
| `nb_matches_positional` | tested on random inputs (clever test) | For numbers that fit in 64 bits, the answer is exactly the textbook positional notation. |
| `nb_positional_reads_back` | tested on random inputs (clever test) | For numbers that fit in 64 bits, the answer is exactly the textbook positional notation. |
| `nb_output_canonical` | tested on random inputs (clever test) | The answer is always written the standard way: digits of the target base, lower case, no leading zeros. |
| `nb_check_finds_bad_digit` | tested on random inputs (clever test) | A digit that is too big for the base is caught, at its own position. |
| `nb_check_accepts_digits` | tested on random inputs (clever test) | (see the source) |
| `nb_group_keeps_digits` | tested on random inputs (clever test) | Grouping only adds separators: take them out and the digits are unchanged; groups are n long (the first 1..n). |
| `nb_group_sizes` | tested on random inputs (clever test) | Grouping only adds separators: take them out and the digits are unchanged; groups are n long (the first 1..n). |
| `nb_group_zero` | tested on random inputs (clever test) | A group size of 0 means no grouping: the text is unchanged. |
| `nb_rejects_bad_digit` | tested on random inputs (clever test) | Anything that is not a number in the base, or a base outside 2..36, gives an empty answer (the app shows an error). |
| `nb_rejects_bad_base` | tested on random inputs (clever test) | Anything that is not a number in the base, or a base outside 2..36, gives an empty answer (the app shows an error). |
| `nb_rejects_empty` | tested on random inputs (clever test) | An empty number, or a base outside 2..36, is refused at position 1. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
