# @gauthamzz/text_lines

Line-by-line text tools that work on UTF-8 bytes, with no regular expressions and no floating point. A line ends at `\n` (turn `\r\n` into `\n` first). "Space" means what JavaScript's `\s` means, including no-break space and the byte-order mark.

The source is generated from the two `// pkg:text-lines` blocks in `cores/text.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Exports

- `lineTotal(t)`: how many lines (an empty text is one empty line).
- `trimLines(t, where)`: spaces off both ends (0), the start (1) or the end (2) of every line.
- `dropBlankLines(t)`: takes out lines that are empty or only spaces.
- `squeezeBlankLines(t)`: spaces off the ends of lines, at most one empty line in a row, none at the start or end.
- `dedupeLines(t, flags)` and `dedupeRemoved(t, flags)`: keeps the first of each line. Flags: 1 ignore capitals, 2 ignore spaces at the ends, 4 keep empty lines.
- `reverseLines(t)`: the last line first.
- `numberLines(t, start, sep, skip)` and `unnumberLines(t, start, sep, skip)`: adds or removes "1. " in front of each line; `skip = 1` leaves empty lines unnumbered.
- `sortLinesByKey(t, keys)`: a stable sort of the lines by 8-byte little-endian keys, one key a line.
- `shuffleLines(t, rnd, keepBlank)`: Fisher–Yates using your random bytes, 4 for each try. Give 4 × (3 × lineTotal + 64) bytes.
- `validUtf8(t)`: is it well-formed UTF-8?

Inside the package (not exported, but used by the laws): `toLo`, `toUp` and `foldCp` change case for Latin-1, Latin Extended-A, Greek and Cyrillic; `foldCp` also folds ς to σ.

## Laws

**Proven for every input (`proof by bv`):**

- `lower_keeps_nonletters`, `upper_keeps_nonletters`, `case_disjoint`: changing case never touches a character that is not a letter, and no letter is both capital and small.
- `upper_round_trip`, `lower_round_trip`, `latin1_pairs`: capital and small letters change into each other and back.
- `case_keeps_utf8_length`, `fold_keeps_utf8_length`: changing case never changes how many bytes a character takes.
- `fold_idempotent`, `fold_ignores_case`, `fold_keeps_uncased`, `space_never_folds`: folding twice is folding once, a capital and its small letter fold the same, and nothing else changes.
- `ascii_rule`: on plain English letters it is the old rule, add or take away 32.
- `times_divide_kept`: × and ÷, which sit among the accented capitals, are never changed.
- `fair_mask_is_fair`: the shuffle's mask is a run of low 1 bits that covers 0 … m-1 and is less than twice m, so each pick is fair (no modulo bias) and more than half the tries are used.

**Checked on thousands of random examples (`clever test`):**

- Trim: `trim_idempotent`, `trim_keeps_lines_and_ink` (same number of lines, every non-space character kept in order), `trim_start_then_end`, `trim_leaves_no_edge_space`.
- Blank lines: `drop_blank_idempotent`, `drop_blank_leaves_none`, `drop_blank_keeps_ink`, `squeeze_blank_idempotent`, `squeeze_blank_shape`, `squeeze_blank_keeps_lines` (lines with words kept in order, only end spaces lost; no empty line added), `squeeze_blank_one_gap` (any run of empty lines between two texts becomes exactly one).
- Dedupe: `dedupe_is_plain_rule` (the fast hash-map version gives what a slow quadratic check gives), `dedupe_idempotent`, `dedupe_keeps_order`, `dedupe_counts`, `dedupe_loses_nothing`, `dedupe_ignores_case`.
- Reverse: `reverse_twice`, `reverse_swaps_halves`.
- Numbering: `number_round_trip`, `number_each_line`, `put_int_reads_back`.
- Sort: `sort_is_plain` (merge sort equals insertion sort, ties kept in order), `sort_keys_ordered`, `sort_same_lines`.
- Shuffle: `shuffle_same_lines` (a permutation: no line lost or doubled), `shuffle_zero_turns` and `shuffle_top_stays` (the exact order for the smallest and biggest picks), `shuffle_three_one_to_one` (for three lines the 6 possible picks give the 6 different orders, one each, so every order is equally likely), `shuffle_skips_and_masks` (a word too big for a pick is skipped, and only its low bits count).
