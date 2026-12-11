# @gauthamzz/data_stats

Statistics of a list of numbers:

- count and total;
- mean and median;
- quartiles, and any percentile as Excel's `PERCENTILE.INC` works it out;
- smallest, largest and range;
- variance and standard deviation, for a sample and for a whole population;
- the modes;
- the percent rank of a value.

A list is passed as 8 bytes per number: the bits of an F64, little-endian. Bytes after the last whole number are ignored.

The source is generated from the `// pkg:data-stats` block in `cores/data.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Exports

- `statsSorted(xs)` puts the numbers in order from smallest to largest. The sort is stable, `-0` counts as `0`, and NaN goes last.
- `statsSummary(xs)` returns 16 numbers, in this order:
  - count, total (Kahan-compensated), mean, smallest, largest, range;
  - median, lower quartile, upper quartile, 90th percentile, 95th percentile;
  - the sum of squared differences from the mean;
  - variance for the whole group, then for a sample (NaN below 2 numbers);
  - standard deviation for the whole group, then for a sample (NaN below 2 numbers).

  An empty list gives an empty result.
- `statsPercentile(xs, p)` returns percentile `p` (0 to 100, passed as one 8-byte number). It is NaN outside 0..100 and for an empty list.
- `statsRank(xs, x)` returns the percent of the numbers below `x`. Numbers equal to `x` count as half below.
- `statsModes(xs)` returns how many times the most common numbers appear, then those numbers from smallest to largest. It is empty when no number appears twice.

The mean is kept between the smallest and largest numbers. When the total is too big to hold, the mean is worked out as the total of x / n instead. A percentile is kept between the two numbers it lies between. When the gap between them is too big to hold, the line is computed as a(1 - t) + bt.

## Laws

Proven for every input (`proof by bv`):

- `stats_key_sign`, `stats_key_order_neg`, `stats_key_order_pos`, `stats_key_neg_below_pos`: the sort key keeps the order of negatives (flipped bits), the order of positives (top bit set), and puts negatives below positives.
- `stats_next_inside`: the second index of the percentile's straight line is always inside the list and at most one past the first.

Tested on random lists (`clever test`):

- `stats_sort_ordered`: sorting gives an ordered list with the same numbers, the same number of times.
- `stats_order`: the results are in this order, and the range is largest − smallest:
  - smallest ≤ Q1 ≤ median ≤ Q3 ≤ P90 ≤ P95 ≤ largest;
  - smallest ≤ mean ≤ largest.
- `stats_count_and_exact_total`: the count is right, and the total of whole numbers is exact.
- `stats_order_free`: reversing the list doesn't change the median, the quartiles, the smallest or the largest.
- `stats_percentile_monotone`: a higher p never gives a smaller percentile. P0 is the smallest and P100 the largest.
- `stats_percentile_hits_ranks`: when the rank lands exactly on a number, the percentile is that number.
- `stats_percentile_outside`: a p outside 0..100 gives NaN.
- `stats_variance_zero_iff_equal`, `stats_variance_constant`: the variance is ≥ 0, and it is 0 exactly when all the numbers are equal.
- `stats_sample_vs_population`: the whole-group variance is ≤ the sample variance. Both come from the same sum of squares (×n and ×(n−1)), and each standard deviation is the square root of its variance.
- `stats_one_number`: one number has no sample spread.
- `stats_scale`: doubling every number exactly doubles the mean, the median and the standard deviation, and exactly quadruples the variance.
- `stats_shift`: adding a constant moves the mean and the median by that constant and leaves the variance unchanged.
- `stats_modes_right`: each mode appears `times` times, no number appears more often, and every number that appears that often is a mode.
- `stats_rank`: the rank is 0 below the smallest, 100 above the largest, between 0 and 100, and it never falls as the value rises.
- `stats_known`: worked answers, the same as Excel gives. For example, the list 2 4 4 4 5 5 7 9 has mean 5, population SD 2 and sample variance 32/7.
- `stats_huge`: the mean and percentiles are right even when the total, or a gap between two numbers, overflows.
