# @gauthamzz/calc_numlist

Reads a list of numbers the way a person types or pastes it: `12, 15, 9`, `£1,234.50; 7`, one per line, `−5` with a real minus sign, and so on. Every number comes out in a plain form a computer can read. Anything that is not a number comes back exactly as it was typed, so you can tell the person which piece is wrong.

The source is generated from the `// pkg:calc-numlist` block in `cores/calc.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Functions

- `numlistTokens(text)`: one plain number per line. A piece that is not a number comes out as `!` followed by the piece as typed.
  - Spaces (every character JavaScript's `\s` matches, in UTF-8), new lines and semicolons always separate numbers.
  - A comma separates numbers when a number follows it (after any more separators), so `1,5` is two numbers in a list.
- `numlistNormal(piece)`: makes one typed number plain:
  - it drops the signs £, $ and € and any underscores;
  - it drops a comma that has exactly three digits after it (`1,234`);
  - it turns any other first comma into a decimal point (`1,5`);
  - it turns a leading `−` into `-`.

  The result must match `[+-]digits[.digits][e[+-]digits]`. Otherwise you get empty.

## Laws (all tested by `clever test`)

- `numlist_plain_lists`: whole numbers separated by spaces, commas, semicolons, new lines or mixtures come out one per line, unchanged.
- `numlist_output_plain`: every number that comes out uses only the characters of a plain number.
- `numlist_errors_quote_input`: every piece reported as not a number is a piece of the input, exactly as typed.
- `numlist_idempotent`: reading the output again changes nothing.
- `numlist_normal_idempotent`: making a number plain twice is the same as doing it once.
- `numlist_known`: worked examples, such as `£1,234.50` → `1234.50` and `1,a` → `!1,a`.
- `numlist_spaces_known`: every whitespace character JavaScript's `\s` matches (tab, `\v`, `\f`, `\r`, no-break space, U+1680, U+2000 to U+200A, U+202F, U+205F, U+3000, the BOM) separates numbers; look-alikes such as U+200B, `¢` and control bytes do not; and a sign (`+`, `-`, `−`) after a comma starts a new number.

The noisy-input laws run on random text made of digits, separators, signs, dots, `£`, `−`, `e`, `_` and letters, so they test real-looking input rather than random bytes.
