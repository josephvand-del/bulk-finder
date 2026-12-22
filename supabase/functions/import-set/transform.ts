// Bulk Finder — Rebrickable -> app inventory transform (pure, no I/O).
// Shared by the import-set Edge Function. Testable in plain Node:
//   node test-transform.mjs
//
// Input: one set's metadata + its parts page(s) from
//   GET /api/v3/lego/sets/{set_num}/ and
//   GET /api/v3/lego/sets/{set_num}/parts/?page_size=1000
//     &inc_part_details=1&inc_color_details=1
// plus the id -> name map from GET /api/v3/lego/part_categories/.
// Output: the app's inventory shape, identical to INVENTORY_8961:
//   { set, lots, pieces, tiers, items: [{id, qty, dim, colour, any, tier, cat, img, name}] }
//
// Rules carried over from Joseph's v2.1 audit of 8961-1 (2026-11-15),
// plus his v3.1 merges (same day):
//   - explicit part-number overrides (his calls, hold across sets)
//   - 1x1 / single-stud pieces -> 'Small pieces' (BEFORE the slope test;
//     a 1x1 roof tile stays small — his "really small stuff" rule)
//   - slopes -> 'Sloped Bricks'
//   - bow bricks -> 'Sloped Bricks' (any part named "... bow ..." —
//     Joseph's 61678 call, generalized; a bow brick is a curved slope)
//   - gears -> 'Technic Bricks' (any part named "... gear ..." —
//     Joseph's 3648 call, generalized; the "Technic Gears" Rebrickable
//     category renames there too, so a gear lands right even if its
//     name somehow lacks the word)
//   - small Technic connectors -> 'Small pieces' (Joseph, 2026-11-20):
//     pins, bushes and pin connectors are 1–3 studs of tiny connector —
//     the same handful you dig out of the small-parts bin — so they
//     never sit in a Technic section or fold into Miscellaneous. Teeth
//     (41669, and its replacement 48267) are the same kind of small
//     piece. The mini antenna 73587 is an explicit Small pieces call
//     (its category can't be mapped wholesale).
//   - Tiles -> Plates; every Minifig* category -> 'Minifig / Accessories'
//     (pieces, figures and accessories in one bucket); Bricks Special +
//     Containers -> 'Miscellaneous' (the old 'Random' bucket is gone);
//     Bricks Sloped -> 'Sloped Bricks'
//   - the <=2-lots fold into 'Miscellaneous' is APP-level (displayCat),
//     so the transform stores the raw (renamed) category, never folded.
//   - every imported lot is tier 2 (MEDIUM) — there is no bulk-likelihood
//     data for a new set; Joseph can re-tier later.
//   - spare parts (is_spare) are dropped — they are the extras LEGO throws in.
// v3.90 piece-by-piece audit guards (mirror of app.js itemCat; full rule
// list in CLASSIFICATION.md): print decoration stripped before keyword
// tests (bow-tie print is not a bow brick, gear print is not a gear);
// 1x1 means the FIRST footprint is 1x1 ("11 x 1" panel and "2 x 3 with
// 1 x 1 Cutout" plate are not small); connector BLOCKS (footprint both
// sides >= 2) stay Technic Connectors, not Small; tooth only sizes
// Technic Tooth elements (sprockets/turntables keep their category);
// wheel/tyre dims are millimetres, never "21 x 6 studs".

export interface RbPart {
  part?: { part_num?: string; name?: string; part_cat_id?: number; part_img_url?: string; external_ids?: { BrickLink?: string[] } };
  color?: { id?: number; name?: string };
  quantity?: number;
  is_spare?: boolean;
  element_id?: string | number | null;
}

export interface RbSetMeta {
  set_num?: string;
  name?: string;
  year?: number;
  num_parts?: number;
  set_img_url?: string;
}

const TIERS: Record<string, string> = {
  "1": "MOST LIKELY IN BULK",
  "2": "MEDIUM — WORTH A DIG",
  "3": "LEAST LIKELY IN BULK",
};

// Rebrickable colour name -> LEGO colour name (the id segment, underscores).
// The app's colour field uses the display family name, derived separately.
const RB_TO_LEGO: Record<string, string> = {
  "Black": "Black",
  "White": "White",
  "Dark Bluish Gray": "Dark_Stone_Grey",
  "Light Bluish Gray": "Medium_Stone_Grey",
  "Dark Gray": "Dark_Grey",
  "Light Gray": "Light_Grey",
  "Very Light Bluish Gray": "Very_Light_Bluish_Grey",
  "Red": "Bright_Red",
  "Blue": "Bright_Blue",
  "Yellow": "Bright_Yellow",
  "Orange": "Bright_Orange",
  "Bright Light Orange": "Bright_Light_Orange",
  "Tan": "Brick_Yellow",
  "Brown": "Reddish_Brown",
  "Dark Brown": "Dark_Brown",
  "Green": "Green",
  "Dark Green": "Dark_Green",
  "Bright Green": "Bright_Green",
  "Lime": "Bright_Yellowish_Green",
  "Medium Lime": "Medium_Lime",
  "Yellowish Green": "Yellowish_Green",
  "Olive Green": "Olive_Green",
  "Sand Green": "Sand_Green",
  "Sand Blue": "Sand_Blue",
  "Medium Azure": "Medium_Azure",
  "Dark Azure": "Dark_Azure",
  "Bright Light Blue": "Bright_Light_Blue",
  "Medium Blue": "Medium_Blue",
  "Dark Blue": "Dark_Blue",
  "Violet": "Bright_Violet",
  "Dark Purple": "Dark_Purple",
  "Medium Lavender": "Medium_Lavender",
  "Magenta": "Magenta",
  "Pink": "Bright_Pink",
  "Light Pink": "Light_Pink",
  "Pearl Gold": "Warm_Gold",
  "Chrome Silver": "Chrome_Silver",
  "Flat Silver": "Flat_Silver",
  "Metallic Silver": "Metallic_Silver",
  "Pearl Light Gray": "Pearl_Light_Grey",
  "Glow In Dark White": "Glow_In_Dark_White",
  "Trans-Clear": "Transparent",
  "Trans-Red": "Transparent_Red",
  "Trans-Orange": "Transparent_Bright_Orange",
  "Trans-Yellow": "Transparent_Yellow",
  "Trans-Green": "Transparent_Green",
  "Trans-Blue": "Transparent_Blue",
  "Trans-Dark Blue": "Transparent_Dark_Blue",
  "Trans-Light Blue": "Transparent_Light_Blue",
  "Trans-Bright Green": "Transparent_Bright_Green",
  "Trans-Neon Green": "Transparent_Fluorescent_Green",
  "Trans-Pink": "Transparent_Pink",
  "Trans-Purple": "Transparent_Medium_Red_Violet",
  "Trans-Black": "Transparent_Black",
  "Trans-Brown": "Transparent_Brown",
  "Trans-Neon Orange": "Transparent_Fluorescent_Red_Orange",
  "Trans-Neon Yellow": "Transparent_Neon_Yellow",
  "Chrome Gold": "Chrome_Gold",
  "Pearl Dark Gray": "Pearl_Dark_Grey",
  "Metallic Gold": "Metallic_Gold",
  "Copper": "Copper",
  "Dark Turquoise": "Dark_Turquoise",
  "Turquoise": "Dark_Turquoise",
  "Medium Turquoise": "Medium_Turquoise",
  "Bright Light Yellow": "Bright_Light_Yellow",
  "Light Yellow": "Light_Yellow",
  "Dark Orange": "Dark_Orange",
  "Reddish Orange": "Reddish_Orange",
  "Coral": "Coral",
  "Medium Nougat": "Medium_Nougat",
  "Nougat": "Nougat",
  "Light Nougat": "Light_Nougat",
  "Dark Nougat": "Dark_Nougat",
  "Light Aqua": "Light_Aqua",
  "Aqua": "Aqua",
  "Dark Pink": "Dark_Pink",
  "Lavender": "Lavender",
  "Bright Purple": "Bright_Purple",
  "Sand Red": "Sand_Red",
  "Dark Red": "Dark_Red",
  "Fabuland Brown": "Fabuland_Brown",
  "Maersk Blue": "Maersk_Blue",
  "Chrome Blue": "Chrome_Blue",
  "Chrome Green": "Chrome_Green",
  "Chrome Pink": "Chrome_Pink",
  "Chrome Black": "Chrome_Black",
  "Speckle Black-Silver": "Speckle_Black_Silver",
  "Speckle Black-Copper": "Speckle_Black_Copper",
  "Speckle Black-Gold": "Speckle_Black_Gold",
  "Speckle DBGray-Silver": "Speckle_Dark_Bluish_Grey_Silver",
};

// LEGO colour name -> the app's display colour (the pre-fold family name).
// Unknown names fall back to the LEGO name with underscores swapped for
// spaces, so a colour the map misses still renders instead of breaking.
const LEGO_TO_DISPLAY: Record<string, string> = {
  "Black": "Black",
  "White": "White",
  "Dark_Stone_Grey": "Dark Grey",
  "Medium_Stone_Grey": "Light Grey",
  "Dark_Grey": "Dark Grey",
  "Light_Grey": "Light Grey",
  "Very_Light_Bluish_Grey": "Very Light Grey",
  "Bright_Red": "Red",
  "Bright_Blue": "Blue",
  "Bright_Yellow": "Yellow",
  "Bright_Orange": "Orange",
  "Bright_Light_Orange": "Bright Light Orange",
  "Brick_Yellow": "Tan",
  "Reddish_Brown": "Brown",
  "Dark_Brown": "Dark Brown",
  "Green": "Green",
  "Dark_Green": "Dark Green",
  "Bright_Green": "Bright Green",
  "Bright_Yellowish_Green": "Lime Green",
  "Yellowish_Green": "Yellowish Green",
  "Olive_Green": "Olive Green",
  "Sand_Green": "Sand Green",
  "Sand_Blue": "Sand Blue",
  "Medium_Azure": "Medium Azure",
  "Dark_Azure": "Dark Azure",
  "Bright_Light_Blue": "Bright Light Blue",
  "Medium_Blue": "Medium Blue",
  "Dark_Blue": "Dark Blue",
  "Bright_Violet": "Violet",
  "Dark_Purple": "Dark Purple",
  "Medium_Lavender": "Medium Lavender",
  "Magenta": "Magenta",
  "Bright_Pink": "Pink",
  "Light_Pink": "Light Pink",
  "Warm_Gold": "Pearl Gold",
  "Chrome_Silver": "Chrome Silver",
  "Flat_Silver": "Flat Silver",
  "Metallic_Silver": "Metallic Silver",
  "Pearl_Light_Grey": "Pearl Light Grey",
  "Glow_In_Dark_White": "Glow In Dark White",
  "Transparent": "Clear",
  "Transparent_Red": "Trans-Red",
  "Transparent_Bright_Orange": "Trans-Orange",
  "Transparent_Yellow": "Trans-Yellow",
  "Transparent_Green": "Trans-Green",
  "Transparent_Blue": "Trans-Blue",
  "Transparent_Dark_Blue": "Trans-Dark Blue",
  "Transparent_Light_Blue": "Trans-Light Blue",
  "Transparent_Bright_Green": "Trans-Bright Green",
  "Transparent_Fluorescent_Green": "Trans-Green",
  "Transparent_Pink": "Trans-Pink",
  "Transparent_Medium_Red_Violet": "Trans-Purple",
  "Transparent_Black": "Trans-Black",
  "Transparent_Brown": "Trans-Brown",
  "Transparent_Fluorescent_Red_Orange": "Trans-Neon Orange",
  "Transparent_Neon_Yellow": "Trans-Neon Yellow",
};

// LEGO colour name -> BrickLink colour id (from Rebrickable's colour
// table — the BrickLink column; same values as the app's
// LEGO_TO_BRICKLINK). Used for the photo of a lot with no element id:
// BrickLink's photo of the part in the lot's colour. Three LEGO names
// have no verified BrickLink id — Medium_Lime, Medium_Turquoise,
// Bright_Purple — those lots keep the Rebrickable photo.
const LEGO_TO_BRICKLINK: Record<string, number> = {
  "Black": 11, "White": 1, "Dark_Stone_Grey": 85, "Medium_Stone_Grey": 86,
  "Dark_Grey": 10, "Light_Grey": 9, "Very_Light_Bluish_Grey": 99,
  "Bright_Red": 5, "Bright_Blue": 7, "Bright_Yellow": 3, "Bright_Orange": 4,
  "Bright_Light_Orange": 110, "Brick_Yellow": 2, "Reddish_Brown": 88,
  "Dark_Brown": 120, "Green": 6, "Dark_Green": 80, "Bright_Green": 36,
  "Bright_Yellowish_Green": 34, "Yellowish_Green": 158, "Olive_Green": 155,
  "Sand_Green": 48, "Sand_Blue": 55, "Medium_Azure": 156, "Dark_Azure": 153,
  "Bright_Light_Blue": 105, "Medium_Blue": 42, "Dark_Blue": 63,
  "Bright_Violet": 43, "Dark_Purple": 89, "Medium_Lavender": 157,
  "Magenta": 71, "Bright_Pink": 104, "Light_Pink": 56, "Warm_Gold": 115,
  "Chrome_Silver": 22, "Flat_Silver": 95, "Metallic_Silver": 67,
  "Pearl_Light_Grey": 66, "Pearl_Dark_Grey": 77, "Glow_In_Dark_White": 159,
  "Transparent": 12, "Transparent_Red": 17, "Transparent_Bright_Orange": 98,
  "Transparent_Yellow": 19, "Transparent_Green": 20, "Transparent_Blue": 14,
  "Transparent_Dark_Blue": 14, "Transparent_Light_Blue": 15,
  "Transparent_Bright_Green": 108, "Transparent_Fluorescent_Green": 16,
  "Transparent_Pink": 107, "Transparent_Medium_Red_Violet": 51,
  "Transparent_Black": 251, "Transparent_Brown": 13,
  "Transparent_Fluorescent_Red_Orange": 18, "Transparent_Neon_Yellow": 121,
  "Chrome_Gold": 21, "Metallic_Gold": 65, "Copper": 84, "Dark_Turquoise": 39,
  "Bright_Light_Yellow": 103, "Light_Yellow": 33, "Dark_Orange": 68,
  "Reddish_Orange": 167, "Coral": 220, "Medium_Nougat": 150, "Nougat": 28,
  "Light_Nougat": 90, "Dark_Nougat": 225, "Light_Aqua": 152, "Aqua": 41,
  "Dark_Pink": 47, "Lavender": 154, "Sand_Red": 58, "Fabuland_Brown": 106,
  "Maersk_Blue": 72, "Chrome_Blue": 52, "Chrome_Green": 64, "Chrome_Pink": 82,
  "Chrome_Black": 122, "Speckle_Black_Silver": 111, "Speckle_Black_Copper": 116,
  "Speckle_Black_Gold": 151, "Speckle_Dark_Bluish_Grey_Silver": 117,
};

// Rebrickable -> BrickLink part numbers for the photo URL: most
// designs are the same number on both sites, these are the ones that
// differ (same list as the app's REBRICKABLE_TO_BRICKLINK, string
// entries only). "" means BrickLink has no part photo for the design
// (64786 is sold as a minifig, pm002–pm005) — the Rebrickable photo
// stays. 60169 is the 16-long chain, sold per link as 3711.
const RB_TO_BL_PART: Record<string, string> = {
  "30367": "553", "30385": "52", "30499": "3684a", "3747": "3747b",
  "41669": "x346", "54196": "2654", "60169": "3711",
  "60470": "60470b", "60779": "2335", "6143": "3941",
  "64786": "", "73587": "4592c02", "86209": "60601", "88072": "4623a",
  "30367b": "553", "3062b": "3062", "3650c": "3650b", "4623": "4623a",
  "59900": "4589b", "6126a": "6126", "6141": "4073",
};

// BrickLink's photo of a part in a LEGO colour, or "" when BrickLink
// has no photo for the part or the colour has no verified id.
function brickLinkImg(partNum: string, legoColour: string): string {
  const bl = LEGO_TO_BRICKLINK[legoColour];
  if (bl === undefined) return "";
  const mapped = RB_TO_BL_PART[partNum];
  if (mapped === "") return "";
  return "https://img.bricklink.com/ItemImage/PN/" + bl + "/" + (mapped === undefined ? partNum : mapped) + ".png";
}

// Joseph's part-number calls (2026-11-15 audit). These hold across sets:
// 48169/48171 are drill-arm joints (Technic Bricks, not Bricks); 30385
// crystals go to Minifig / Accessories, not Rock; 64786 is the rock monster
// figure (Minifig / Accessories, not a separate Minifigs bucket); 61678
// (bow brick) reads as a slope — also covered by the bow name rule;
// 3648 is a gear (Technic Bricks, not a wheel) — also covered by the
// gear name rule; 14185 was named with 3648 but is not in 8961-1 — a
// standing rule for future imports. 64450/30663 are one-off
// Miscellaneous calls. 73587 (mini antenna) was a Miscellaneous call on
// 2026-11-15 and moved to Small pieces on 2026-11-20 — it is a tiny
// 2-stud piece, not a miscellaneous one.
const EXPLICIT_CAT: Record<string, string> = {
  "48169": "Technic Bricks",
  "48171": "Technic Bricks",
  "64786": "Minifig / Accessories",
  "30385": "Minifig / Accessories",
  "61678": "Sloped Bricks",
  "4287b": "Sloped Bricks", "4287": "Sloped Bricks",
  "4287a": "Sloped Bricks", "4287c": "Sloped Bricks",
  "6091": "Sloped Bricks", "41669": "Sloped Bricks",
  "3648": "Technic Bricks",
  "14185": "Technic Bricks",
  "64450": "Miscellaneous",
  "73587": "Small pieces",
  "30663": "Miscellaneous",
};

// Rebrickable category name -> app category name (Joseph's merges/renames).
// Minifig* categories are handled by the prefix rule in categorize(),
// not here.
const CAT_RENAME: Record<string, string> = {
  "Tiles": "Plates",
  "Tiles Round and Curved": "Plates",
  "Tiles Special": "Plates",
  "Bricks Special": "Miscellaneous",
  "Containers": "Miscellaneous",
  "Bricks Sloped": "Sloped Bricks",
  "Technic Gears": "Technic Bricks",
};

// Decoration text ("with Bow Tie Print") is ink, not shape.
function cleanName(name: string): string {
  return String(name || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\bwith\b.*\bprint\b.*$/i, " ")
    .replace(/\bwith\b.*\bpattern\b.*$/i, " ")
    .replace(/\s+/g, " ").trim();
}
function footprint(name: string): [number, number] | null {
  const m = name.match(/(\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?)/);
  return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
}
// 1x1 = first footprint exactly 1x1. "11 x 1" and "2 x 3 with 1 x 1
// Cutout" must not match (v3.90 audit).
function is1x1(name: string): boolean {
  const fp = footprint(name);
  return !!fp && fp[0] === 1 && fp[1] === 1;
}
function isSlope(name: string): boolean {
  // v3.91: a curved no-stud brick (61678) IS a curved slope even
  // though its name says neither slope nor bow.
  return /slope/i.test(name) || /ROOF TILE/.test(name) || /^RAMP\b/i.test(name) ||
    /^brick curved\b.*\bno studs\b/i.test(name) || /^(tile|plate) curved\b/i.test(name) ||
    /^brick curved\b.*\bcurved top\b/i.test(name) || /^technic tooth\b/i.test(name);
}
function isBowBrick(name: string): boolean {
  return /\bbow\b/i.test(name) && /brick|arch|curved|slope/i.test(name) &&
    !/boat|hull|tie/i.test(name);
}
function isTrueGear(name: string): boolean {
  return /\bgear\b|\bgearwheel\b/i.test(name) &&
    !/sprocket|turntable|duplo|landing gear|gear catcher|gear hole|wheel|large figure|gear shifter|^play gear|fits gear/i.test(name) &&
    !/^plate|^tile|^brick special/i.test(name);
}

function categorize(partNum: string, partName: string, rbCatName: string): string {
  if (EXPLICIT_CAT[partNum]) return EXPLICIT_CAT[partNum];
  if (rbCatName.startsWith("Minifig")) return "Minifig / Accessories";
  const name = cleanName(partName);
  // Small Technic connectors are Small pieces (Joseph, 2026-11-20) —
  // except connector blocks: a 3x6 / 4x3 block is not a small piece
  // (v3.90 audit).
  if (rbCatName === "Technic Pins" || rbCatName === "Technic Bushes") return "Small pieces";
  if (rbCatName === "Technic Connectors") {
    const fp = footprint(name);
    if (fp && Math.min(fp[0], fp[1]) >= 2) return "Technic Connectors";
    return "Small pieces";
  }
  if (/^(modulex|duplo)\b/i.test(name)) return CAT_RENAME[rbCatName] || rbCatName || "Other";
  if (is1x1(name)) return "Small pieces";
  if (/^wedge plate/i.test(name)) return "Plates Wedged";
  if (isSlope(name)) return "Sloped Bricks";
  if (isBowBrick(name)) return "Sloped Bricks";
  if (isTrueGear(name)) return "Technic Bricks";
  // Technic Tooth elements only — sprockets/turntables with teeth keep
  // their own category (v3.90 audit).
  if (/^technic tooth\b/i.test(name)) return "Small pieces";
  return CAT_RENAME[rbCatName] || rbCatName || "Other";
}

// "Brick 2 x 4" -> "2 × 4 studs"; "Technic, Axle 12" -> "12 studs long".
// Wheel/tyre name numbers are millimetres: "Tyre 21 x 6" -> "Ø21 mm",
// never "21 × 6 studs" (v3.90 audit). Cloth/flag sizes are not a stud
// footprint, so flags get no dim. Anything else without a size pattern
// gets "" (the card just shows no dim line).
function deriveDim(name: string): string {
  const clean = cleanName(name);
  if (/^(wheel|tyre|tire|hub)\b/i.test(clean) && !/arch|mudguard|holder|cover/i.test(clean)) {
    const wm = clean.match(/(\d+(?:\.\d+)?)/);
    if (wm && parseFloat(wm[1]) >= 8) return "Ø" + wm[1] + " mm";
  }
  if (/^(flag|banner)\b/i.test(clean)) return "";
  const panel = clean.match(/panel[^0-9]*(\d+)\s*x\s*(\d+)\s*x\s*(\d+)/i);
  if (panel) return panel[2] + " × " + panel[3] + " studs";
  const fp = footprint(clean);
  if (fp) {
    if (/\d\s*x\s*[\d.]+\s*mm/i.test(clean)) return Math.round(fp[0]) + " × " + Math.round(fp[1]) + " mm";
    return fp[0] + " × " + fp[1] + " studs";
  }
  const a = clean.match(/Axle\s+(\d+)/i);
  if (a) return a[1] + " studs long";
  return "";
}

function legoColour(rbColourName: string): string {
  if (RB_TO_LEGO[rbColourName]) return RB_TO_LEGO[rbColourName];
  return rbColourName.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function displayColour(legoName: string): string {
  return LEGO_TO_DISPLAY[legoName] || legoName.replace(/_/g, " ");
}

export interface AppItem {
  id: string;
  qty: number;
  dim: string;
  colour: string;
  any: boolean;
  tier: number;
  cat: string;
  img: string;
  bl?: string;
  name: string;
}

export interface AppInventory {
  set: string;
  lots: number;
  pieces: number;
  tiers: Record<string, string>;
  items: AppItem[];
}

// parts: the concatenated results[] of every parts page (spares included;
// they are dropped here). catById: { [part_cat_id]: category name }.
export function transformSet(
  meta: RbSetMeta,
  parts: RbPart[],
  catById: Record<number, string>,
): AppInventory {
  const setNum = meta.set_num || "";
  const items: AppItem[] = [];
  const byId = new Map<string, AppItem>();
  let pieces = 0;

  for (const row of parts) {
    if (row.is_spare) continue;
    const partNum = String(row.part?.part_num || "");
    const partName = String(row.part?.name || "");
    const qty = Number(row.quantity || 0);
    if (!partNum || qty <= 0) continue;

    const rbCatName = catById[Number(row.part?.part_cat_id)] || "";
    const lego = legoColour(String(row.color?.name || ""));
    const elementId = row.element_id != null ? String(row.element_id) : "";
    const idBase = elementId || partNum;
    // The photo: an element id means LEGO's element photo — the exact
    // part in the exact colour. Without one (MOC imports: the CSV has
    // no element ids) Rebrickable's part photo is the part in whatever
    // colour they photographed, so use BrickLink's photo of the same
    // part in the same colour instead; when BrickLink has no photo for
    // the part or the colour, the Rebrickable photo stays.
    const img = elementId
      ? "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/" + elementId + ".jpg"
      : (brickLinkImg(partNum, lego) || String(row.part?.part_img_url || ""));

    // Merge identical lots (same element+part+colour): minifig
    // expansion pushes shared body parts once per figure (two miners
    // = two blue-legs rows), which would show duplicate cards sharing
    // one progress key. Same id = same physical lot, so sum qty.
    const lotId = idBase + "-" + partNum + "-" + lego;
    const existing = byId.get(lotId);
    if (existing) { existing.qty += qty; pieces += qty; continue; }
    const item: AppItem = {
      id: lotId,
      qty,
      dim: deriveDim(partName),
      colour: displayColour(lego),
      any: false,
      tier: 2,
      cat: categorize(partNum, partName, rbCatName),
      img,
      bl: (row.part?.external_ids?.BrickLink || [])[0] || undefined,
      name: partName,
    };
    byId.set(lotId, item);
    items.push(item);
    pieces += qty;
  }

  return {
    set: (setNum + " " + (meta.name || "")).trim(),
    lots: items.length,
    pieces,
    tiers: TIERS,
    items,
  };
}
