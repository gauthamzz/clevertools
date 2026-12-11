# dev-pick

Unbiased random strings from an alphabet (rejection sampling). Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-pick.clvr`. It is generated from the `pkg:dev-pick` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `pickChars(abc: &Bytes, n: U32, rnd: &Bytes): Bytes`
  `n` characters picked at random from `abc` (UTF-8; a character listed twice is twice as likely), using the random bytes `rnd`. When the random bytes run out first, the answer is shorter: ask again for the rest. Empty when the alphabet is empty.
- `pickCount(abc: &Bytes): U64`
  How many characters an alphabet has (UTF-8).

## Laws

2 proven, 6 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `pk_no_modulo_bias` | proven for all inputs (bv) | No modulo bias: the accepted draws are a whole number of copies of 0..m-1, so each character has exactly pkLimit(m) / m draws that give it. And fewer than m of the 65,536 draws are thrown away. |
| `pk_every_char_reachable` | proven for all inputs (bv) | No character is left out: at least the draws 0 .. m-1 are kept, one for each character. |
| `pk_only_alphabet` | tested on random inputs (clever test) | Every character of the answer is a character of the alphabet. |
| `pk_length` | tested on random inputs (clever test) | With enough random bytes, the answer has exactly n characters; it never has more. |
| `pk_is_draw_mod_size` | tested on random inputs (clever test) | Fast == plain: each accepted draw r picks character number r % m, in order (checked against a direct reading of the draws, for alphabets of one-byte characters). |
| `pk_utf8_is_draw_mod_size` | tested on random inputs (clever test) | The same for alphabets of 1- to 3-byte UTF-8 characters, checked against the characters as they were made (character k of pkUtf8(abc) is pkUtf8Char(abc[k])), so it does not rely on how the alphabet is split. |
| `pk_count_utf8` | tested on random inputs (clever test) | The same for alphabets of 1- to 3-byte UTF-8 characters, checked against the characters as they were made (character k of pkUtf8(abc) is pkUtf8Char(abc[k])), so it does not rely on how the alphabet is split. |
| `pk_skips_high_draws` | tested on random inputs (clever test) | A draw at or above the limit is skipped, never mapped (that is where the bias would come from). |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
