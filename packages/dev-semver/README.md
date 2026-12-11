# dev-semver

Semantic versions (SemVer 2.0.0): read, compare, bump. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-semver.clvr`. It is generated from the `pkg:dev-semver` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `semverCheck(t: &Bytes): Bool`
  Is this a SemVer version number (1.4.2, v2.0.0-beta.1, 1.0.0+build.5)? Spaces around are allowed.
- `semverPart(t: &Bytes, k: U32): Bytes`
  One part of a version: 0 major, 1 minor, 2 patch, 3 pre-release, 4 build, 5 the version without `v`, spaces and build (as it is compared). Empty when the version is not valid.
- `semverCompare(a: &Bytes, b: &Bytes): U32`
  Which version comes first, by semver.org precedence: 0 when a is older, 1 when they are the same (build metadata is ignored), 2 when a is newer, 3 when either is not a version.
- `semverBump(t: &Bytes, k: U32): Bytes`
  The next version: k = 0 next major, 1 next minor, 2 next patch, 3 the release a pre-release leads to, 4 the next pre-release (1.2.3 → 1.2.4-0, 1.2.3-beta.1 → 1.2.3-beta.2, 1.2.3-beta → 1.2.3-beta.0). Empty when the version is not valid.

## Laws

2 proven, 25 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `sv_generated_valid` | tested on random inputs (clever test) | (see the source) |
| `sv_reflexive` | tested on random inputs (clever test) | Comparing is a total order: every version equals itself, swapping the two flips the answer, and it is transitive (if a ≤ b and b ≤ c then a ≤ c; the same for < and =). |
| `sv_antisymmetric` | tested on random inputs (clever test) | Comparing is a total order: every version equals itself, swapping the two flips the answer, and it is transitive (if a ≤ b and b ≤ c then a ≤ c; the same for < and =). |
| `sv_transitive` | tested on random inputs (clever test) | Comparing is a total order: every version equals itself, swapping the two flips the answer, and it is transitive (if a ≤ b and b ≤ c then a ≤ c; the same for < and =). |
| `sv_transitive_strict` | tested on random inputs (clever test) | Comparing is a total order: every version equals itself, swapping the two flips the answer, and it is transitive (if a ≤ b and b ≤ c then a ≤ c; the same for < and =). |
| `sv_equal_is_equivalence` | tested on random inputs (clever test) | Comparing is a total order: every version equals itself, swapping the two flips the answer, and it is transitive (if a ≤ b and b ≤ c then a ≤ c; the same for < and =). |
| `sv_same_means_same_text` | tested on random inputs (clever test) | Two versions are the same exactly when they are written the same, apart from v, spaces and build metadata. |
| `sv_numbers_in_order` | tested on random inputs (clever test) | semver.org 11.2: major, minor and patch compare as numbers, in that order (checked with 64-bit numbers). |
| `sv_small_numbers_in_order` | tested on random inputs (clever test) | semver.org 11.2: major, minor and patch compare as numbers, in that order (checked with 64-bit numbers). |
| `sv_release_after_pre` | tested on random inputs (clever test) | semver.org 11.3: a pre-release comes before its release. |
| `sv_numeric_id_first` | tested on random inputs (clever test) | semver.org 11.4: numeric identifiers come before letters; more identifiers win when the first ones are equal. |
| `sv_longer_pre_wins` | tested on random inputs (clever test) | semver.org 11.4: numeric identifiers come before letters; more identifiers win when the first ones are equal. |
| `sv_pre_numbers_compare_as_numbers` | tested on random inputs (clever test) | semver.org 11.4: numeric identifiers come before letters; more identifiers win when the first ones are equal. |
| `sv_build_ignored` | tested on random inputs (clever test) | semver.org 10: build metadata does not change the order. |
| `sv_semver_org_example` | proven (decide, fixed examples) | The example list on semver.org, in order. |
| `sv_validity_examples` | proven (decide, fixed examples) | What is and is not a version (semver.org 2 and 9: no leading zeros, no empty identifiers). |
| `sv_one_char_everywhere` | tested on random inputs (clever test) | One character, whatever it is, in each place of a version (semver.org 2, 9, 10): a number part takes only a digit; a pre-release or build identifier takes only ASCII letters, digits and -; before 1.2.3 only a space (tab, line break …), v, or a digit 1-9 that makes the major number longer, may stand. |
| `sv_bumps_are_newer` | tested on random inputs (clever test) | Every bump gives a valid version that is newer; next major/minor/patch reset the parts after them. |
| `sv_bump_patch_is_next` | tested on random inputs (clever test) | Every bump gives a valid version that is newer; next major/minor/patch reset the parts after them. |
| `sv_bump_minor_is_next` | tested on random inputs (clever test) | Every bump gives a valid version that is newer; next major/minor/patch reset the parts after them. |
| `sv_bump_major_is_next` | tested on random inputs (clever test) | Every bump gives a valid version that is newer; next major/minor/patch reset the parts after them. |
| `sv_between_release_and_next_patch` | tested on random inputs (clever test) | Strictly between a release and its next patch there are only the pre-releases of that next patch (so "next patch" really is the next one). |
| `sv_near_is_often_between` | tested on random inputs (clever test) | Strictly between a release and its next patch there are only the pre-releases of that next patch (so "next patch" really is the next one). |
| `sv_inc_is_plus_one` | tested on random inputs (clever test) | The number +1 is right for every 64-bit number, including when the digits carry (999 → 1000). |
| `sv_inc_carries` | tested on random inputs (clever test) | The number +1 is right for every 64-bit number, including when the digits carry (999 → 1000). |
| `sv_invalid_refused` | tested on random inputs (clever test) | Anything that is not a version is refused everywhere: no parts, no bumps, and comparing says 3. |
| `sv_parts_rebuild` | tested on random inputs (clever test) | Reading the parts back and joining them gives the version as compared. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
