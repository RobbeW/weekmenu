# Decisions and deviations

2026-12-07, first prototype.

- **Styling stack.** The engine brief lists shadcn/ui and Tailwind. The prototype uses plain CSS with one token layer (`src/styles/tokens.css`) so there is only one design system. Icons are Lucide, as the brief asks.
- **Visual source.** Where the Figma brief and the Stitch design differ, Stitch wins for visuals (colours `#0F5238` family, Alegreya + Lato, "Gerecht 1/2/3" labels); the Figma brief wins for copy and flows. Fonts are bundled via `@fontsource` (no runtime third-party requests).
- **Diet label.** Shown in the card metadata line ("Oven · 30 min · Vegan") rather than as a pill, following the shared brand rule that pills are not metadata badges.
- **Validation.** `validateCatalogue` is a small hand-written validator, not Zod or JSON Schema; there is no Python pipeline yet to share a schema with.
- **Images.** No photography: each dish gets a local SVG plate illustration coloured from its ingredients (engine `image_asset.fallback`).
- **Deselect.** After DESELECT the freed slot keeps its two cards; only the other open slots are re-ranked, so cards do not vanish under the pointer.
- **Mobile grocery sheet** opens from the first selection (partial list); sharing and copying stay disabled until three dishes are chosen.
- **Spoon units** are aggregated in ml (reviewed metric conversion) and shown as "el"/"tl" again when every contribution was a spoon of the same kind; export uses the same text.
- **Soft hyphens** in long Dutch titles (`data/catalogue.json`) so names like "Zoeteaardappelchili" wrap at word parts on narrow cards.
- **Not built yet:** Python import pipeline (T02), Playwright E2E (T09), GitHub Pages workflow (T08), real-iPhone Notes check (A28).
