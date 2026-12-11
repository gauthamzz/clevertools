# @gauthamzz/money_exact

Exact money arithmetic for calculators, in whole minor units (pence, cents, paise). There is no floating point.

The source is generated from the `// pkg:money-exact` block in `cores/money.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Units and the one rounding rule

| What | Type | Example |
|---|---|---|
| amounts | `U64` whole minor units | £12.34 = `1234` |
| rates | `U64` millionths (ppm) | 5% = `50_000`, 100% = `1_000_000` |
| percent answers | `I64` hundredths of a percent (bp) | 12.34% = `1234` |
| quantities | thousandths | 2.5 = `2500` |
| hours, days, weeks | hundredths | 37.5 h = `3750` |

Every answer is the exact fraction rounded once to the nearest whole unit. An exact half goes away from zero. That is half-up for amounts, which are never negative. A negative answer rounds the same way as its positive twin.

Products are taken in `U128`, so nothing overflows on the way. An answer too big for 64 bits traps; it never wraps. Dividing by zero gives `meNone`, the smallest `I64`.

## Functions

- `meMulDiv(a, b, d)`: a × b / d, rounded.
- `mePctOf(x, ppm)`: a rate's share of an amount.
- `meSalePrice(price, d, x)`: the price after a discount of d and then a further discount of x. Both are in ppm and capped at 100%. There is one rounding.
- `meMarginBp(cost, price)` and `meMarkupBp(cost, price)`: profit as a share of the price and of the cost (signed bp).
- `meMarkupPrice(cost, m)`: the selling price for a markup of m ppm.
- `meMarginOfMarkup(m)` and `meMarkupOfMargin(g)`: convert between the two rates (ppm).
- `meBreakEven(fixed, price, each)` and `meCeilDiv(a, b)`: the fewest sales that cover the fixed costs.
- `meRatio(a, b, scale)`: a / b × scale, rounded, or `meNone` when b is 0. Use it for ROAS, CTR, CPM and CPC.
- `meSimpleInterest(amount, ppm, milliYears)`: interest with no compounding.
- `meCommission(sale, ppm)`: commission on a sale.
- `mePay(amount, from, to, hours, days, weeks)`: pay per hour, day, week, month or year, converted to any other of those periods.
- `meRateFor(total, weeks, hours, perHours)`: the hourly rate that bills `total`.
- Helpers: `meDiff`, `meSigned`, `meAbs`, `meSignedBp`, `meHdiv`, `meCapPpm`, `meNear`. Law helpers: `meHalfOk`, `meShareOk`, `meSimpleOk`, `meSpread`, `meMarginNear`, `meCovers`, `meRatioOk`, `mePayTrip`.

## Laws

**Proven for every input by `proof by bv`:**

- `me_discount_bounds_proven`: for every price up to 65 535 minor units and every pair of discounts, the sale price is never above the price.
- `me_share_bounded_proven`: for every amount up to 65 535 and every rate up to 100%, the share is never more than the amount.
- `me_discount_order`: for every price up to 10¹³ minor units (£100 billion) and every pair of discounts, the two discounts give exactly the same price in either order.
- `me_discount_free`: for every price and every other discount, 100% off is free.

Wider prices are beyond what the SAT solver finishes, so the tested laws below cover them. The bv prover does not take signed words, so the signed laws are tested.

**Tested** (`clever test`, random inputs):

| Law | The bug it would catch |
|---|---|
| `me_muldiv_half` | A result more than half a unit from the exact a×b/d, such as truncating instead of rounding. |
| `me_muldiv_monotone` | A larger amount giving a smaller result, or a larger divisor giving a larger one. |
| `me_discount_bounds`, `me_discount_monotone` | A sale price above the price, or a bigger discount costing more. |
| `me_discount_none` | 0% off that is not the price. |
| `me_discount_over` | More than 100% off that is not free (a cap that shrinks or wraps the discount). |
| `me_markup_margin_round_trip`, `me_margin_markup_round_trip` | Margin and markup that do not convert both ways. |
| `me_margin_markup_prices` | A margin and a markup shown for the same price that disagree with each other. |
| `me_markup_price_back` | A price that does not carry the markup it was made with. |
| `me_margin_sign` | A loss shown as a profit, or a profit shown as a loss. |
| `me_break_even_covers` | A break-even count that does not cover the costs, or one that is more than needed. |
| `me_ratio_inverse` | A ratio that does not give back its inputs: cost per click × clicks ≠ cost. |
| `me_simple_exact` | Simple interest more than half a penny from amount × rate × time, or a half rounded down (e.g. a wrong unit for the time). |
| `me_simple_monotone`, `me_simple_years` | Interest going down as rate, time or amount go up; one year that is not the rate's share. |
| `me_pay_round_trip`, `me_pay_monotone` | Hourly → yearly → hourly not giving back the pay; more pay giving less. |
| `me_pay_example` | A wrong period length. This is a worked example: £15/h × 37.5 h × 52 weeks = £29,250 a year. |
| `me_rate_conversions_exact` | A margin↔markup conversion more than half a ppm from the exact fraction. |
| `me_no_answer` | A division by zero that gives a number instead of "no answer"; a negative ratio. |
| `me_rate_covers` | A freelance rate that does not bill the target. |
| `me_commission_half`, `me_commission_example` | A commission that is not the sale × the rate to within half a penny; a worked example: £250,000 at 1.5% is £3,750, and 20% tax on that is £750. |
| `me_commission_conserves`, `me_diff_back`, `me_signed_abs` | Commission, tax and the rest not adding up to the sale; broken sign handling. |
