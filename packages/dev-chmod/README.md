# dev-chmod

Unix file permissions: 755 and rwxr-xr-x, both ways. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-chmod.clvr`. It is generated from the `pkg:dev-chmod` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `modeParse(t: &Bytes): U32`
  Read permissions written as 3 or 4 octal digits (755, 0644, 4755) or 9 letters (rwxr-xr-x), the letters optionally after a file-type letter as `ls -l` shows it (- d l b c p s). Spaces around are ignored. Gives the mode (0..4095), or 0xFFFFFFFF when it is neither.
- `modeLetters(v: U32): Bytes`
  The 9 letters of a mode, like rwxr-xr-x (s, S, t, T for the special bits).
- `modeNumber(v: U32): Bytes`
  The mode as octal digits: 3 of them (755), or 4 when a special bit is set (4755).

## Laws

7 proven, 8 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `cm_letters_roundtrip` | proven for all inputs (bv) | Every one of the 4,096 modes, written as letters and read back, is the same mode. |
| `cm_letter_canonical` | proven for all inputs (bv) | And the other way (no two spellings mean the same mode): a valid letter at position i is exactly the letter of the mode it gives, whatever the other positions hold. Proven for every letter, position and mode. |
| `cm_letter_is_its_bit` | proven for all inputs (bv) | Each letter shows exactly its own bit: read for owner is bit 400, and so on (r w x by position, or - when off). |
| `cm_octal_roundtrip` | proven for all inputs (bv) | Every mode written as 4 octal digits and read back is the same mode. |
| `cm_octal_digits` | proven for all inputs (bv) | Only the digits 0 to 7 are octal. |
| `cm_text_roundtrip` | tested on random inputs (clever test) | The same round trips through the text the app shows and reads. |
| `cm_text_with_type` | tested on random inputs (clever test) | The same round trips through the text the app shows and reads. |
| `cm_letters_text_canonical` | tested on random inputs (clever test) | Any 9 permission letters (from the letters that can stand at each place) read and written again are unchanged. |
| `cm_number_length` | tested on random inputs (clever test) | The number has 4 digits exactly when a special bit is set. |
| `cm_accepts_exactly_ls_letters` | proven for all inputs (bv) | A letter is accepted at a place exactly when ls could show it there (proven for every byte and place). |
| `cm_reads_exactly_ls_letters` | tested on random inputs (clever test) | Nine characters, some right and some wrong (wrong letters, letters at the wrong place, digits, spaces): they are read exactly when every one could stand at its place, and then they are written back unchanged. |
| `cm_rejects_wrong_letter` | tested on random inputs (clever test) | Good letters with any one byte that ls could not show at that place put in: refused. |
| `cm_rejects_wrong_digit` | tested on random inputs (clever test) | A number with any one digit swapped for a byte that is not 0-7 (or a space): refused. |
| `cm_total` | tested on random inputs (clever test) | Reading never fails on any input, spaces included: the answer is always a mode or "not permissions". |
| `cm_rejects_examples` | proven (decide, fixed examples) | Examples: empty, too short or long, 8 and 9, letters out of place, a type letter ls does not use, other control bytes around the text; and spaces, tabs and line breaks around it are fine. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
