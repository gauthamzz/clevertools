# dev-hexdump

Hex dump of bytes, xxd style. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-hexdump.clvr`. It is generated from the `pkg:dev-hexdump` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `hexDump(b: &Bytes, start: U64): Bytes`
  The hex dump of `b`, whose first byte is at offset `start` in the file. Lines end with \n, except the last.

## Laws

1 proven, 5 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `hd_show_printable` | proven for all inputs (bv) | (see the source) |
| `hd_hex_is_the_bytes` | tested on random inputs (clever test) | The hex columns hold exactly the bytes, in order. |
| `hd_lines` | tested on random inputs (clever test) | One line per 16 bytes, each starting at its own offset. |
| `hd_offsets` | tested on random inputs (clever test) | (The offset column has 8 hex digits, so this holds for files up to 4 GB; the app shows the first 64 KB.) |
| `hd_text_column` | tested on random inputs (clever test) | The text column shows each byte as itself when it is printable, else as a dot, and every line has the same layout (78 characters for a full line, the text column shorter on the last). |
| `hd_example` | tested on random inputs (clever test) | (see the source) |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
