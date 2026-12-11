# @gauthamzz/calc_bignum

Big whole numbers as decimal text, for exact answers that do not fit in 64 bits, such as 1000!. Numbers are ASCII digits, most significant first, with no leading zeros (`"0"` is zero). Inside, the library works in 4-digit limbs, so every step stays within 32-bit arithmetic. This keeps it fast in JavaScript and WebAssembly builds.

The source is generated from the `// pkg:calc-bignum` block in `cores/calc.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Functions

- `bigFactorial(n)`: n! exactly, for n up to 20000 (77,338 digits). It gives empty for larger n.
- `bigMulSmall(a, m)`: a × m for 0 ≤ m ≤ 100000. It gives empty when a is not a canonical big number.
- `bigDivSmall(a, m)`: a ÷ m rounded down, for 1 ≤ m ≤ 100000.
- `bigFromU64(x)`: the decimal text of a 64-bit number.
- `bigTrailingZeros(a)`: how many zeros the number ends with.
- `bigIsCanonical(s)`: true when s is written the standard way (digits only, no leading zero).

## Laws (all tested by `clever test`)

- `big_mul_matches_machine`: multiplying agrees with ordinary 64-bit multiplication.
- `big_div_undoes_mul`: (a × m) ÷ m == a, for numbers of any length and every m from 1 to 100000.
- `big_mul_big_carry`: multiplying by any m up to 100000 agrees with 64-bit maths, including when the carry out of the top is several limbs (`9999 × 100000`, `99999999 × 99999`).
- `big_canonical_spec`: `bigIsCanonical` means exactly "at least one digit, digits only, no leading zero unless it is `0`": the characters either side of the digits (`/` and `:`) and a leading zero are refused at the front or the end.
- `big_results_canonical`: every answer is written the standard way.
- `big_factorial_step`: (n + 1)! == (n + 1) × n!.
- `big_factorial_small_exact`: 0! to 20! match 64-bit multiplication exactly.
- `big_factorial_zeros`: n! ends in exactly n/5 + n/25 + n/125 + … zeros (Legendre's formula), for n up to 399.
- `big_refuses`: text that is not a big number, a divisor of 0, a multiplier over 100000, or a factorial over 20000 all give empty. Nothing is guessed.
- `big_factorial_known`: 25! = 15511210043330985984000000, and 1000! has 2568 digits and 249 zeros at the end.
