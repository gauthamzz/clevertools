# util-bytesize

File sizes in plain words (512 bytes, 12 KB, 3.4 MB, 1.2 GB), shares of a total, averages and biggest-first order, all in whole-number maths. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/util-bytesize.clvr`. It is generated from the `pkg:util-bytesize` block in CleverTools's `cores/files.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `sizeText(n: U64): Bytes`
  A size in plain words: "512 bytes", "12 KB", "3.4 MB", "15 MB", "1.2 GB". Under 10 MB and from 1 GB on, one decimal place; between, whole megabytes. The unit is picked after rounding, so 999,600 bytes is "1.0 MB", never "1000 KB" (the old JS size() said "1000 KB" there).
- `sharePermille(part: U64, total: U64): U64`
  A part's share of a total in tenths of a percent (0..1000), rounded halves up. 0 when the total is 0.
- `avgSize(total: U64, count: U64): U64`
  The average size, rounded to a whole byte (halves up). 0 for no files.
- `sizeTotal(sizes: &Bytes): U64`
  The total of n sizes given as 8-byte little-endian numbers.
- `sizeOrder(sizes: &Bytes): Bytes`
  The order to list files in, biggest first: their positions (0, 1, 2 …) as 4-byte little-endian numbers. Files of the same size keep the order they were given in. A plain merge sort.

## Laws

1 proven for all inputs, 5 checked on fixed examples, 12 tested on random inputs. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `bs_div_round_nearest` | proven for all inputs (bv) | The result is the nearest whole number to a / b, halves going up: 2·a lies within b of 2·q·b. Proven for every pair of numbers below 256 (a solver cannot finish wider division), and tested on random 64-bit pairs. |
| `bs_div_round_nearest_wide` | tested on random inputs (clever test) | The result is the nearest whole number to a / b, halves going up: 2·a lies within b of 2·q·b. Proven for every pair of numbers below 256 (a solver cannot finish wider division), and tested on random 64-bit pairs. |
| `bs_size_round_trip` | tested on random inputs (clever test) | Tested on thousands of random sizes up to 18 billion GB: reading the words back gives the real size, to within half of the last digit shown (exact for sizes under 1000 bytes) … |
| `bs_size_round_trip_small` | tested on random inputs (clever test) | Tested on thousands of random sizes up to 18 billion GB: reading the words back gives the real size, to within half of the last digit shown (exact for sizes under 1000 bytes) … |
| `bs_size_short` | tested on random inputs (clever test) | … the number in front is always below 1000, except for gigabytes (so never "1000 KB" or "1000 MB") … |
| `bs_size_short_small` | tested on random inputs (clever test) | … the number in front is always below 1000, except for gigabytes (so never "1000 KB" or "1000 MB") … |
| `bs_size_monotone` | tested on random inputs (clever test) | … and a bigger file never shows as a smaller size. |
| `bs_size_examples` | checked examples (decide) | Worked examples at every unit boundary (rounding halves up), up to the largest 64-bit size. |
| `bs_share_at_most_all` | tested on random inputs (clever test) | Tested on random sizes: a part of the total is never more than 100%, the whole is exactly 100%, and a bigger part never gets a smaller share. |
| `bs_share_whole` | tested on random inputs (clever test) | Tested on random sizes: a part of the total is never more than 100%, the whole is exactly 100%, and a bigger part never gets a smaller share. |
| `bs_share_monotone` | tested on random inputs (clever test) | Tested on random sizes: a part of the total is never more than 100%, the whole is exactly 100%, and a bigger part never gets a smaller share. |
| `bs_share_nearest` | tested on random inputs (clever test) | Tested: the share is the nearest tenth of a percent, halves up: 2·share·total lies in (2000·part − total, 2000·part + total]. |
| `bs_share_examples` | checked examples (decide) | Worked examples: 1/3 is 33.3%, 2/3 is 66.7%, exactly 0.05% rounds up to 0.1%, just under it rounds down, the whole is 100%. |
| `bs_avg_nearest` | tested on random inputs (clever test) | Tested on random totals: the average is the total divided by the number of files, rounded to the nearest byte (halves up), so n files of the average size come to the total within half a byte per file; no files gives 0. |
| `bs_avg_examples` | checked examples (decide) | Worked examples: 2.5 rounds up to 3, 4.5 up to 5, 2.33 down to 2, and no files gives 0. |
| `bs_order_sorted_stable_permutation` | tested on random inputs (clever test) | Tested on thousands of random lists: biggest first, nothing lost or repeated, ties kept in the order given. |
| `bs_order_examples` | checked examples (decide) | Worked examples: biggest first, equal sizes in the order given, sizes above 4 GB, odd and even list lengths, and the total of a list. |
| `bs_order_long` | checked examples (decide) | Long lists (7 and 300 files of sizes 0 … n−1) come out as n−1 … 0, and their total is n(n−1)/2. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Checked examples" are fixed input/output pairs evaluated by the kernel. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
