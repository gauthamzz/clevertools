# @gauthamzz/text_decimal

Exact decimal numbers of any length, kept as ASCII text such as `-1234.5`. Nothing is rounded except where you ask for it (division). Use it to add up numbers found in text without floating-point error.

The source is generated from the `// pkg:text-decimal` block in `cores/text.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Exports

- `decTidy(x)`: reads a number the way `parseFloat` reads the start of a string (sign, digits, point, digits) and writes it tidily: no `+`, no extra zeros at the front or after the point, `0` not `-0`.
- `decIsTidy(x)`: is it already tidy?
- `decAdd(a, b)`, `decSub(a, b)`, `decNeg(a)`: exact.
- `decCmp(a, b)`: 0 less, 1 equal, 2 greater.
- `decDiv(a, n, places)`: divides by a whole number `n`, rounded to `places` decimals, an exact half away from zero.
- `decKey(a)`: bytes whose plain byte order is the order of the numbers, for sorting and map keys.

## Laws

All are checked on thousands of random examples by `clever test` (none is a bit-vector proof, since the numbers have no fixed size):

- `tidy_is_tidy`, `tidy_keeps_tidy`: tidying gives a tidy number and leaves a tidy one as it is.
- `add_matches_integers`, `cmp_matches_integers`, `div_matches_integers`: on whole numbers that fit in 64 bits, the answers are those of machine arithmetic (division rounded half away from zero).
- `add_commutes`, `add_associates`, `add_zero_and_inverse`, `add_then_take_away`: the rules of addition.
- `cmp_order`, `cmp_transitive`, `cmp_after_add`: comparing is a total order and adding the same number keeps it.
- `key_order`: comparing keys byte by byte agrees with `decCmp`.
- `div_by_one`, `div_undoes_double`, `average_between`: dividing by 1 changes nothing, (x + x) / 2 is x, and an average lies between the smallest and the biggest.
