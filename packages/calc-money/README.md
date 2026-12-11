# @gauthamzz/calc_money

Exact money for everyday calculators: splitting a bill, a tip, VAT or a discount. Amounts are whole minor units (pennies, cents) and rates are parts per million (ppm), so 12.5% is `125000`. There is no floating point, and each answer is rounded once, to the nearest penny, with halves going up.

The source is generated from the `// pkg:calc-money` block in `cores/calc.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Functions

- `moneyRoundDiv(n, d)`: n / d to the nearest whole number, halves up. Gives 0 when d is 0.
- `moneyPercentOf(amount, ppm)`: that share of an amount, to the nearest penny. For example, the tip.
- `moneyAddPercent(amount, ppm)`: the amount plus that share, rounded once. For example, the total with the tip.
- `moneySplitShare(total, people, i)`: what person `i` pays (0 is the first) when `total` is split. Everyone pays `total / people`, and the first `total % people` people pay one penny more.
- `moneySplitExtra(total, people)`: how many people pay that extra penny.
- `moneyRoundUpShare(total, people, unit)`: the smallest whole number of `unit`s (100 is a whole pound) that each person can pay so the bill is covered.

`amount * (1000000 + ppm)` must stay below 2^64. If it does not, the call traps; it never wraps.

## Laws

Proven for all inputs of the stated widths (`proof by bv`, Clever's SAT-backed kernel):

- `money_round_nearest` (n: U16, d: U8): the result r is the one whole number with r·d − d/2 ≤ n < r·d + d/2. Rounding goes to the nearest, and halves go up.
- `money_round_monotone` (U16, U16, U8): a bigger amount never rounds to less.
- `money_round_shift` (U8, U8, U8): rounding (n + k·d) / d gives exactly k more than rounding n / d, so rounding never loses or invents a penny.
- `money_split_fair` (total: U32, people: U32): no share is more than one penny bigger than any other.
- `money_split_only_group` (U32, U32, U32): asking for a person outside the group (or a group of nobody) gives 0.
- `money_split_extra_first` (U32, U32, U32): the people paying the extra penny are exactly the first `moneySplitExtra` ones.
- `money_split_three`, `money_split_four` (total: U32): split three or four ways, the shares add up to exactly the total.
- `money_degenerate` (U32, U8): dividing by 0, splitting between nobody, or using a unit of 0 gives 0. It never gives a made-up answer.

Tested by `clever test` on random inputs:

- `money_split_sums_exactly`: the shares add up to exactly the total.
- `money_split_extra_count`: the number of people paying one penny more is `moneySplitExtra`.
- `money_tip_plus_bill`: bill + tip == the total with the tip. Both are rounded, and they still always agree.
- `money_percent_bounds`: 0% gives 0, 100% gives the whole amount, and a rate up to 100% never gives more than the amount.
- `money_percent_monotone`: a bigger rate or a bigger bill never gives a smaller tip.
- `money_percent_nearest`: the tip is the exact tip rounded to the nearest penny. (A `proof by bv` of this for every 64-bit product times out: 64-bit division is too big for the SAT solver, so it is only proven for the small widths of `money_round_nearest`.)
- `money_round_up_covers`: rounded-up shares are whole units, always cover the bill, and are never a whole unit more each than needed.
- `money_known`: worked examples. For instance, 15% of 10p is 1.5p, which rounds up to 2p.
