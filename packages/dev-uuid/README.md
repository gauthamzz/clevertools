# dev-uuid

UUID version 4 and 7 (RFC 9562) from given random bytes. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-uuid.clvr`. It is generated from the `pkg:dev-uuid` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `uuidBytes(rnd: &Bytes, ms: U64, ver: U32): Bytes`
  The 16 bytes of a UUID: version 7 when `ver` is 7 (the first 6 bytes are `ms`, the time in milliseconds), else version 4. The other bits come from `rnd` (16 random bytes; missing ones count as 0).
- `uuidText(b: &Bytes, upper: Bool, dashes: Bool): Bytes`
  A UUID's bytes as text: 8-4-4-4-12 hex digits, in capitals when `upper`, without dashes when not `dashes`.

## Laws

4 proven, 8 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `uu_version_nibble` | proven for all inputs (bv) | The version nibble is exactly the version, and the other four bits are the random ones, unchanged. |
| `uu_variant_bits` | proven for all inputs (bv) | The variant bits are exactly 10, and the other six bits are the random ones, unchanged. |
| `uu_time_bytes` | proven for all inputs (bv) | The six time bytes hold the time exactly (any time up to the year 10889). |
| `uu_time_order` | proven for all inputs (bv) | A later time gives bigger time bytes, comparing byte by byte (so v7 UUIDs sort by time). |
| `uu_text_shape` | tested on random inputs (clever test) | The text is always 8-4-4-4-12 lower-case hex digits, the 13th digit is the version and the 17th is 8, 9, a or b. |
| `uu_text_roundtrip` | tested on random inputs (clever test) | The text holds exactly the bytes, in every style (capitals, no dashes). |
| `uu_v7_layout` | tested on random inputs (clever test) | A version 7 UUID starts with its time, and keeps all the other random bits. |
| `uu_v4_keeps_random` | tested on random inputs (clever test) | A version 4 UUID keeps all 122 random bits. |
| `uu_styles` | tested on random inputs (clever test) | Capitals and dashes change only the look: lower-casing and removing dashes gives the plain form. |
| `uu_upper_is_capitals` | tested on random inputs (clever test) | Capitals are exactly the plain text in capitals; missing random bytes count as 0. |
| `uu_short_random` | tested on random inputs (clever test) | (see the source) |
| `uu_v7_sorts_by_time` | tested on random inputs (clever test) | A later time gives a UUID that sorts later as text. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
