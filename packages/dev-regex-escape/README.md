# dev-regex-escape

Escape text for a regular expression. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-regex-escape.clvr`. It is generated from the `pkg:dev-regex-escape` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `regexEscape(b: &Bytes, slash: Bool): Bytes`
  Put a \ before each special character.

## Laws

3 proven, 5 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `re_meta_exact` | proven for all inputs (bv) | The set, written a second way (as ranges of ASCII codes), so a slip in either list is caught. |
| `re_meta_slash` | proven for all inputs (bv) | Adding / only adds /. |
| `re_meta_not_letters` | proven for all inputs (bv) | No letter, digit, space or byte of a non-English letter is special, so they are never touched. |
| `re_every_special_escaped` | tested on random inputs (clever test) | (see the source) |
| `re_means_the_text` | tested on random inputs (clever test) | The pattern stands for exactly the text: read as literals it gives back the text, so two different texts never give the same pattern. |
| `re_adds_one_per_special` | tested on random inputs (clever test) | Exactly one \ is added per special character, and nothing else changes. |
| `re_plain_text_unchanged` | tested on random inputs (clever test) | Escaping text that has no special characters changes nothing. |
| `re_examples` | tested on random inputs (clever test) | (see the source) |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
