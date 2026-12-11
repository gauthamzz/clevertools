# util-unitext

Unicode text helpers that match JavaScript: UTF-8 code points, trim()/\s spaces, word characters, and capital/small letters for Latin, Greek, Cyrillic and Armenian. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/util-unitext.clvr`. It is generated from the `pkg:util-unitext` block in CleverTools's `cores/social.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `utIsSpace(cp: U32): Bool`
  Exactly the characters JavaScript's trim() and \s treat as space (ECMAScript WhiteSpace and LineTerminator).
- `utIsSep(cp: U32): Bool`
  Characters that are not part of a word: punctuation, symbols, emoji, spaces, controls, emoji joiners and style selectors. Everything else (letters, digits, accents and other marks of every script, and _) is.
- `utUpper(cp: U32): U32`
  The capital form of a small letter (other characters come back unchanged).
- `utLower(cp: U32): U32`
  The small form of a capital letter (other characters come back unchanged).
- `trimText(b: &Bytes): Bytes`
  The text with the spaces at both ends taken off (JavaScript's trim()).

## Laws

7 proven for all inputs, 1 checked on fixed examples, 2 tested on random inputs. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `ut_space_is_sep` | proven for all inputs (bv) | Proven: every space is a separator (spaces never end up inside a word) … |
| `ut_ascii_words` | proven for all inputs (bv) | … and among plain ASCII, exactly letters, digits and _ make up words. |
| `ut_upper_lower` | proven for all inputs (bv) | Proven for every code point: making a letter capital and then small again gives the letter back (when the capital is a different character), and the same the other way round … (Written with u standing for the result, so the solver sees each table once instead of one inside the other.) |
| `ut_lower_upper` | proven for all inputs (bv) | Proven for every code point: making a letter capital and then small again gives the letter back (when the capital is a different character), and the same the other way round … (Written with u standing for the result, so the solver sees each table once instead of one inside the other.) |
| `ut_case_idempotent` | proven for all inputs (bv) | … doing it twice changes nothing more, and case never turns a word character into a separator. |
| `ut_case_keeps_words` | proven for all inputs (bv) | … doing it twice changes nothing more, and case never turns a word character into a separator. |
| `ut_case_pairs` | checked examples (decide) | One case pair from every branch of the tables, checked against Unicode, and characters that must keep their case. |
| `ut_ascii_case` | proven for all inputs (bv) | Plain ASCII matches the textbook rule exactly. |
| `ut_trim_idempotent` | tested on random inputs (clever test) | Tested on random text: trimming twice is the same as once, and only spaces are taken off. |
| `ut_trim_only_spaces` | tested on random inputs (clever test) | Tested on random text: trimming twice is the same as once, and only spaces are taken off. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Checked examples" are fixed input/output pairs evaluated by the kernel. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
