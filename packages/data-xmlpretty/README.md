# @gauthamzz/data_xmlpretty

Lays XML out with one tag per line, indented by depth. Only the whitespace between tags changes:

- every tag, comment, CDATA section, `<?…?>` and `<!DOCTYPE …>` (its internal subset included) is copied exactly;
- text keeps its characters, and only the spaces and line breaks at its two ends are dropped;
- an element that holds only text (or nothing) stays on one line, like `<b>x</b>` or `<x></x>`;
- quotes are respected inside tags, so `<r k='>'>` is one tag.

It never fails. Text that is not XML is laid out as well as it can be, so check the XML first if you need a verdict.

The source is generated from the `// pkg:data-xmlpretty` block in `cores/data.clvr` by `node packages/sync.mjs`. Edit it there, not here.

## Exports

- `xmlPretty(xml: Bytes, ind: U8): Bytes`: the laid-out XML, with `ind` spaces per level (0 means a tab). It ends with one line break. Empty or all-whitespace input gives empty output.

## Laws (all tested on random inputs by `clever test`)

The laws run on random bytes and on random XML-like text. That text has nested tags, attributes with `>` in quotes, text, empty tags, comments, CDATA, `<?…?>` and whitespace.

- `xmlpretty_only_layout`: removing every run of whitespace that touches a `<`, a `>` or either end gives the same result for the input and for the output. So only layout changes.
- `xmlpretty_idempotent`: laying out the output again changes nothing.
- `xmlpretty_tidy_lines`:
  - input without line breaks gives output with no blank lines;
  - the output ends with exactly one line break;
  - for whole XML, the last line (the closing root tag) is not indented.
- `xmlpretty_known`: worked answers for nesting, tabs, 4 spaces, comments, a `>` inside a quoted attribute, mixed text, CDATA, a DOCTYPE with an internal subset, empty input and an unclosed tag.
