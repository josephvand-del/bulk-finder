// Node test for transform.ts — run: node test-transform.mjs
// (Node 24 strips the erasable TS types on import.)
import { transformSet } from "./transform.ts";

let failures = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures++;
    console.log("FAIL " + label + "\n  actual:   " + JSON.stringify(actual) + "\n  expected: " + JSON.stringify(expected));
  } else {
    console.log("ok   " + label);
  }
}

const CATS = {
  1: "Bricks",
  2: "Bricks Sloped",
  3: "Tiles",
  4: "Minifig Accessories",
  5: "Technic Bricks",
  6: "Rock",
  7: "Plates",
  8: "Wheels and Tyres",
  9: "Technic Pins",
  10: "Plates Angled",
  11: "Bricks Special",
  12: "Technic Gears",
  13: "Technic Bushes",
  14: "Technic Connectors",
  15: "Bionicle, Hero Factory and Constraction",
};

const META = { set_num: "9999-1", name: "Test Set", year: 2024, num_parts: 42, set_img_url: "https://example.test/set.jpg" };

const PARTS = [
  { part: { part_num: "3001", name: "Brick 2 x 4", part_cat_id: 1 }, color: { name: "Black" }, quantity: 16, is_spare: false, element_id: "300126" },
  { part: { part_num: "3747", name: "Slope 45 2 x 1", part_cat_id: 2 }, color: { name: "Dark Bluish Gray" }, quantity: 2, is_spare: false, element_id: "4211064" },
  { part: { part_num: "6141", name: "Tile 1 x 1", part_cat_id: 3 }, color: { name: "White" }, quantity: 4, is_spare: false, element_id: "614126" },
  { part: { part_num: "30385", name: "Rock 1 x 1 Crystal 5 Point", part_cat_id: 6 }, color: { name: "Trans-Blue" }, quantity: 2, is_spare: false, element_id: "4541538" },
  { part: { part_num: "48169", name: "Technic, Brick Special 2 x 2 with Pin Hole, Rotation Joint Socket", part_cat_id: 1 }, color: { name: "Dark Bluish Gray" }, quantity: 1, is_spare: false, element_id: "4225973" },
  { part: { part_num: "2780", name: "Technic, Pin 1/2", part_cat_id: 9 }, color: { name: "Black" }, quantity: 8, is_spare: false, element_id: "4121715" },
  { part: { part_num: "3001", name: "Brick 2 x 4", part_cat_id: 1 }, color: { name: "Red" }, quantity: 1, is_spare: true, element_id: "300124" },
  { part: { part_num: "30663", name: "Technic, Steering Wheel Small", part_cat_id: 8, part_img_url: "https://cdn.rebrickable.com/media/parts/elements/30663.jpg" }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: null },
  { part: { part_num: "3001", name: "Brick 2 x 4", part_cat_id: 1 }, color: { name: "Medium Dark Flesh" }, quantity: 3, is_spare: false, element_id: "300111" },
  { part: { part_num: "54200", name: "Slope 30 1 x 1 x 2/3", part_cat_id: 2 }, color: { name: "Light Bluish Gray" }, quantity: 2, is_spare: false, element_id: "4521921" },
  { part: { part_num: "30363", name: "Ramp 4 x 4 Double", part_cat_id: 11 }, color: { name: "Dark Bluish Gray" }, quantity: 1, is_spare: false, element_id: "4211000" },
  { part: { part_num: "6112", name: "Brick 1 x 12", part_cat_id: 1 }, color: { name: "Dark Bluish Gray" }, quantity: 2, is_spare: false, element_id: "4210798" },
  { part: { part_num: "61678", name: "Brick with bow 1x4", part_cat_id: 1 }, color: { name: "Lime" }, quantity: 6, is_spare: false, element_id: "4537927" },
  { part: { part_num: "3648", name: "Gear 24 Tooth", part_cat_id: 8 }, color: { name: "Black" }, quantity: 3, is_spare: false, element_id: "4514558" },
  { part: { part_num: "64786", name: "Rock Monster", part_cat_id: 4 }, color: { name: "Trans-Blue" }, quantity: 1, is_spare: false, element_id: "4541465" },
  { part: { part_num: "6082", name: "Brick, Modified 2 x 4 with Groove", part_cat_id: 11 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "608201" },
  // Rule-generalization probes (synthetic part numbers on purpose: the
  // rule must fire on a part that is NOT in the explicit list).
  { part: { part_num: "99998", name: "Brick with bow 2x2", part_cat_id: 1 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "999981" },
  { part: { part_num: "32270", name: "Technic, Gear 12 Tooth Double Bevel", part_cat_id: 12 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "322701" },
  { part: { part_num: "99997", name: "Technic, Differential Housing", part_cat_id: 12 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "999971" },
  // Small-connector rule probes (Joseph, 2026-11-20): pins, bushes and
  // pin connectors are Small pieces, in any colour, in any set.
  { part: { part_num: "62462", name: "Technic Pin Connector Round [Slotted]", part_cat_id: 14 }, color: { name: "Black" }, quantity: 2, is_spare: false, element_id: "4526982" },
  { part: { part_num: "41669", name: "Technic Tooth 1 x 3 with Axle Hole", part_cat_id: 15 }, color: { name: "Bright Orange" }, quantity: 24, is_spare: false, element_id: "4281515" },
  { part: { part_num: "73587", name: "Mini Antenna", part_cat_id: 11 }, color: { name: "White" }, quantity: 4, is_spare: false, element_id: "73737" },
  { part: { part_num: "99996", name: "Technic, Bush 1/2 Smooth", part_cat_id: 13 }, color: { name: "Black" }, quantity: 2, is_spare: false, element_id: "999961" },
  { part: { part_num: "99995", name: "Technic, Pin Connector Round [No Slot]", part_cat_id: 14 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "999951" },
];

const inv = transformSet(META, PARTS, CATS);
const byId = {};
for (const it of inv.items) byId[it.id] = it;

check("set label", inv.set, "9999-1 Test Set");
check("lots (spare dropped)", inv.lots, 23);
check("pieces", inv.pieces, 89);
check("tiers present", inv.tiers["2"], "MEDIUM — WORTH A DIG");

check("brick 2x4 id/cat/colour/dim/img", [byId["300126-3001-Black"]?.cat, byId["300126-3001-Black"]?.colour, byId["300126-3001-Black"]?.dim, byId["300126-3001-Black"]?.tier, byId["300126-3001-Black"]?.img], ["Bricks", "Black", "2 × 4 studs", 2, "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/300126.jpg"]);
check("slope -> Sloped Bricks", byId["4211064-3747-Dark_Stone_Grey"]?.cat, "Sloped Bricks");
check("slope colour folds to Dark Grey", byId["4211064-3747-Dark_Stone_Grey"]?.colour, "Dark Grey");
check("1x1 tile -> Small pieces (not Plates)", byId["614126-6141-White"]?.cat, "Small pieces");
check("crystal 30385 -> Minifig / Accessories", byId["4541538-30385-Transparent_Blue"]?.cat, "Minifig / Accessories");
check("crystal colour Trans-Blue", byId["4541538-30385-Transparent_Blue"]?.colour, "Trans-Blue");
check("drill joint 48169 -> Technic Bricks (not Bricks)", byId["4225973-48169-Dark_Stone_Grey"]?.cat, "Technic Bricks");
check("pin 1/2 -> Small pieces (pins are small pieces)", byId["4121715-2780-Black"]?.cat, "Small pieces");
check("spare dropped", byId["300124-3001-Bright_Red"], undefined);
check("no element_id -> BrickLink colour photo (not the Rebrickable generic)", [byId["30663-30663-Black"]?.cat, byId["30663-30663-Black"]?.img], ["Miscellaneous", "https://img.bricklink.com/ItemImage/PN/11/30663.png"]);
check("unknown colour falls back gracefully", [byId["300111-3001-Medium_Dark_Flesh"]?.colour, byId["300111-3001-Medium_Dark_Flesh"]?.cat], ["Medium Dark Flesh", "Bricks"]);
check("1x1 roof tile stays Small pieces (not Sloped)", byId["4521921-54200-Medium_Stone_Grey"]?.cat, "Small pieces");
check("RAMP -> Sloped Bricks (beats Bricks Special rename)", byId["4211000-30363-Dark_Stone_Grey"]?.cat, "Sloped Bricks");
check("1x12 brick NOT treated as 1x1", byId["4210798-6112-Dark_Stone_Grey"]?.cat, "Bricks");
check("bow brick 61678 -> Sloped Bricks", byId["4537927-61678-Bright_Yellowish_Green"]?.cat, "Sloped Bricks");
check("gear 3648 -> Technic Bricks (not Wheels)", byId["4514558-3648-Black"]?.cat, "Technic Bricks");
check("rock monster 64786 -> Minifig / Accessories", byId["4541465-64786-Transparent_Blue"]?.cat, "Minifig / Accessories");
check("Bricks Special -> Miscellaneous (Random is gone)", byId["608201-6082-Black"]?.cat, "Miscellaneous");
check("bow rule: any bow brick -> Sloped Bricks (not just 61678)", byId["999981-99998-Black"]?.cat, "Sloped Bricks");
check("gear rule: any gear -> Technic Bricks (not just 3648)", byId["322701-32270-Black"]?.cat, "Technic Bricks");
check("Technic Gears category -> Technic Bricks (name has no 'gear')", byId["999971-99997-Black"]?.cat, "Technic Bricks");
check("pin connector 62462 -> Small pieces", byId["4526982-62462-Black"]?.cat, "Small pieces");
check("audit92: tooth 41669 -> Sloped Bricks (Joseph round 3; app also Small via width)", byId["4281515-41669-Bright_Orange"]?.cat, "Sloped Bricks");
check("antenna 73587 -> Small pieces (explicit, beats Bricks Special)", byId["73737-73587-White"]?.cat, "Small pieces");
check("bush rule: any Technic Bushes -> Small pieces (not just 6590)", byId["999961-99996-Black"]?.cat, "Small pieces");
check("connector rule: any Technic Connectors -> Small pieces (not just 62462)", byId["999951-99995-Black"]?.cat, "Small pieces");
check("every lot any=false, tier=2", inv.items.every((it) => it.any === false && it.tier === 2), true);

// MOC imports (v3.53): no element ids, so the photo must be
// BrickLink's photo of the part in the right colour — Rebrickable's
// part photo is one colour per part, which is how the AT-TE's red
// 54200 showed up black and its lime 15571 showed up black.
const MOC_META = { set_num: "MOC-264975", name: "UCS AT-TE", year: 2026, num_parts: 1336 };
const MOC_PARTS = [
  { part: { part_num: "54200", name: "Slope 30 1 x 1 x 2/3", part_cat_id: 2, part_img_url: "https://cdn.rebrickable.com/media/parts/photos/54200.jpg" }, color: { name: "Red" }, quantity: 14, is_spare: false, element_id: null },
  { part: { part_num: "15571", name: "Slope 45 2 x 1 Triple", part_cat_id: 2, part_img_url: "https://cdn.rebrickable.com/media/parts/photos/15571.jpg" }, color: { name: "Lime" }, quantity: 10, is_spare: false, element_id: null },
  { part: { part_num: "59900", name: "Cone 1 x 1 with Top Groove", part_cat_id: 1, part_img_url: "https://cdn.rebrickable.com/media/parts/photos/59900.jpg" }, color: { name: "Black" }, quantity: 2, is_spare: false, element_id: null },
  { part: { part_num: "3001", name: "Brick 2 x 4", part_cat_id: 1, part_img_url: "https://cdn.rebrickable.com/media/parts/photos/3001.jpg" }, color: { name: "Bright Purple" }, quantity: 3, is_spare: false, element_id: null },
  { part: { part_num: "64786", name: "Rock Monster", part_cat_id: 4, part_img_url: "https://cdn.rebrickable.com/media/parts/photos/64786.jpg" }, color: { name: "Trans-Blue" }, quantity: 1, is_spare: false, element_id: null },
];
const mocInv = transformSet(MOC_META, MOC_PARTS, CATS);
const mocById = {};
for (const it of mocInv.items) mocById[it.id] = it;
check("moc photo: red slope gets BrickLink red, not the black part photo", mocById["54200-54200-Bright_Red"]?.img, "https://img.bricklink.com/ItemImage/PN/5/54200.png");
check("moc photo: lime slope gets BrickLink lime", mocById["15571-15571-Bright_Yellowish_Green"]?.img, "https://img.bricklink.com/ItemImage/PN/34/15571.png");
check("moc photo: renumbered part uses the BrickLink number", mocById["59900-59900-Black"]?.img, "https://img.bricklink.com/ItemImage/PN/11/4589b.png");
check("moc photo: unmapped colour keeps the Rebrickable photo", mocById["3001-3001-Bright_Purple"]?.img, "https://cdn.rebrickable.com/media/parts/photos/3001.jpg");
check("moc photo: rock monster keeps the Rebrickable photo (no part photo on BrickLink)", mocById["64786-64786-Transparent_Blue"]?.img, "https://cdn.rebrickable.com/media/parts/photos/64786.jpg");
check("moc photo: lots and pieces", [mocInv.lots, mocInv.pieces], [5, 30]);


// v3.90 piece-by-piece audit regressions (mirror of app.js sec90)
const AUDIT_CATS = { ...CATS, 16: "Technic Panels", 17: "Flags, Banners and Signs", 18: "Plates Special", 19: "Hinges, Arms and Turntables" };
const AUDIT_PARTS = [
  { part: { part_num: "15458", name: "Technic Panel 3 x 11 x 1", part_cat_id: 16 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a1" },
  { part: { part_num: "73831", name: "Plate 2 x 3 with 1 x 1 Cutout", part_cat_id: 18 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a2" },
  { part: { part_num: "11203pr0003", name: "Tile Round 2 x 2 with Bow Tie Print", part_cat_id: 3 }, color: { name: "White" }, quantity: 1, is_spare: false, element_id: "a3" },
  { part: { part_num: "3776", name: "Plate Special 2 x 2 with Gear Catchers", part_cat_id: 18 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a4" },
  { part: { part_num: "61904", name: "Technic Axle and Pin Connector Block 4 x 3", part_cat_id: 14 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a5" },
  { part: { part_num: "57519", name: "Technic Tread Sprocket Large, 10 Tooth", part_cat_id: 12 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a6" },
  { part: { part_num: "50861", name: "Tyre 21 x 6", part_cat_id: 8 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a7" },
  { part: { part_num: "50862", name: "Wheel Centre 15 x 6 City Motorcycle with Stub Axles", part_cat_id: 8 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a8" },
  { part: { part_num: "2335", name: "Flag 2 x 2 Square", part_cat_id: 17 }, color: { name: "White" }, quantity: 1, is_spare: false, element_id: "a9" },
  { part: { part_num: "2621", name: "Wedge Plate 9 x 10 Boat Bow", part_cat_id: 10 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a10" },
  { part: { part_num: "61678", name: "Brick Curved 4 x 1 No Studs", part_cat_id: 18 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a11" },
  { part: { part_num: "4287b", name: "Brick Sloped Inverted 34° 3 x 1 with Internal Stopper", part_cat_id: 18 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a12" },
  { part: { part_num: "93604", name: "Slope Curved 4 x 1", part_cat_id: 18 }, color: { name: "Black" }, quantity: 1, is_spare: false, element_id: "a13" },
];
const auditInv = transformSet(META, AUDIT_PARTS, AUDIT_CATS);
const auditByPart = {};
for (const it of auditInv.items) auditByPart[it.id.split("-")[1]] = it;
check("audit90: Panel 3 x 11 x 1 not Small", auditByPart["15458"]?.cat, "Technic Panels");
check("audit90: Plate 2 x 3 with 1 x 1 Cutout not Small", auditByPart["73831"]?.cat, "Plates Special");
check("audit90: bow-tie print tile is Plates", auditByPart["11203pr0003"]?.cat, "Plates");
check("audit90: gear catchers plate not Technic Bricks", auditByPart["3776"]?.cat, "Plates Special");
check("audit90: connector block 4x3 not Small", auditByPart["61904"]?.cat, "Technic Connectors");
check("audit90: sprocket tooth not Small", auditByPart["57519"]?.cat, "Technic Bricks");
check("audit90: Tyre 21 x 6 dim is mm", auditByPart["50861"]?.dim, "Ø21 mm");
check("audit90: Wheel Centre 15 x 6 dim is mm", auditByPart["50862"]?.dim, "Ø15 mm");
check("audit90: Flag 2x2 no stud dim", auditByPart["2335"]?.dim, "");
check("audit90: wedge plate boat bow not Sloped", auditByPart["2621"]?.cat, "Plates Wedged");
check("audit91: 61678 curved no-stud is Sloped", auditByPart["61678"]?.cat, "Sloped Bricks");
check("audit91: 4287b inverted slope is Sloped", auditByPart["4287b"]?.cat, "Sloped Bricks");
check("audit91: Slope Curved is Sloped", auditByPart["93604"]?.cat, "Sloped Bricks");

console.log(failures === 0 ? "\nALL PASS" : "\n" + failures + " FAILURES");
process.exit(failures === 0 ? 0 : 1);
