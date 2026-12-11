# @gauthamzz/money_growth

This package covers savings, investment and drawdown over time. Balances are tracked in millionths of a minor unit, so long runs never drift. Each answer is then rounded once, halves away from zero. Rates are millionths (ppm); 5% is `50_000`.

Fractional powers, such as a 12th root or a growth rate over 3.5 years, need logs. For those the package uses `mgLn` and `mgExp`: plain series written out in Clever over F64, so they need no `std.math` import. Everything else uses whole numbers.

The source is generated from the `// pkg:money-growth` block in `cores/money.clvr` by `node packages/sync.mjs`. Edit it there.

## Functions

- `mgLn(x)`, `mgExp(x)`, `mgPow(a, b)`, `mgPowLoop(a, n)` and `mgRound(x)`. `mgRound` rounds half away from zero and returns `mgNone` when the value is not finite or is too big.
- `mgCompoundMicro(start, add, ppm, k, months)`: the balance with interest added k times a year (1, 4, 12 or 365) and a deposit at the end of each month. `mgCompoundYears` does the same and also records every year-end balance.
- `mgSimpleMicro(start, ppm, months)`: the same period with no compounding.
- `mgAerBp(ppm, k)`: the yearly equivalent rate.
- `mgSavePerMonth(goal, have, ppm, months)`: the smallest whole-penny monthly saving that reaches a goal. It is found by a plain binary search over `mgReaches`.
- `mgSipMicro(monthly, ppm, months)`: a monthly investment paid in at the start of each month.
- `mgGrowthBp(start, end, milliYears)`: the yearly growth rate (CAGR) in bp.
- `mgFactor(ppm, milliYears)`, `mgScale` and `mgScaleDiv`: inflation in both directions.
- `mgDoubleTenths(ppm)` and `mgRuleTenths(72 or 114, ppm)`: doubling time, exact and by the rule of thumb.
- `mgDrawdown(pot, take, growthPpm, risePpm, rows)`: a pension drawdown, month by month. It returns months lasted, taken, grown, lost, written off and left.

## Laws

All the laws are **tested** (`clever test`, random inputs). None are proven: the bv prover does not take F64 or loops of U128 multiply-divides.

| Law | The bug it would catch |
|---|---|
| `mg_round_rule` | Rounding that is more than half a unit out, or an exact half going down. |
| `mg_examples` | Worked examples you can check against a bank: an AER of 5.12% for 5% added monthly, £1,000 at 5% monthly growing to £1,051.16, £100 a month at 12% reaching £1,280.93, and simple interest of £50. Also checks that a growth rate from nothing or over no time gives no answer. |
| `mg_compound_examples` | A wrong monthly rate for interest added once a year, every 3 months or daily, or deposits taken at the wrong time: £1,000 at 5% yearly for 2 years is £1,102.50, quarterly £1,104.49, daily for a year £1,051.27; £100 a month at 6% is £1,233.56 after a year. |
| `mg_monthly_steps` | Twelve monthly growths that do not make the yearly growth. A rise and a fall by the same rate that are not mirror images. A 100% fall that leaves something. |
| `mg_rule_examples` | A wrong rule of 72: it should give 9 years at 8% and 12 at 6%. A doubling time at 0% that is a number rather than no answer. |
| `mg_round_float` | Halves going toward zero on the negative side; a huge or NaN value turned into a number. |
| `mg_exp_edges` | exp not saturating to ∞ or 0 at the edges; 0^b that is not 0. |
| `mg_monthly_rate` | A monthly rate for interest added 1, 4 or 365 times a year that does not compound to the same yearly growth (to 10⁻¹²). |
| `mg_fixed_points` | ln 1 ≠ 0, e^0 ≠ 1, or a wrong ln 2 or e. |
| `mg_exp_ln`, `mg_ln_exp` | exp and ln that do not undo each other (to 4×10⁻¹⁵). |
| `mg_ln_product`, `mg_exp_sum` | A broken exponent split or series. |
| `mg_monotone` | ln or exp going down as its input goes up. |
| `mg_pow_whole` | A power that disagrees with repeated multiplication. |
| `mg_compound_zero` | Growth at 0%, or deposits lost or double-counted. |
| `mg_compound_years` | A yearly table that disagrees with the plain balance. |
| `mg_aer` | An AER that is not the rate at k = 1, or that shrinks when interest is added more often. |
| `mg_compound_beats_simple` | Compound interest below simple interest once an interest period has passed. |
| `mg_compound_monotone`, `mg_compound_often` | More rate, time or money giving less; adding interest more often giving less. |
| `mg_goal_examples` | A savings goal worked at the wrong monthly rate, or rounded down: £10,000 in 3 years at 3% needs £265.82 a month; £100,000 in 20 years at 6% needs £216.44. |
| `mg_goal_reached`, `mg_goal_no_interest` | A monthly saving that misses the goal, or one that is a penny more than needed. |
| `mg_sip`, `mg_sip_vs_end` | An investment worth less than was paid in; paying in earlier giving less. |
| `mg_growth_round_trip`, `mg_growth_ends` | A growth rate that does not reproduce the end value. |
| `mg_inflation_round_trip`, `mg_inflation_identity` | Forward and back not returning the amount exactly; 0% or 0 years changing it. |
| `mg_doubling` | A doubling time that does not double the money; rules of 72 and 114 more than 10% out; a higher rate taking longer. |
| `mg_drawdown_conserves` | A penny unaccounted for: pot + growth must equal taken + losses + written-off crumbs + left, exactly. Also catches yearly rows that do not add up, and a pot that is not empty when the money runs out. |
| `mg_drawdown_examples` | Hand-checkable plans: £12,000 at £1,000 a month lasts 12 months; £1,500 lasts 2 months and the last one takes only £500; a 10% yearly rise starts in year 2; £1 a month from £1,000,000 at 5% lasts the full 100 years; a 100% fall empties the pot after one month. |
| `mg_drawdown_monotone` | Taking more making the money last longer, or more growth making it last less long. |
