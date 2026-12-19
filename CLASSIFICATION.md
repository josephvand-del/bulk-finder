# Bulk Finder classification rules (v3.90)

Joseph's rule (Dec 17, 2026): a piece appears in **every section it
plausibly belongs to**. `Small pieces` = 1 stud wide or attaches to
1 stud (including Technic pieces 1-wide at the bottom even if 2+ long).
`2 studs wide` = 2 studs wide. Diameter counts as width for round
parts. Updating a lot in one section updates it everywhere (same lot
object). Filter/display only — classification never touches sync,
storage, or schema.

## Audit coverage (Dec 17, 2026)

- His five sets lot-by-lot from Rebrickable inventories (spares
  dropped): 8961-1 (151 lots), 8960-1 (93), 8962-1 (52), 8043-1 (140),
  75419-1 (1,026) — **1,462 lots / 10,831 pieces / 606 unique parts**.
  Note: Rebrickable's current 8961-1 inventory (151/462) differs from
  the app's baked list (139/430); both were checked.
- The other cached sets (58 sets / 16,198 lots in the earlier audit)
  live in Joseph's account/cloud/local storage, not in this repo, so
  they cannot be enumerated from here. Instead **every unique part in
  the entire Rebrickable catalog (65,097 parts)** was classified under
  the old and new rules — a superset of every part in any loaded set,
  since all set parts come from that catalog.
- Result: 406 of his 1,462 lots change section membership; 195 of 606
  unique parts; 11 lots change base category; 119 lots change width.
  Catalog-wide: 656 base-category corrections, 7,276 width changes,
  10,302 section-membership changes.

## Rules (each error class found -> rule + harness test)

Implementation: `itemCat` / `studWidth` / `sectionsOf` in `app.js`
(display-time, so cached lots are corrected without re-import), mirrored
in `categorize` / `deriveDim` in
`supabase/functions/import-set/transform.ts` for future imports.
Regression tests: `sec90:` checks in `test-v3.mjs`, `audit90:` checks
in `supabase/functions/import-set/test-transform.mjs`.

1. **Print text is ink, not shape.** Decoration after "with … Print /
   Pattern" is stripped before keyword tests. (Before: bow-tie print
   tile -> Sloped Bricks; gear-catcher plate -> Technic Bricks; tooth
   print -> Small.)
2. **Only the first footprint counts.** `1x1` means the first NxN in
   the name is 1x1. ("Technic Panel 3 x 11 x 1" and "Plate 2 x 3 with
   1 x 1 Cutout" were Small; a cutout is a hole, 11x1 is eleven by one.)
3. **Connector blocks are not small.** Pins/bushes/connectors are
   Small only with no footprint or a 1-wide footprint; blocks with
   both sides >= 2 (3x6, 4x3, 2x3…) stay Technic Connectors + width.
4. **Wheel/tyre name numbers are millimetres.** Diameter mm / 8 =
   stud width (11mm Small, 15/18mm 2-wide, 21mm neither, 30.4mm
   4-wide). Import dim is `Ø21 mm`, never `21 × 6 studs`. Stored dims
   from old imports are ignored for wheel/tyre names.
5. **Liftarm shapes are 1-wide.** L/T/bent/triangle/quarter-ellipse
   beams are Small whatever their bounding box (Beam 3x5 L, Beam 2x4
   L). Beam frames/H-frames and forks keep their footprint.
6. **Teeth only size real gears.** Joseph's mapping stands: 8/12-tooth
   Small, 16/20/24-tooth 2-wide, larger by teeth/8. Sprockets and
   turntables use diameter, never teeth, never Small by the word
   "tooth". Worm gear is 1-wide; knob wheel and pulley are 2-wide.
7. **Cloth/string/tool sizes are not footprints.** Flags, sails,
   capes, stickers, string, rubber bands, soft axle hose, brick
   separators get no width section. Rigid 3mm hose is bar-like:
   Small + Tubes and Hoses.
8. **Diameter beats bar/axle words.** "Bar, Ring 7L Diameter" is
   7-wide, not Small.
9. **Small-attach classes.** Minifig equipment/weapons/tools, small
   animals, footprint-less plants, flame/lightning, crystals/gems,
   ball/rotation joints (as the part itself), universal joints,
   crankshafts, driving rings, chain/tread links attach to or fit
   one stud -> Small. Minifig torso/legs/head/headwear/hair stay
   Minifig-only. Footprint beats small-attach words (a 2x2
   rotation-joint brick is 2-wide).
10. **Name-family multi-membership.** Brick->Bricks, Plate/Tile->
    Plates, slope/bow-brick->Sloped Bricks (wedge plate->Plates
    Wedged only), Technic->Technic, beam/liftarm->Technic Beams,
    panel->Panels (incl. Technic Panels), real axle (`Axle 12`,
    not "axle hole")->Technic Axles, gear/sprocket->Technic Bricks,
    wheel/tyre->Wheels and Tyres, hinge/turntable->Hinges, Arms and
    Turntables, animal/plant->their sections — whatever the stored
    category says. Special bricks stored as Miscellaneous still show
    under Bricks.
11. **Keyword guards.** Bow only for bow bricks/arches (not boat bow,
    bow tie); gear only for true gears (not gear print, gear
    catchers, landing gear, Duplo gears, play gear); tooth only for
    Technic Tooth elements.
12. **Other grids get no width section.** Duplo/Modulex studs are a
    different grid; their parts keep their own sections.
13. **Explicit part-width overrides** only where name/dim genuinely
    mislead, documented in `PART_WIDTH` in app.js (3648 gear, 4185
    pulley, 64711/64712 Ø62 wheels, sprockets 57519/57520/42529,
    ladder 6020, tread links, crystal 64786, knob wheel 32072,
    shield 30166, connector 6536) plus nameless-8961 liftarms.

## Joseph's standing calls (unchanged)

Tiles are Plates; every Minifig* category is Minifig / Accessories;
Bricks Special + Containers base category is Miscellaneous (but see
rule 10); explicit overrides 48169/48171 Technic Bricks, 30385/64786
Minifig, 61678 Sloped, 3648/14185 Technic Bricks, 64450/30663
Miscellaneous, 73587 Small.

## v3.91 — description-first audit round 2 (Dec 17, 2026)

Joseph's live catch: 4287b and 61678 in Small pieces but not Sloped
pieces. Root cause: v3.90 added Sloped only when the name also said
brick/plate/tile; "Slope Curved 4 x 1" has none of those words, and
61678 "Brick Curved 4 x 1 No Studs" is a curved slope/bow brick with
no slope/bow word at all. Fix: `describePart` in app.js reads the
name as a physical description (head shape + modifiers) and assigns
shape family + function family + umbrella from that description,
whatever the stored cat says; Joseph's explicit part calls are
guaranteed sections even for nameless lots.

Method: every unique part in his five sets (610) described and
checked, plus catalog-wide (65,097) keyword->section cross-checks
with stored cat both correct and deliberately stale. Miss classes
found and fixed: curved/inverted/plain slopes without brick/plate/
tile in the name; Technic connectors/pins never appearing in their
own sections (base cat forced Small); "Axle 5 with Stop" missing
Technic Axles (old rule demanded the L suffix); clip/bar-function
plates missing Bars; brackets, mudguards/wheel arches, windows/
doors/fences/antennas relying entirely on stored cat; hinge bricks/
plates missing Bricks/Plates; steering wheels, glass panes, ladder
plates, gearbox/technic tooth, tool (no comma) pieces. Remaining
cross-check misses are documented physical exceptions: Duplo/Modulex
grid, minifig helmet hinges, turntable gear sections. Regression
tests: `sec91:` in test-v3.mjs, `audit91:` in test-transform.mjs.

## v3.92 — nameless-lot audit round 3 (Dec 17, 2026)

Joseph's live catch: 6091, 4287b, 41669 not under Sloped. Root
cause: the baked 8961-1 inventory (139 lots) and old cached imports
carry NO name field, so description-first classification had nothing
to describe — stored cat/dim both said Small pieces (6091 dim even
wrong: "1 x 1", it is Brick Curved 1 x 2 x 1 1/3 with Curved Top;
41669 is Technic Tooth 1 x 3, a sloped wedge). 4287b explicit
section existed in v3.91, so a still-open tab on v3.90 (reported
minutes after the v3.91 push) or a part-colour id form explains it;
both are now covered regardless.

Fix (custom code): PART_NAME_FALLBACK (catalog names for baked-set
parts) feeds describePart when a lot is nameless; SLOPE_PARTS is a
catalog-wide ID set (1,594 parts whose Rebrickable name is a
slope/curved-top/bow/wedge/technic-tooth shape, print/minifig
exceptions excluded) guaranteeing Sloped Bricks membership in every
surface (main filter, dropdown counts, build filter — all sectionsOf)
even with nameless/stale data; slopeShape now includes curved-top
arch bricks and Technic Tooth; partNumOf handles part-colour and
bare-part id forms. Regression tests: sec92: in test-v3.mjs using
the exact baked lots.

## Design invariants — set view (Joseph, Dec 18, 2026)

Established page design; every change to this surface must list
these in preflight and verify the look is maintained afterwards
(v3.93 broke #1 while fixing multi-set sorting; v3.94 restored it):

1. Three kinda sections, in order: still needed (main) →
   SEMI-COVERED BY KINDA → COVERED BY KINDA, banners on the
   kinda sections. Applies in single-set AND multi-set views.
2. Within each section, all selected sets are integrated into one
   merged sorted list (one card per like piece, active sort/filter
   applied once) — never per-set runs layered inside a section.
3. FIND LATER parked last, its own section, filtered like main.
4. Badges: semi-covered cards carry the fraction bubble
   (e.g. 2/5 kinda); covered cards are outline-only, no bubble —
   the section heading says it.
5. Counts honest and multi-membership: a piece appears in every
   type section it belongs to; updating it anywhere updates
   everywhere. Display changes never touch sync/storage/schema.
