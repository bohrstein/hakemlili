# Design direction: ink and mark

How Hakemli looks, and why. The tokens and components that carry it are in `packages/ui`; the rules a pull request is
held to are in `../engineering/conventions.md` ("UI"). This document is the picture those rules add up to, and the
reference for every screen that is not built yet.

## The idea

People look at outputs and mark them. That is the whole product, and it is an old gesture: a photographer's contact
sheet, with the chosen frames circled in grease pencil. The look is that sheet.

- **Paper.** A cool off-white page with near-white sheets on it.
- **Ink.** Near-black text. Every action is ink too: the primary button is black, not coloured.
- **The mark.** One highlighter yellow, and it says only two things: **where you are** (the current navigation item,
  the tab you are on, how far you have got) and **what you chose** (the answer you picked, the tile you selected).
  It is never a button and never decoration.
- **Outcomes.** Green and red mean a positive and a negative result, and nothing else.

Two themes, one system:

| Theme | Name | Used for | Why |
|---|---|---|---|
| Light | paper | Console, reports, share pages, the reviewer's home | Tables, forms and documents read best on paper; a shared report is a document |
| Dark | room | The desk, always | A neutral, dark surround is how visual media is judged: the clip must be the only colour on screen and the interface must not tint it |

The system's preference picks the theme, except that the desk carries `data-theme="dark"` on its own root and is the
room even inside a paper console.

## Type

| Role | Face | Where |
|---|---|---|
| Display | Bricolage Grotesque, slightly condensed, semibold | Page titles, section titles, the question on the desk, large figures |
| Interface | Geist | Everything else, at 14 px |
| Data | Geist Mono | Numbers in tables, money, timecodes, key caps |

A result is set as one very large condensed figure with a plain sentence beside it ("%61,2", "model-a tercih edildi").
That figure is the signature of a results page; there is one per view.

## Shape and depth

- Corners: 8 px on controls, 12 px on sheets and media, 16 px on dialogs, 6 px on key caps.
- Sheets are told apart by a hairline and a slightly lighter fill, not by shadow. Only things that float (a dialog, a
  toast) cast one.
- A control has an outline strong enough to find without its label.
- Key caps are drawn as small physical keys and sit on the control they trigger. On the desk every answer shows its key.

## The mark, the motif, the photograph

- **Mark:** a pair of frames, one of them chosen. It is the smallest picture of a pair comparison. `BrandMark`.
- **Motif:** a strip of frames with some marked. Empty, it stands where content will be (`EmptyState`). `FrameStrip`.
- **Photograph:** a contact sheet on a light table with frames circled, ticked and crossed in yellow pencil
  (`apps/web/public/brand/contact-sheet.jpg`). It fills the right half of standalone pages (sign-in first).

## Motion

Small and motivated: a state changed, so something moves once. The marker sweeps in under the tab you arrive on, a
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
| Console: studies | ![Studies](comps/web-2-studies.jpg) | Navigation is one line across the top, not a sidebar: tables and results get the full width. The current item carries the marker. The row the keyboard is on is filled and shows `Enter` |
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
  are fourteen tiles grouped by "two items side by side" and "one item"; the desk preview is a section under the form,
  not thumbnails; the audience shows only the internal team (panel and link are later phases); publishing has no
  `Enter` key and asks once in a dialog.

## How the pictures were made

With the MarketingX image tool (its default image model, 2K), one prompt per screen, each ending with the same paragraph
describing the system: the colours by value, the three faces, the corner sizes, the rule for yellow, and the mark. To
add a screen, write its content and append that paragraph; keep the words on screen in Turkish and in quotes.

## What this replaced

The first version of `packages/ui` continued the old Review Desk: dark only, IBM Plex, amber for both focus and the
primary action. It was replaced because the console and the reports are reading surfaces that want paper, because
amber doing two jobs made neither clear, and because the product had no picture of its own. Decision D-021.
