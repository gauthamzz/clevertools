# @gauthamzz/calc_decimal

Plain decimal text and exact scaled whole numbers. `decimalScaled(b"86.4", 2) == 8640` reads a price as pennies. `decimalText(8640, 2) == b"86.40"` writes it back. Use it to bring numbers typed by a person into exact integer maths without going through floating point.

The source is generated from the `// pkg:calc-decimal` block in `cores/calc.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Functions

- `decimalScaled(s, scale)`: reads digits with at most one dot (`"12"`, `"86.40"`, `".5"`, `"1."`) as a whole number of 1/10^scale units. Digits after `scale` decimals are rounded, with halves going up. It gives `decimalBad()` for anything else: a sign, a letter, a second dot, no digits, a scale over 9, or an answer of 10^18 or more.
- `decimalText(n, scale)`: n / 10^scale with exactly `scale` decimals, and always at least one digit before the dot.
- `decimalBad()`: the "not a number" value, 2^64 − 1.

## Laws (all tested by `clever test`)

- `decimal_round_trip`: writing a number and reading it back gives the same number, for every scale from 0 to 9.
- `decimal_fewer_digits_round`: reading with one decimal fewer rounds to the nearest, with halves going up.
- `decimal_whole_scaled`: a whole number read with 3 decimals is exactly 1000 times bigger.
- `decimal_refuses_junk`: any text the reader accepts is only digits with at most one dot. This is tested on noisy text made of digits, dots, signs, letters and spaces.
- `decimal_known`: worked examples, including `"86.405"` → 8641 and `"86.404999"` → 8640.
