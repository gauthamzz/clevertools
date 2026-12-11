# util-punycode

Punycode (RFC 3492): read the "xn--" form of web addresses written in other alphabets. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/util-punycode.clvr`. It is generated from the `pkg:util-punycode` block in CleverTools's `cores/safety.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `punyLabel(label: &Bytes): Bytes`
  One label of a web address as it should be shown: "xn--mnchen-3ya" → "münchen" (UTF-8). A label that does not start with xn--, or is not valid Punycode, comes back unchanged.

## Laws

2 proven for all inputs, 1 checked on fixed examples, 3 tested on random inputs. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `pu_digit_round_trip` | proven for all inputs (bv) | Proven: every digit has a character, and the character reads back as that digit. |
| `pu_t_in_range` | proven for all inputs (bv) | Proven: the threshold is always between 1 and 26. |
| `pu_round_trip` | tested on random inputs (clever test) | Tested on thousands of random labels in many alphabets: decoding what we encode gives back the same letters. |
| `pu_unchanged_unless_xn` | tested on random inputs (clever test) | Tested on random labels: anything that is not "xn--" followed by valid, non-empty Punycode comes back exactly as it was (so a broken or plain label is never shown as different letters), and decoding never crashes. |
| `pu_unchanged_unless_valid` | tested on random inputs (clever test) | The same with "xn--" in front of random text, so the decoder's failure paths are reached too. |
| `pu_known_addresses` | checked examples (decide) | Real addresses, as every browser writes them (münchen, bücher, пример, 例え, and a fake "apple" in Cyrillic letters). |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Checked examples" are fixed input/output pairs evaluated by the kernel. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
