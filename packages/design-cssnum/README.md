# design-cssnum

Signed fixed-point numbers written as short decimal text (the way CSS wants them), read back, and rounded exactly.
A value `v` with `d` decimals (0 to 6) stands for `v / 10^d`:

```clever
cssNumText(-1500i64, 3u32) == b"-1.5"
cssNumRead(b"-1.5", 3u32) == -1500i64
cnScale(3000i64, 1u64, 1600u64) == 2i64   // 3000 × 1 / 1600 = 1.875, to the nearest
```

Rounding is always to the nearest, halves away from zero (what JavaScript's `toFixed` does for exact values).
It is the number layer of the CleverTools CSS makers (box-shadow, border-radius, glass, patterns) and size
calculators (px/rem/pt, vw/vh, grid, print size): every number in their CSS comes from `cssNumText`.

Generated from `cores/design.clvr` by `packages/sync.mjs`. Edit it there.

## Exports

| Function | What it does |
|---|---|
| `cssNumText(v: I64, d: U32): Bytes` | `v / 10^d` as short text: no trailing zeros, no lone dot, never `-0`. `d` above 6 counts as 6. |
| `cssNumRead(t: &Bytes, d: U32): I64` | Reads `-1.5`, `+2`, `.25` or `3.` with `d` decimals; extra decimals are rounded. Anything else (no digit, two dots, any other character, or 10^15 units or more) gives `cssNumBad()`. |
| `cssNumBad(): I64` | The "not a number" answer of `cssNumRead`: the smallest I64. |
| `cssNumLimit(): U64` | The biggest size, in units, that `cssNumRead` accepts (10^15 − 1). |
| `cnRoundDiv(n: U64, q: U64): U64` | `n / q` to the nearest whole number, halves up; 0 when `q` is 0. Never overflows. |
| `cnScale(a: I64, m: U64, q: U64): I64` | `a × m / q` to the nearest, halves away from zero. 0 when `q` is 0. Traps if `|a| × m` does not fit in 64 bits. |

## Laws

Proven for every input of the stated width (`proof by bv`):

- `cn_round_nearest` (n: U16, q: U8): the rounded answer is never more than half a step from the exact one.
- `cn_round_monotone` (n, m: U16, q: U8): a bigger number never rounds to a smaller answer.
- `cn_round_exact` (k, q: U8): exact divisions are left alone.

The prover does not take signed numbers or byte strings, so these are tested on random inputs (`clever test`):

- `cn_scale_symmetric`: rounding −a gives exactly −(rounding a) (halves go away from zero both ways).
- `cn_round_monotone_m`, `cn_scale_monotone_m`: multiplying by more never gives less (the prover timed out on these).
- `cn_round_trip`: every number below 10^15 units is written and read back exactly, at every number of decimals.
- `cn_text_short`: the text has no trailing zero after the dot, no lone dot, and is never `-0`.
- `cn_read_rounds`: reading with one decimal fewer rounds exactly as `cnScale(v, 1, 10)` does.
- `cn_read_only_numbers`: a number with any one character put in somewhere is accepted if and only if it is still
  digits, at most one dot and a sign only at the front.
- `cn_read_examples`: fixed examples (`"-1.5"`, `".25"`, `"3."`, `"+2"`, halves, `"1.2.3"`, `"-"`, `"1e3"`, `""`, `"+"`, `"."`), the answer 0 when dividing by 0, and the halving of the biggest U64 (no overflow).
