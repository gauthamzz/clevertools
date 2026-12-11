# CleverTools design system · v2.1 "Plain + YouTube"

Free tools that run in the browser (make a PDF smaller, turn iPhone photos into normal photos, join PDFs…). The work is done by CleverLang code compiled to WebAssembly, on the person's own computer. Nothing is uploaded.

**Who it's for:** people over 50, and anyone who wants it done without thinking. They read with glasses, they're wary of scams, and they already know one app inside out: **YouTube**.

**The idea:** keep the honesty of a plain government-style site (black text, white page, no decoration) and borrow the shape of YouTube, which they already know how to use: a search bar at the top, a row of filter chips, thumbnails with a time in the corner, a big "player" in the middle of the tool page and "Up next" beside it. It should feel familiar, not "for old people".

**It must not look like JellyKit.** JellyKit uses a mustard-yellow accent, a left sidebar of colored tool categories, and a bold black-and-mustard theme. We use none of those: navigation is YouTube-style (search plus chips on top, no category sidebar), the accent is teal, and the home page has no big marketing headline.

**The test:** a first-time visitor finishes the job in **three actions**: find the tool, give it the file, save the result.

| File | What it is |
| --- | --- |
| [`design/tokens.css`](design/tokens.css) | All values: color, type, space, shape, motion |
| [`design/components.css`](design/components.css) | Every component |
| [`design/shell.js`](design/shell.js) | Text size and light/dark switching, shared by all pages |
| [`design/specimen.html`](design/specimen.html) | The system reference: every token and component, in both themes |
| [`design/screens.html`](design/screens.html) | Working Home and Tool pages built only from the system |

---

## 1. Principles

1. **Familiar beats clever.** If YouTube already taught them a pattern (search on top, chips, thumbnail + title + small grey line, Up next), use it. Don't invent new ones.
2. **Plain words.** "Make a PDF smaller", not "Compress PDF". "Open iPhone photos on any computer", not "HEIC to JPG". Search still understands the technical word.
3. **Defaults do the work.** Choosing the file starts the job. There's no Start button. Settings live behind "Change settings", closed.
4. **The teal button does the thing.** There's exactly one teal button per screen, and it's always the main action. People learn this in one visit.
5. **Nothing moves or disappears on its own.** No toasts, tooltips, autoplay, carousels or sideways scrolling. Chips wrap onto a second line instead of scrolling.
6. **Every icon has a word.** No icon-only buttons anywhere, including the search button and the tab bar.
7. **Big enough for an unsteady hand.** Main buttons are 64px tall (80px for the one teal action). Nothing you can press is under 56px.
8. **Say it's private where they worry, once.** "Free. Your files never leave your computer." appears once per screen, under the file picker (tools without files say it in the description box). Never repeat it in bylines, loaders or result lines.
9. **Look trustworthy.** No fake numbers, no "AI-powered", no sparkles, no countdowns, no dark patterns. A scam-wary 70-year-old should find nothing to be suspicious of.

## 2. Color: "Kingfisher"

Older eyes change in known ways. The lens yellows, so **blues and purples blur together and look dimmer**, pastels wash out, and contrast sensitivity drops. So:

- **Text is near-black on white** (18:1). Grey text never goes below 7:1 on white.
- **The one accent is deep teal** (`#0B6B63`) with white text on it (6.4:1). In dark mode it becomes a light teal (`#5FD3C4`) with dark text (10.2:1). Teal-green stays clear through a yellowed lens, where blue against purple is the pair that gets confused. It isn't JellyKit's mustard, YouTube's red (which also means "error") or GOV.UK's green.
- **Never tell things apart by blue vs purple, or by color alone.** Status always comes with a word and an icon.
- **Category colors are deep and far apart in hue** (brick, raspberry, blue, olive) so thumbnails are easy to tell apart. White drawings on them are ≥ 5:1.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#FFFFFF` | `#0F0F0F` | Page |
| `--raised` | `#FFFFFF` | `#1B1B1B` | Panels, menus |
| `--soft` | `#F2F1EF` | `#272727` | Chips, description box, stage |
| `--soft-2` | `#E5E3DF` | `#363636` | Hover on soft things |
| `--line` | `#E3E1DD` | `#303030` | Dividers |
| `--line-strong` | `#8A8680` | `#8C8C8C` | Edges of controls (≥ 3:1) |
| `--ink` | `#141414` | `#F2F2F2` | Text |
| `--ink-2` | `#4E4B47` | `#C8C6C2` | Grey line under titles (≥ 7:1) |
| `--ink-3` | `#6B6863` | `#A3A09B` | Large text only (≥ 4.5:1) |
| `--accent` | `#0B6B63` | `#5FD3C4` | THE action, progress, "New" |
| `--accent-hover` | `#085A53` | `#86E0D4` | Hover on the action |
| `--on-accent` | `#FFFFFF` | `#141414` | Text on teal |
| `--accent-soft` | `#E2F3F0` | `#13302D` | Selected choice, drop target |
| `--link` | `#1F4FB0` | `#8CB4FF` | Text links only |
| `--ok` / `--ok-soft` | `#1E6B3C` / `#E5F2EA` | `#7CD69B` / `#16291D` | Done |
| `--bad` / `--bad-soft` | `#B42318` / `#FCE9E7` | `#FF8F85` / `#3A1A17` | Problem |
| `--cat-pdf` | `#B3432B` | same | PDF tools |
| `--cat-photo` | `#9C2F63` | same | Photo tools |
| `--cat-text` | `#2F56A6` | same | Writing tools |
| `--cat-day` | `#4F7A28` | same | Everyday tools |

Tokens are written once with CSS `light-dark()`, so a theme is just `color-scheme`. With `prefers-contrast: more`, every edge becomes `--ink` and grey text becomes black.

## 3. Type

**Atkinson Hyperlegible Next** (variable, 400–800) for everything. It was designed by the Braille Institute for low-vision readers: `I l 1`, `O 0` and `rn m` can't be confused. It also keeps us from looking like every Inter or Roboto site.

| Token | Default | Use |
| --- | --- | --- |
| `--t-meta` | 18px | Grey line under titles, badges, hints. The smallest anywhere. |
| `--t-body` | 22px | Body, buttons, inputs |
| `--t-title` | 24px | Tool card titles (bold) |
| `--t-h3` | 28px | Shelf headings, stage messages |
| `--t-h2` | 36px | Section headings |
| `--t-h1` | 40–56px fluid | Page titles |

- Line height 1.45 for body, 1.15 for headings. Headings get `-0.02em` tracking and `text-wrap: balance`.
- **Titles never get cut off with "…"** (YouTube clamps titles to two lines; we let them wrap).
- Numbers use `tabular-nums`.
- **Text size** switch: Normal / Large / Larger = 100 / 118 / 136%. All sizes are in `rem`, so the browser's own zoom and text settings still work on top.

## 4. Space and shape

- Space: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96px (`--s-1`…`--s-9`).
- Hit sizes: `--hit` 64px (buttons, inputs), `--hit-lg` 80px (the teal action), `--hit-sm` 56px (chips, tab bar items, the absolute minimum).
- Shapes come from YouTube: **pills** for buttons, chips and search; **rounded rectangles** (16px) for thumbnails and the stage. Where the browser supports `corner-shape: squircle`, thumbnails and the stage use smoother squircle corners.
- No drop shadows on content. Edges come from color and borders, which still work on cheap or dim screens.
- Layout: content max 90rem. No sidebar: categories are chips under the search, like YouTube. The tab bar at the bottom appears under 720px. Tool cards use container queries: wide cards stack the title under the thumbnail, narrow ones put it beside it.

## 5. Motion

Following Emil Kowalski's rules, cut down further for this audience:

| What | How | Why |
| --- | --- | --- |
| Opening a tool | The thumbnail grows into the stage (View Transitions), 320ms `--ease-out` | Shows that the place you clicked is the place you're now in. It's YouTube's mini-player idea. |
| Press | `scale(0.97)`, 140ms | Confirms the press |
| Hover (mouse only) | Background color, 150ms | Shows what's clickable |
| Stage changing state | Crossfade 200ms | Prevents a jarring swap |
| Progress | Bar follows real progress, linear | It's honest |
| Chips, search filtering, theme, text size | Instant | People use these often |

`--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`. Never `ease-in`, bounce, `transition: all` or anything growing from `scale(0)`. With `prefers-reduced-motion`, view transitions and press scaling are off.

## 6. Current trends we use, and ones we don't

| Use | Why it fits |
| --- | --- |
| `light-dark()` color tokens + `color-mix(in oklch)` for hover tints | One set of tokens. Hover shades stay even in both themes. |
| View Transitions for thumbnail → stage | Spatial continuity, the YouTube-player feeling, no JS animation library |
| Container queries on tool cards | The same card works in a grid, the Up next column or on a phone |
| `corner-shape: squircle` (progressive) | Softer, more "app-like" corners on browsers that support it |
| `prefers-contrast: more` variant | Many older users turn this on |
| Web Share with files ("Send it") | Hands the result to Mail or WhatsApp, which is what they really want to do next |
| Installable app (PWA) | "Add to Home Screen" so it opens like an app. Asked for by JellyKit users too. |

| Skip | Why |
| --- | --- |
| Glass / translucent panels (Liquid Glass) | Text over blur is harder to read |
| Bento grids, gradients, glow, grain | Decoration that competes with the job |
| Tiny grey text, ultra-thin weights | Unreadable for this audience |
| Sideways-scrolling shelves | Older users don't find the hidden part |
| AI chat as the main interface | Typing a request is harder than tapping a picture |

## 7. Words

- Talk to "you". Short sentences, sentence case.
- Buttons are a verb plus a thing: "Choose a PDF", "Save the smaller PDF", "Send it", "Do another one".
- The grey line under a title says how long it takes and whether you've used it: "PDFs · 5 seconds · You used this yesterday".
- Results use real numbers: "4.2 MB → 1.1 MB. It's 74% smaller."
- Problems say what happened and what to do next: "This file isn't a PDF. Choose a file whose name ends in .pdf."
- Banned: Oops, Whoops, Magic, Seamless, Supercharge, Unlock, AI-powered, 🚀, ✨.

## 8. Components

| Component | Class | Notes |
| --- | --- | --- |
| Masthead | `.mast` | Logo, search (pill + "Search" button with a word), "Text size" button. Sticky. On phones, search drops to its own row. |
| Display panel | `.display` | Opens under the masthead (not a pop-up): text size and Light/Dark. Stays open until closed. |
| Tab bar | `.tabbar` | Phone bottom bar: Home, Recent, All tools, Help. Icon + word. |
| Chips | `.chips` / `.chip` | Category filters. Selected = black. Wraps, never scrolls. |
| Thumbnail | `.thumb` | 16:9, category color, white drawing of what happens, time badge (`.thumb__time`), optional teal "New" (`.thumb__new`) |
| Tool card | `.card` | Thumbnail, category dot, title, grey meta line. The whole card is one link. |
| Shelf | `.shelf` | Heading + optional "See all" + card grid |
| Button | `.btn` + `--primary` (teal) / `--secondary` (outlined pill) / `--tonal` (grey pill) / `--link`, sizes `--lg` | Icon + word, always. Only one `--primary` per screen. |
| Stage | `.stage` | The tool's "player". States: `waiting`, `working`, `done`, `problem` |
| Progress | `.meter` | Big %, sentence, thick teal bar |
| Action row | `.actions` | Pills under the title, like Like / Share on YouTube |
| Description box | `.about` | Grey box: how it works, privacy, what file types |
| Up next | `.next` | Compact cards in a side column (stacked under on phones) |
| Field / choice / check | `.field`, `.choice`, `.check` | Labels above, 64px, errors in words |
| Settings | `.more` | `<details>`, closed by default |
| Notice | `.notice` + `--ok` / `--bad` / `--info` | Inline, stays put |
| Empty search | `.empty` | "Nothing matches 'xyz'. Try fewer words, like PDF or photo." + chips to try |

## 9. How tools plug in (CleverLang)

The page is plain HTML and CSS. Each tool's work is a CleverLang module compiled with `clever wasm` (or `clever js` for small ones) and run in a Web Worker, so big files never freeze the page.

```
screens (HTML + components.css)
  └─ tool-shell.js   stage: waiting → working(%) → done | problem
       └─ worker.js  loads tool.wasm, passes the file's bytes, posts progress
            └─ tool.clvr   export fun run(input: Bytes, …): Bytes
```

A tool supplies its name, category, the time it usually takes, accepted file types, defaults, the drawing for its thumbnail, and the compiled core. Everything else comes from the system.

---

## v3 "Sprout" (2026-12-09): brand and layout

The brand is the sprout mascot: a fuzzy lime blob with two leaves, from `design/brand/brand-board.webp`. Tokens are sampled from that render.

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--sprout` | `#A8D63C` | the one big button, "New" and "Best match" badges, progress fill. **Always with black text** | 10.9:1 with #141414 |
| `--sprout-deep` | `#5C8A16` | edge of lime buttons on white | 4.1:1 on white |
| `--accent` | `#356410` light / `#B5E04A` dark | green text, selected edges | 7.0:1 / 12.5:1 |
| `--night` | `#0A0A0A` | the drop banner (always night, like the board's website hero) and the dark theme | |
| `--sprout-dot` | `#3FD85B` | the dot in the wordmark "Clever•Hub" | decorative |
| `--daisy` | `#F4C431` | small highlights (sparkles) | decorative |

- **Logo:** the mascot app icon (`design/brand/app-icon.png`) and the wordmark with the sprout dot.
- **Mascot moods:** `design/brand/moods/{idle,busy,happy,oops,sleepy,wave}.png`. They are shown in the stage for working, done and problem. They are decoration only (`alt=""`), and the words always carry the meaning.
- **Desktop layout (≥1100px), YouTube-like:**
  - a sticky full-width masthead;
  - a left **guide** (Home, Recently used, All tools, Help, then "Kinds of tools" as avatar rows with counts);
  - a sticky **chip bar**, which wraps rather than scrolling sideways;
  - a night **drop banner** with the mascot;
  - then **one shelf per kind of tool** (4–5 cards and "See all N").
- **Phone:** no guide and no chip bar; the bottom tab bar gives Home, Recent, All tools and Help.
