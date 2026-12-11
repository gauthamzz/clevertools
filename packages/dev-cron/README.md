# dev-cron

Cron schedules: read the five fields and find the next run times. Pure CleverLang: bytes and numbers in, bytes and numbers out, no I/O.

The source is `src/dev-cron.clvr`. It is generated from the `pkg:dev-cron` block in CleverTools's `cores/dev.clvr` (`node packages/sync.mjs`), so the code published here is the code the app runs.

## Exports

- `cronCheck(t: &Bytes): U64`
  Is the schedule readable? 0 when it is. Else: code | field << 8 | lo << 16 | hi << 24 | parts << 32, with code 1 the wrong number of parts (parts says how many), 2 a piece of field `field` that can't be read, 3 a step of 0, 4 a value out of range or unknown, 5 a range from lo to hi that goes backwards, 9 @reboot. cronBadText gives the text the problem is in.
- `cronBadText(t: &Bytes): Bytes`
  The piece of text a cronCheck problem is about (empty when there is none).
- `cronField(t: &Bytes, f: U32): U64`
  The allowed values of field f (0 minute, 1 hour, 2 day of the month, 3 month, 4 day of the week, Sunday 0) as bits (bit v set when v is allowed), plus the top bit when the field is * or ? (any). 0 when the schedule can't be read.
- `cronValue(t: &Bytes, f: U32): U64`
  The value of one piece in field f (a number or name; 7 in the day of the week is Sunday, 0), or 0xFFFFFFFF.
- `cronText(t: &Bytes): Bytes`
  The schedule with spaces tidied and @yearly, @monthly, @weekly, @daily, @midnight and @hourly written out.
- `cronNext(t: &Bytes, now: U64): U64`
  The first time after minute `now` (minutes since 1970-01-01 00:00 on the person's own clock) that the schedule runs, in the same minutes. 0xFFFFFFFFFFFFFFFF when it never runs (30 February) or can't be read.

## Laws

2 proven, 18 tested. Run `clever prove` and `clever test` on the source to check them.

| Law | Status | What it says |
|---|---|---|
| `cr_date_roundtrip` | tested on random inputs (clever test) | Day numbers and dates match one to one (every day up to the year 11 million). |
| `cr_date_valid` | tested on random inputs (clever test) | Every date is a real date (month 1..12, day within the month). |
| `cr_month_lengths` | tested on random inputs (clever test) | The day after the last day of a month is the 1st of the next month (so month lengths and leap years agree). |
| `cr_year_lengths` | tested on random inputs (clever test) | The day after the last day of a month is the 1st of the next month (so month lengths and leap years agree). |
| `cr_known_dates` | proven (decide, fixed examples) | The day after the last day of a month is the 1st of the next month (so month lengths and leap years agree). |
| `cr_day_rule` | proven for all inputs (bv) | The cron day rule, written from the crontab manual: if both day fields are limited, a day runs when EITHER matches; if only one is limited, only that one counts; if neither is, every day runs. |
| `cr_bad_text_needs_five_parts` | tested on random inputs (clever test) | A schedule without exactly five parts has no single bad piece to point at. |
| `cr_next_is_later_and_matches` | tested on random inputs (clever test) | The next time is always later than now, and matches every field. |
| `cr_next_is_first` | tested on random inputs (clever test) | Fast == plain: it is the first such minute. Checked against a plain search that works out each day's date afresh and tries every minute of every matching day, for 800 days. |
| `cr_list_is_exact` | tested on random inputs (clever test) | Reading: a list of values allows exactly those values; a range with a step allows exactly lo, lo+step, … ≤ hi. |
| `cr_range_step_is_exact` | tested on random inputs (clever test) | (see the source) |
| `cr_names_examples` | tested on random inputs (clever test) | Names mean their numbers, in any case; 7 and 0 are both Sunday; * is "any"; a range going backwards is refused. |
| `cr_rejects_examples` | tested on random inputs (clever test) | Names mean their numbers, in any case; 7 and 0 are both Sunday; * is "any"; a range going backwards is refused. |
| `cr_field_bounds` | tested on random inputs (clever test) | Each field's whole range, as crontab(5) gives it (minute 0-59, hour 0-23, day 1-31, month 1-12, weekday 0-7 with 7 = Sunday), is read as exactly those values; one past either end is refused, as the value at fault. |
| `cr_one_char_minute` | tested on random inputs (clever test) | One character as the minute, whatever it is: a digit is a minute; a letter or _ is a word that is not a minute (code 4); * and ? mean any minute; a space or line break leaves only 4 parts (code 1); anything else can't be read (code 2). |
| `cr_bad_text_is_the_piece` | tested on random inputs (clever test) | The problem text is exactly the piece at fault; a good schedule has none. |
| `cr_good_has_no_bad_text` | tested on random inputs (clever test) | (see the source) |
| `cr_unreadable_is_empty` | tested on random inputs (clever test) | A schedule that can't be read has no fields and never runs. |
| `cr_value_examples` | tested on random inputs (clever test) | One piece: numbers in range, and names in any case (JAN = 1, SUN = 0 and 7 = Sunday too). |
| `cr_next_examples` | tested on random inputs (clever test) | The next runs of some well-known schedules. |

"Proven for all inputs" laws are checked by Clever's SAT-backed kernel for every possible value. "Tested" laws are checked on random inputs (1,000 per law in CleverTools's build).

License: MIT.
