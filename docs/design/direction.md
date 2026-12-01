# Design direction: the analysis theme

How Hakemli looks, and why. The tokens and components that carry it are in `packages/ui`; the rules a pull request is
held to are in `../engineering/conventions.md` ("UI"). This document is the picture those rules add up to, and the
reference for every screen that is not built yet.

## The idea

Hakemli is a place where people read results: shares, means, intervals, which model won. Its look is taken from a
site that does the same for AI models, artificialanalysis.ai (D-045): an interface that is almost only black and white,
so that the numbers and their colours are what the eye finds first. The look is rebuilt here with free faces and our
own tokens; nothing of that site's files, faces, marks or pictures is used.

- **Paper.** White, with sheets told apart by a hairline and 8 px corners, never by a shadow.
- **Ink.** Black text. The committed action is black too.
- **Serif titles.** Page, section and card titles are a serif at its regular weight; everything else is a grotesque.
- **Pills.** Navigation and view switches are pills on a grey track; where you are is a black pill.
- **Colour is data.** Six colours (violet, yellow, orange, mint, magenta, lime) paint the series of a chart and the
  small square before a section's title. A results card is a serif title after its square, a large figure, and bars in
  the series colour.
- **One violet.** The first data colour is also the marker: what you chose on the desk, the selected tile, what is
  done. A page may promote one action in it.
- **Outcomes.** Green and red mean a positive and a negative result, and nothing else.
- **News in plum.** A label that says something is new or changed ("Güncelleme") is set small in the accent colour.

Two skins, each with a light and a dark theme (D-051). The skin says where you are, the theme follows the system or
the person's choice:

| Look | Skin | Used for | Why |
|---|---|---|---|
| Paper | default, light | Reports, share pages, the reviewer's home, login | Tables, charts and documents read best on white; a shared report is a document |
| Room | default, dark | The desk, always | A neutral, dark surround is how visual media is judged: the clip must be the only colour on screen and the interface must not tint it |
| Day | console, light | The company console and staff ops | A work surface used all day: blue-slate neutrals, one blue, borders not shadows |
| Night | console, dark | The same, in the dark | In the spirit of the Tokyo Night editor theme |

D-045 still governs every surface that is not the console or staff ops. The console skin keeps its structure
(hairlines, six data colours, status tones green, red, amber and cyan for the state of a thing only, D-051) and changes its colours, its corners (4 px controls, 6 px
panels, 8 px dialogs) and its titles (the interface face at weight 600, smaller). The reference has no dark theme; the
room is drawn from the same greys. The system's preference picks the theme, or the person does in the account menu; the
desk carries `data-theme="dark"` and `data-skin="room"` on its own root and is the room even inside a console, day or
night, and its preview in the console is the room too.

## Type

| Role | Face | Where |
|---|---|---|
| Display | Newsreader, regular weight | Page titles, section and card titles, the question on the desk |
| Interface | Geist | Everything else, at 14 px; tables at 13 px; large figures |
| Data | Geist Mono | Numbers in tables, money, timecodes, key caps |

A result is set as one very large figure with a plain sentence beside it ("%61,2", "model-a daha çok seçildi").
That figure is the signature of a results page; there is one per view.

## Shape and depth

- Corners: 8 px on buttons, fields, cards and tables; 12 px on dialogs; full on pills; square on badges, chart bars and
  data squares; 4 px on key caps.
- Sheets are told apart by a hairline, not by shadow. Only a tab or segment lifted off its track and things that float
  (a dialog, a menu, a toast) cast one.
- Table headers sit on grey (`fill`) in the ink colour; rows are divided by a hairline.
- Key caps are drawn as small keys and sit on the control they trigger. On the desk every answer shows its key.

## The mark, the motif, the photograph

- **Logo:** a black pill with the mark and "Hakemli" in a high-contrast serif, white on it (`Brand`); in the room the
  pill is a quiet grey. Chosen from the concepts below (`logos/hakemli-pill-2.svg`): its letters are that drawing's
  outlines, its pill and squares are redrawn exactly (`packages/ui/src/logo.ts`), and it is drawn in the `brand` and
  `on-brand` tokens, so it holds on any ground.
- **Mark:** three frames on a grid of two rows, one an outline and two filled: the logo's left end. It is the tab icon
  (each app's `icon.tsx`) and `BrandMark`.
- **Motif:** a strip of frames with some marked. Empty, it stands where content will be (`EmptyState`). `FrameStrip`.
- **Photograph:** a contact sheet on a light table with frames circled, ticked and crossed in yellow pencil
  (`apps/web/public/brand/contact-sheet.jpg`). It fills the right half of standalone pages (sign-in first).

## Logo concepts

Twelve SVG concepts made with MarketingX's vector model (Recraft V4.1 Pro Vector) in three directions, after the
reference's pill logo: a black pill with the symbol and a white serif "Hakemli" (`hakemli-pill-*`), the symbol alone,
two frames with one chosen (`hakemli-symbol-*`), and the serif wordmark with a violet square (`hakemli-wordmark-*`). They
are in `logos/`, with `contact-sheet.png` showing all twelve. The user chose `hakemli-pill-2` (2026-11-24); it is the
logo now (above). Their colours are snapped to the tokens (`#000000`,
`#8842fd`); each keeps its C2PA record of how it was made. They are traced drawings on a white ground, with letter
counters drawn in white on top, so they hold on white only: the chosen one is redrawn cleanly for the product.

## Motion

Small and motivated: a state changed, so something moves once. A tab or a pill changes colour as you arrive on it, a
dialog and a toast rise a few pixels, a button sinks one pixel when pressed. 100 to 200 ms. Nothing loops, nothing
moves on scroll, and `prefers-reduced-motion` turns all of it off.

## Screens

These are generated pictures of screens that are not built yet, apart from sign-in. They fix layout, hierarchy, density and tone; they are
not pixel specifications, and where one disagrees with a rule in `conventions.md`, the rule wins. Text in them is
sample data.

### Web

| Screen | Picture | What it decides |
|---|---|---|
| Sign-in | ![Sign-in](comps/web-1-sign-in.jpg) | A narrow form column on paper, the photograph filling the other half. One field, one ink button with its key. The sign-in page at `/login` has this layout |
| Console: studies | ![Studies](comps/web-2-studies.jpg) | Navigation was one line across the top; superseded by D-051 for the console, which has a left sidebar (collapsible to a rail, a drawer on a phone) and a thin top bar with the trail. The current item carries the marker. The row the keyboard is on is filled and shows `Enter` |
| Console: new study | ![New study](comps/web-3-new-study.jpg) | A study is three choices on one page (slice, form, audience) with a summary and the one ink action beside them. No wizard, no step numbers. The chosen form tile is marked |
| Desk: a pair | ![Desk](comps/web-4-desk-pair.jpg) | The room. Media is the only colour. One task on one screen; every answer shows its key; the chosen answer is filled with the marker. The showcase at `/dev/ui` has a working copy of this layout |
| Console: results | ![Results](comps/web-5-results.jpg) | The headline figure, then one split bar (ink, grey, outlined), then a breakdown table with small difference bars in green and red. No pie chart, no card grid |
| Shared report | ![Shared report](comps/web-6-shared-report.jpg) | A document, not an app: no navigation, a reading column, the same headline figure, and example pairs with the chosen one ticked |

### Phone

| Screen | Picture | What it decides |
|---|---|---|
| Reviewer home | ![Home](comps/mobile-1-home.jpg) | Earnings first, as one large figure; then the tasks that are ready, each with its time and pay; one ink button. Three text tabs at the bottom, the current one marked |
| Desk: one item | ![Desk, single](comps/mobile-2-desk-single.jpg) | The room on a phone. The clip takes the upper half; two answers as large as a thumb, the chosen one marked. Tone is shown by a triangle as well as by colour |
| Desk: a pair | ![Desk, pair](comps/mobile-3-desk-pair.jpg) | A pair is stacked. The chosen clip gets a marker outline, and the four answers sit in a grid within reach |
| Earnings | ![Earnings](comps/mobile-4-earnings.jpg) | What can be paid, as the large figure; what is waiting; the pay day; then movements, with earned amounts in green |

### Where the pictures are wrong

- The logo's proportions drift between pictures. The mark is `BrandMark`: two equal squares, the left outlined, the
  right filled.
- In the shared report the prompt "red kite" became a bird in one pair. It is sample media.
- Phone pictures show a device frame; the app has none.
- Input outlines are lighter in the pictures than in the build. The build keeps 3:1 so a field can be found without
  its label.
- The new study (`web-3-new-study.jpg`) differs on purpose (`P1A-07`, D-032): the name is a field of its own; the forms
  are tiles behind a switch of how many items a task shows (one, two side by side, several), one layout at a time;
  each choice is a card of its own with its square; the desk preview sits in the panel beside them, above the
  summary, and a phone opens it full screen from a floating button. The desk is laid out by its own width (container
  queries, not the window's), so a preview in a narrow panel shows what that width will look like; publishing has no `Enter` key and asks once in a
  dialog. Still no wizard and no step numbers (user feedback, 2026-11-24).

## How the pictures were made

With the MarketingX image tool (its default image model, 2K), one prompt per screen, each ending with the same paragraph
describing the system: the colours by value, the three faces, the corner sizes, the rule for yellow, and the mark. To
add a screen, write its content and append that paragraph; keep the words on screen in Turkish and in quotes.

## What changed in the pictures

The pictures below were made for the first look, "ink and mark" (D-021): grey paper, a yellow marker, a condensed
grotesque for titles. The layout, hierarchy and screens they fix still hold; the colours, the serif titles, the pills
and the violet marker are now those of D-045, as `/dev/ui` shows them.

## What this replaced

D-045 replaced "ink and mark" (D-021): grey paper, a yellow highlighter that marked both where you are and what you
chose, and Bricolage Grotesque titles. The idea of the contact sheet stays in the mark, the motif and the photograph.

Before that:

The first version of `packages/ui` continued the old Review Desk: dark only, IBM Plex, amber for both focus and the
primary action. It was replaced because the console and the reports are reading surfaces that want paper, because
amber doing two jobs made neither clear, and because the product had no picture of its own. Decision D-021.
