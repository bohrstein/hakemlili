# Samples

Made-up data for trying the product on a local stack (`docs/engineering/setup.md`, "Try Phase 1a locally"). Nothing
here is real: no customer, no person, no file in a bucket.

| File | What |
|---|---|
| `destek-yanitlari.jsonl` | A manifest of 24 text items: 12 customer-support questions (`case`), each answered by `model-a` and `model-b`, with `topic`, `family`, `length` and `language` fields. Import it on a dataset with "Bilgisayarımda"; no bucket is needed |
| `urun-aciklamalari.jsonl` | A manifest of 36 text items: 12 product-description requests (`case`), each answered by `model-a`, `model-b` and `model-c`, with `category`, `channel`, `tone`, `length` and `language` fields, and two inputs per item (`prompt`, `specs`). Three variants per case make it fit an A/B (any two) and a set of three (`best_of_n`, `ranking`, `best_worst`): core's planner makes 12 tasks for either, and an A/B leaves the third variant's items out, which the study page warns about. The outputs differ on purpose: `model-a` is accurate but ignores the requested tone, `model-b` is warm in a friendly tone and over-claims in a formal one, `model-c` is terse and sometimes wrong, so a breakdown by `tone` shows a difference. The `pazaryeri` channel's outputs are markdown. Import the same way; no bucket is needed |

Both files hold inline text only: an image, audio or video part needs a real bucket behind the connection
(`docs/engineering/setup.md`, "A real bucket on a laptop").
