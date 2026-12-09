The Plepic design system, generated from `css/styles.css`, `index.html` and `training/index.html` by `design-system/build.py`. If a value here disagrees with the stylesheet, the stylesheet is right. Voice lists the values that never enter it.

## Using this system

- Read the nine sections in order before you design anything: Foundations, Type, Voice, The mark, Layout, Motion, Components, The author page, Title page. Each is also a showcase page under the Brand book group.
- Load `tokens.css`, then `components/bundle.css`, and keep `fonts/` beside `tokens.css`: its `@font-face` rules point there. Together they are the plepic.com stylesheet, so its classes (`.btn`, `.panel`, `.tt-card`, `.logo-lockup`) render as on the site. The component cards show the markup each class expects.
- Take every value from a token. A new need takes an existing step, never a new value.
- A Plepic web app (skill.plepic.com today) styles itself with plepic.com's own `css/styles.css`, pulled at build together with the font files. It copies no value, rule or font, and its CI runs the same type and accessibility guards.

## Logos

Logos are uploads, not files: `design-system.json` lists each under `assetGroups.Logos.files.<name>.blob`, and you read it by passing that id as the path. Or copy the inline SVG from the Lockup component. The mark section holds the rules; never redraw, recolour or stretch any of them.

- The mark alone: `plepic-mark`; the SVG's id is `{{mark_id}}`.
- The lockup in one row, the default: `plepic-lockup`.
- Stacked, for a square or centred space: `plepic-lockup-stacked`.
- Mark first, for a cover: `plepic-lockup-mark-first`.
- For print, merchandise and the social card, the same three with the domain wordmark: `plepic-com-lockup`, `plepic-com-lockup-stacked`, `plepic-com-lockup-mark-first`. The web uses the three without ".com".

Send the `.pdf` to a printer: it is vector with the fonts embedded. Use the `.svg`, text as outlines, in any tool. Use the transparent `.png` in slides and documents.
## Iconography

The brand icon is the mark (Logos above). Plepic uses no emoji and one icon set: the curriculum pictograms. They are the `<symbol>` sprite in the curriculum section of `training/index.html` and `et/index.html`, one copy per page. Each is a 24-unit line drawing at stroke 2 with round caps and joins. `currentColor` sets it in ink, `--green-dark`, or white on the dark-green active node, never the accent. A pictogram names a week, a day mode (watch, build, share, lunch), a Skill Tree level, a stakes zone, an app action or an outcome; it never decorates. A new pictogram joins that sprite in the same style. No icon library enters the site. An external link earns an arrow (↗), nothing more.

## Not synced

- The mark's breath and wing beat need `js/plepic-mark.js`; the showcase pages run the CSS parts only. Their channels stay in the `:root` block of `components/bundle.css` with the transitions.
- The logo files are RGB. No CMYK or spot-colour separation exists.
- The homepage's printer's device is a WebGL module and is never redrawn here.
