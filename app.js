/* Bulk Finder v3.83 — multi-set LEGO bulk-hunt tracker.
 *
 * Single-page app, no framework. Static files on GitHub Pages.
 * Backend: Supabase (Postgres + Auth). The app is LOCAL-FIRST:
 * every tap saves to this device immediately (localStorage), then
 * syncs to Supabase in the background with a retry queue when the
 * user is logged in and online. A failed sync never wipes local
 * progress — the queue just retries later. Live sync (v3.3): a
 * logged-in device also listens for changes from other devices
 * (Supabase Realtime) and re-pulls the open sets every 20s, so a tap
 * on one device shows up on the other without a refresh.
 * Tables (in the "bulk finder" Supabase project):
 *   public.user_sets — one row per set a user tracks
 *   public.set_parts — one row per part lot, qty_remaining is the
 *   live count. Unique on (user_set_id, part_key).
 *   public.set_inventories — one row per LEGO set number, holding
 *   the converted inventory. Public read; only the import-set Edge
 *   Function writes (service_role).
 * Edge Function import-set — POST { set_num } looks a set up on
 * Rebrickable, converts it with Joseph's category/colour rules,
 * caches it in set_inventories, and returns it.
 * Row Level Security: a user can only touch their own rows.
 *
 * The version below is the single source of truth for the build
 * number: the header comment, the sidebar-footer label (v3.62)
 * and the harness all read it, so they can't drift apart.
 */

'use strict';

var APP_VERSION = '166'; // version = total push count (Joseph, Dec 21 2026; was v4.04 at push 127, this relabel is push 128)

/* ---------- Config ---------- */
// Supabase project "bulk finder". The publishable key is public by
// design (it is the anon key) — it is safe to ship in this file.
// There is no service_role key anywhere in this app.
var SUPABASE_URL = 'https://xwekulsnfarjibawqqih.supabase.co';
var SUPABASE_KEY = 'sb_publishable_EIBE-riBIT2UCrfP0X0HmA_gUSRTGpD';

// 8961-1 "Crystal Sweeper" inventory — the audited, fixed list from
// ~/workspace/research_notes/lego-8961-1-tracker/data.json
// (139 lots, 430 pieces, catapult removed, rock monsters kept;
// v3.69: cab plate is 3036 6x8 Dark Grey x1, 3035 4x8 now x1).
// Injected verbatim at build time; do not hand-edit.
var INVENTORY_8961 = {"set": "8961-1 Crystal Sweeper", "set_img_url": "https://cdn.rebrickable.com/media/sets/8961-1.jpg", "lots": 139, "pieces": 430, "tiers": {"1": "MOST LIKELY IN BULK", "2": "MEDIUM \u2014 WORTH A DIG", "3": "LEAST LIKELY IN BULK"}, "items": [{"id": "300126-3001-Black", "qty": 16, "dim": "2 \u00d7 4 studs", "colour": "Black", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/300126.jpg"}, {"id": "4121715-2780-Black", "qty": 8, "dim": "2 studs long", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4121715.jpg"}, {"id": "614126-6141-Black", "qty": 4, "dim": "1 \u00d7 1 studs", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/614126.jpg"}, {"id": "4535739-63868-Black", "qty": 4, "dim": "2 \u00d7 1 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4535739.jpg"}, {"id": "4556158-60470-Black", "qty": 4, "dim": "1 \u00d7 2 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4556158.jpg"}, {"id": "302026-3020-Black", "qty": 2, "dim": "2 \u00d7 4 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/302026.jpg"}, {"id": "403226-4032-Black", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/403226.jpg"}, {"id": "4569733-88072-Black", "qty": 2, "dim": "1 \u00d7 2 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4569733.jpg"}, {"id": "370826-3708-Black", "qty": 2, "dim": "12 studs long", "colour": "", "any": true, "tier": 1, "cat": "Technic Axles", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/370826.jpg"}, {"id": "4526982-62462-Black", "qty": 2, "dim": "2 studs long", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4526982.jpg"}, {"id": "416226-4162-Black", "qty": 2, "dim": "1 \u00d7 8 studs", "colour": "Black", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/416226.jpg"}, {"id": "4158848-30552-Black", "qty": 1, "dim": "1 stud", "colour": "", "any": true, "tier": 1, "cat": "Technic Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4158848.jpg"}, {"id": "370726-3707-Black", "qty": 1, "dim": "8 studs long", "colour": "", "any": true, "tier": 1, "cat": "Technic Axles", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/370726.jpg"}, {"id": "4211086-6587-Dark_Stone_Grey", "qty": 13, "dim": "3 studs long", "colour": "", "any": true, "tier": 1, "cat": "Technic Axles", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211086.jpg"}, {"id": "4508553-59426-Dark_Stone_Grey", "qty": 4, "dim": "5\u00bd studs long", "colour": "", "any": true, "tier": 1, "cat": "Technic Axles", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4508553.jpg"}, {"id": "4210798-6112-Dark_Stone_Grey", "qty": 2, "dim": "1 \u00d7 12 studs", "colour": "", "any": true, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4210798.jpg"}, {"id": "4211061-3035-Dark_Stone_Grey", "qty": 1, "dim": "4 \u00d7 8 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211061.jpg"}, {"id": "4210794-3036-Dark_Stone_Grey", "qty": 1, "dim": "6 \u00d7 8 studs", "colour": "Dark Grey", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4210794.jpg"}, {"id": "4256149-3028-Dark_Stone_Grey", "qty": 2, "dim": "6 \u00d7 12 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4256149.jpg"}, {"id": "4211055-3068-Dark_Stone_Grey", "qty": 1, "dim": "2 \u00d7 2 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211055.jpg"}, {"id": "4211396-3021-Medium_Stone_Grey", "qty": 12, "dim": "2 \u00d7 3 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211396.jpg"}, {"id": "4211622-6590-Medium_Stone_Grey", "qty": 9, "dim": "1 stud", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211622.jpg"}, {"id": "4521921-54200-Medium_Stone_Grey", "qty": 8, "dim": "1 \u00d7 1 studs", "colour": "Light Grey", "any": false, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4521921.jpg"}, {"id": "4211503-4599-Medium_Stone_Grey", "qty": 6, "dim": "1 \u00d7 1 stud", "colour": "Light Grey", "any": false, "tier": 1, "cat": "Miscellaneous", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211503.jpg"}, {"id": "4211639-32073-Medium_Stone_Grey", "qty": 6, "dim": "5 studs long", "colour": "", "any": true, "tier": 1, "cat": "Technic Axles", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211639.jpg"}, {"id": "4515369-60478-Medium_Stone_Grey", "qty": 4, "dim": "1 \u00d7 2 studs", "colour": "Light Grey", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4515369.jpg"}, {"id": "4211406-3034-Medium_Stone_Grey", "qty": 3, "dim": "2 \u00d7 8 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211406.jpg"}, {"id": "4211397-3022-Medium_Stone_Grey", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Light Grey", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211397.jpg"}, {"id": "4211360-2445-Medium_Stone_Grey", "qty": 1, "dim": "2 \u00d7 12 studs", "colour": "", "any": true, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211360.jpg"}, {"id": "4211526-6143-Medium_Stone_Grey", "qty": 1, "dim": "\u00d816 mm", "colour": "Light Grey", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211526.jpg"}, {"id": "4211696-30388-Medium_Stone_Grey", "qty": 1, "dim": "1 \u00d7 6 studs", "colour": "Light Grey", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211696.jpg"}, {"id": "4215971-40902-Medium_Stone_Grey", "qty": 1, "dim": "2 \u00d7 2 studs", "colour": "Light Grey", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4215971.jpg"}, {"id": "4211483-4274-Medium_Stone_Grey", "qty": 1, "dim": "1 stud", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211483.jpg"}, {"id": "4211805-44294-Medium_Stone_Grey", "qty": 1, "dim": "7 studs long", "colour": "", "any": true, "tier": 1, "cat": "Technic Axles", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211805.jpg"}, {"id": "302201-3022-White", "qty": 3, "dim": "2 \u00d7 2 studs", "colour": "White", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/302201.jpg"}, {"id": "4140583-2540-White", "qty": 3, "dim": "1 \u00d7 2 studs", "colour": "White", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4140583.jpg"}, {"id": "408501-4085-White", "qty": 2, "dim": "1 \u00d7 1 studs", "colour": "White", "any": false, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/408501.jpg"}, {"id": "4533763-60475-White", "qty": 2, "dim": "1 \u00d7 1 studs", "colour": "White", "any": false, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4533763.jpg"}, {"id": "379401-3794-White", "qty": 1, "dim": "1 \u00d7 2 studs", "colour": "White", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/379401.jpg"}, {"id": "379501-3795-White", "qty": 1, "dim": "2 \u00d7 6 studs", "colour": "White", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/379501.jpg"}, {"id": "3005740-30057-Transparent", "qty": 6, "dim": "1 \u00d7 1 studs", "colour": "Clear", "any": false, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/3005740.jpg"}, {"id": "4206482-43093-Bright_Blue", "qty": 6, "dim": "1 stud", "colour": "Blue", "any": false, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4206482.jpg"}, {"id": "4239601-32123-Bright_Yellow", "qty": 6, "dim": "\u00bd stud", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4239601.jpg"}, {"id": "4164022-3004-Bright_Yellowish_Green", "qty": 13, "dim": "1 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4164022.jpg"}, {"id": "4164037-3023-Bright_Yellowish_Green", "qty": 13, "dim": "1 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4164037.jpg"}, {"id": "4220631-3002-Bright_Yellowish_Green", "qty": 10, "dim": "2 \u00d7 3 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4220631.jpg"}, {"id": "4187743-3710-Bright_Yellowish_Green", "qty": 7, "dim": "1 \u00d7 4 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4187743.jpg"}, {"id": "4212446-6091-Bright_Yellowish_Green", "qty": 6, "dim": "1 \u00d7 1 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4212446.jpg"}, {"id": "4537927-61678-Bright_Yellowish_Green", "qty": 6, "dim": "1 \u00d7 4 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4537927.jpg"}, {"id": "4164021-2431-Bright_Yellowish_Green", "qty": 4, "dim": "1 \u00d7 4 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4164021.jpg"}, {"id": "4220632-3003-Bright_Yellowish_Green", "qty": 4, "dim": "2 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4220632.jpg"}, {"id": "4160593-2431-Bright_Orange", "qty": 3, "dim": "1 \u00d7 4 studs", "colour": "Orange", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4160593.jpg"}, {"id": "4158355-3020-Bright_Orange", "qty": 2, "dim": "2 \u00d7 4 studs", "colour": "Orange", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4158355.jpg"}, {"id": "4234716-3010-Bright_Yellowish_Green", "qty": 2, "dim": "1 \u00d7 4 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4234716.jpg"}, {"id": "4500755-52031-Bright_Yellowish_Green", "qty": 2, "dim": "4 \u00d7 6 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4500755.jpg"}, {"id": "4504705-30565-Bright_Yellowish_Green", "qty": 2, "dim": "4 \u00d7 4 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4504705.jpg"}, {"id": "4529160-3666-Bright_Yellowish_Green", "qty": 2, "dim": "1 \u00d7 6 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4529160.jpg"}, {"id": "4541490-44126-Bright_Yellowish_Green", "qty": 2, "dim": "2 \u00d7 6 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4541490.jpg"}, {"id": "3000841-30008-Transparent_Red", "qty": 2, "dim": "1 \u00d7 1 studs", "colour": "Trans-Red", "any": false, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/3000841.jpg"}, {"id": "4538144-62462-Bright_Orange", "qty": 1, "dim": "2 studs long", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4538144.jpg"}, {"id": "4504850-3031-Bright_Yellowish_Green", "qty": 1, "dim": "4 \u00d7 4 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4504850.jpg"}, {"id": "4541957-4150-Bright_Yellowish_Green", "qty": 1, "dim": "2 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4541957.jpg"}, {"id": "4299389-56145-Black", "qty": 6, "dim": "\u00d830 mm", "colour": "Black", "any": false, "tier": 2, "cat": "Wheels and Tyres", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4299389.jpg"}, {"id": "370126-3701-Black", "qty": 2, "dim": "1 \u00d7 4 studs", "colour": "", "any": true, "tier": 2, "cat": "Technic Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/370126.jpg"}, {"id": "4100423-6087-Black", "qty": 2, "dim": "2 \u00d7 5 studs", "colour": "", "any": true, "tier": 2, "cat": "Miscellaneous", "img": "https://img.bricklink.com/ItemImage/PN/11/6087.png"}, {"id": "4216660-30367-Black", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Black", "any": false, "tier": 2, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4216660.jpg"}, {"id": "4244953-50861-Black", "qty": 2, "dim": "\u00d821 mm", "colour": "Black", "any": false, "tier": 2, "cat": "Wheels and Tyres", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4244953.jpg"}, {"id": "4502834-53992-Black", "qty": 2, "dim": "\u22482 studs long", "colour": "Black", "any": false, "tier": 2, "cat": "Technic Special", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4502834.jpg"}, {"id": "4538456-64644-Black", "qty": 2, "dim": "\u22483 studs long", "colour": "Black", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4538456.jpg"}, {"id": "4112282-6629-Black", "qty": 2, "dim": "4 \u00d7 6 studs", "colour": "Black", "any": false, "tier": 2, "cat": "Technic Beams", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4112282.jpg"}, {"id": "602026-6020-Black", "qty": 1, "dim": "1 \u00d7 4 studs", "colour": "Black", "any": false, "tier": 2, "cat": "Bars, Ladders and Fences", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/602026.jpg"}, {"id": "4153044-30663-Black", "qty": 1, "dim": "2 \u00d7 2 studs", "colour": "Black", "any": false, "tier": 2, "cat": "Miscellaneous", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4153044.jpg"}, {"id": "4527063-62698-Black", "qty": 1, "dim": "1 \u00d7 2 studs", "colour": "Black", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4527063.jpg"}, {"id": "4211064-3747-Dark_Stone_Grey", "qty": 8, "dim": "2 \u00d7 3 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211064.jpg"}, {"id": "4210631-2412-Dark_Stone_Grey", "qty": 6, "dim": "1 \u00d7 2 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4210631.jpg"}, {"id": "4540386-61409-Dark_Stone_Grey", "qty": 4, "dim": "1 \u00d7 2 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4540386.jpg"}, {"id": "4514558-3648-Dark_Stone_Grey", "qty": 3, "dim": "\u00d824 mm", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Technic Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4514558.jpg"}, {"id": "4161674-30367-Dark_Stone_Grey", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4161674.jpg"}, {"id": "4210645-30170-Dark_Stone_Grey", "qty": 2, "dim": "minifig", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4210645.jpg"}, {"id": "4219725-3633-Dark_Stone_Grey", "qty": 2, "dim": "1 \u00d7 4 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Bars, Ladders and Fences", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4219725.jpg"}, {"id": "4520307-61780-Dark_Stone_Grey", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Miscellaneous", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4520307.jpg"}, {"id": "4211054-3039-Dark_Stone_Grey", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211054.jpg"}, {"id": "4516456-60169-Dark_Stone_Grey", "qty": 1, "dim": "16 studs long", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "String, Bands and Reels", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4516456.jpg"}, {"id": "4522784-47455-Dark_Stone_Grey", "qty": 1, "dim": "\u22482 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4522784.jpg"}, {"id": "4277927-44728-Medium_Stone_Grey", "qty": 4, "dim": "1 \u00d7 2 studs", "colour": "Light Grey", "any": false, "tier": 2, "cat": "Plates Special", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4277927.jpg"}, {"id": "4211847-30360-Medium_Stone_Grey", "qty": 2, "dim": "3 \u00d7 3 studs", "colour": "Light Grey", "any": false, "tier": 2, "cat": "Technic Steering, Suspension and Engine", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211847.jpg"}, {"id": "4590443-50862-Medium_Stone_Grey", "qty": 2, "dim": "\u00d815 mm", "colour": "Light Grey", "any": false, "tier": 2, "cat": "Wheels and Tyres", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4590443.jpg"}, {"id": "4211819-4515-Medium_Stone_Grey", "qty": 1, "dim": "6 \u00d7 8 studs", "colour": "", "any": true, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211819.jpg"}, {"id": "4523403-60779-White", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "White", "any": false, "tier": 2, "cat": "Flags, Banners and Signs", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4523403.jpg"}, {"id": "4521210-60592-White", "qty": 1, "dim": "1 \u00d7 2 studs", "colour": "White", "any": false, "tier": 2, "cat": "Windows and Doors", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4521210.jpg"}, {"id": "4278412-54196-Transparent", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Clear", "any": false, "tier": 2, "cat": "Plates Round Curved and Dishes", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4278412.jpg"}, {"id": "281721-2817-Bright_Red", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Red", "any": false, "tier": 2, "cat": "Technic Special", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/281721.jpg"}, {"id": "4538780-64728-Bright_Red", "qty": 2, "dim": "\u22481 stud", "colour": "Red", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4538780.jpg"}, {"id": "4540418-30325-Bright_Blue", "qty": 2, "dim": "minifig", "colour": "Blue", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4540418.jpg"}, {"id": "4114584-33085-Bright_Yellow", "qty": 1, "dim": "\u22481 stud", "colour": "Yellow", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4114584.jpg"}, {"id": "4540385-61409-Bright_Yellowish_Green", "qty": 8, "dim": "1 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4540385.jpg"}, {"id": "4494219-4185-Bright_Yellowish_Green", "qty": 8, "dim": "\u00d824 mm", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Wheels and Tyres", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4494219.jpg"}, {"id": "4540817-32348-Bright_Orange", "qty": 6, "dim": "4 \u00d7 4 studs", "colour": "Orange", "any": false, "tier": 2, "cat": "Technic Beams", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4540817.jpg"}, {"id": "4529679-3660-Bright_Yellowish_Green", "qty": 4, "dim": "2 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4529679.jpg"}, {"id": "4244369-50746-Transparent_Bright_Orange", "qty": 4, "dim": "1 \u00d7 1 studs", "colour": "Trans-Orange", "any": false, "tier": 2, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4244369.jpg"}, {"id": "4540299-64711-Bright_Orange", "qty": 2, "dim": "\u00d862 mm", "colour": "Orange", "any": false, "tier": 2, "cat": "Wheels and Tyres", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4540299.jpg"}, {"id": "4529045-33243-Bright_Yellowish_Green", "qty": 2, "dim": "1 \u00d7 3 studs", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Bricks Curved", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4529045.jpg"}, {"id": "4261453-6536-Bright_Yellowish_Green", "qty": 2, "dim": "2 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4261453.jpg"}, {"id": "4265684-32523-Bright_Yellowish_Green", "qty": 2, "dim": "3 studs long", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Technic Beams", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4265684.jpg"}, {"id": "4508713-32009-Bright_Yellowish_Green", "qty": 2, "dim": "3 \u00d7 7 studs", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Technic Beams", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4508713.jpg"}, {"id": "4119483-30153-Transparent_Blue", "qty": 2, "dim": "1 \u00d7 1 stud", "colour": "Trans-Blue", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4119483.jpg"}, {"id": "4541538-30385-Transparent_Blue", "qty": 2, "dim": "1 \u00d7 1 stud", "colour": "Trans-Blue", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4541538.jpg"}, {"id": "4541536-30385-Transparent_Bright_Orange", "qty": 2, "dim": "1 \u00d7 1 stud", "colour": "Trans-Orange", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4541536.jpg"}, {"id": "4114505-30153-Transparent_Fluorescent_Green", "qty": 2, "dim": "1 \u00d7 1 stud", "colour": "Trans-Green", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4114505.jpg"}, {"id": "4541537-30385-Transparent_Red", "qty": 2, "dim": "1 \u00d7 1 stud", "colour": "Trans-Red", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4541537.jpg"}, {"id": "4518029-59900-Bright_Orange", "qty": 1, "dim": "1 \u00d7 1 studs", "colour": "Orange", "any": false, "tier": 2, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4518029.jpg"}, {"id": "4537923-30499-Bright_Yellowish_Green", "qty": 1, "dim": "2 \u00d7 2 studs", "colour": "Lime Green", "any": false, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4537923.jpg"}, {"id": "4552036-86209-Transparent_Brown", "qty": 1, "dim": "1 \u00d7 2 studs", "colour": "Trans-Brown", "any": false, "tier": 2, "cat": "Windows and Doors", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4552036.jpg"}, {"id": "4544720-64288-Transparent_Red", "qty": 1, "dim": "1 \u00d7 1 studs", "colour": "Trans-Red", "any": false, "tier": 2, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4544720.jpg"}, {"id": "4107558-32018-Black", "qty": 4, "dim": "1 \u00d7 14 studs", "colour": "Black", "any": false, "tier": 3, "cat": "Technic Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4107558.jpg"}, {"id": "4530673-50859-Black", "qty": 1, "dim": "6 studs long", "colour": "Black", "any": false, "tier": 3, "cat": "Transportation - Land", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4530673.jpg"}, {"id": "4539385-64450-Black", "qty": 1, "dim": "4 \u00d7 6 studs", "colour": "Black", "any": false, "tier": 3, "cat": "Miscellaneous", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4539385.jpg"}, {"id": "4211006-3837-Dark_Stone_Grey", "qty": 1, "dim": "\u22483 studs long", "colour": "Dark Grey", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4211006.jpg"}, {"id": "4542545-76382-Medium_Stone_Grey", "qty": 1, "dim": "minifig torso", "colour": "Light Grey", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4542545.jpg"}, {"id": "4538783-64713-Medium_Stone_Grey", "qty": 1, "dim": "4 \u00d7 4 studs", "colour": "Light Grey", "any": false, "tier": 3, "cat": "Bricks Round and Cones", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4538783.jpg"}, {"id": "73737-73587-White", "qty": 4, "dim": "\u22482 studs long", "colour": "White", "any": false, "tier": 3, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/73737.jpg"}, {"id": "4542547-76382-White", "qty": 1, "dim": "minifig torso", "colour": "White", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4542547.jpg"}, {"id": "85418-85418-White", "qty": 1, "dim": "sticker sheet", "colour": "White", "any": false, "tier": 3, "cat": "Stickers", "img": "http://media.peeron.com/pics/inv/custpics/thumbs/85418.1246725805.jpg"}, {"id": "4542552-85107-Bright_Blue", "qty": 2, "dim": "minifig legs", "colour": "Blue", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4542552.jpg"}, {"id": "4542171-64881-Bright_Yellow", "qty": 1, "dim": "minifig head", "colour": "Yellow", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4542171.jpg"}, {"id": "4542175-64882-Bright_Yellow", "qty": 1, "dim": "minifig head", "colour": "Yellow", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4542175.jpg"}, {"id": "4281515-41669-Bright_Orange", "qty": 24, "dim": "3 studs long", "colour": "Orange", "any": false, "tier": 3, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4281515.jpg"}, {"id": "4508647-2634-{Not_Specified}", "qty": 1, "dim": "2 \u00d7 8 studs", "colour": "White", "any": false, "tier": 3, "cat": "Windows and Doors", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4508647.jpg"}, {"id": "4521107-50860-Bright_Orange", "qty": 1, "dim": "\u22486 studs long", "colour": "Orange", "any": false, "tier": 3, "cat": "Transportation - Land", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4521107.jpg"}, {"id": "4538363-30300-Bright_Orange", "qty": 1, "dim": "8 \u00d7 12 studs", "colour": "Orange", "any": false, "tier": 3, "cat": "Plates Special", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4538363.jpg"}, {"id": "4541465-64786-Transparent_Blue", "qty": 1, "dim": "\u22482 \u00d7 2 studs", "colour": "Trans-Blue", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4541465.jpg"}, {"id": "4538017-64786-Transparent_Red", "qty": 1, "dim": "\u22482 \u00d7 2 studs", "colour": "Trans-Red", "any": false, "tier": 3, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4538017.jpg"}, {"id": "4186017-6562-Brick_Yellow", "qty": 1, "dim": "3 studs long", "colour": "", "any": true, "tier": 1, "cat": "Small pieces", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4186017.jpg"}, {"id": "4210677-30088-Dark_Stone_Grey", "qty": 1, "dim": "5 studs long", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Minifig / Accessories", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4210677.jpg"}, {"id": "4225973-48169-Dark_Stone_Grey", "qty": 1, "dim": "2 \u00d7 2 studs", "colour": "Dark Grey", "any": false, "tier": 3, "cat": "Technic Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4225973.jpg"}, {"id": "4225975-48171-Dark_Stone_Grey", "qty": 1, "dim": "2 \u00d7 2 studs", "colour": "Dark Grey", "any": false, "tier": 3, "cat": "Technic Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4225975.jpg"}, {"id": "4261715-3297-Dark_Stone_Grey", "qty": 2, "dim": "3 \u00d7 4 studs", "colour": "Dark Grey", "any": false, "tier": 2, "cat": "Sloped Bricks", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4261715.jpg"}, {"id": "4528323-60474-Dark_Stone_Grey", "qty": 1, "dim": "4 \u00d7 4 studs", "colour": "Dark Grey", "any": false, "tier": 1, "cat": "Plates", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4528323.jpg"}, {"id": "4517986-61485-Black", "qty": 1, "dim": "4 \u00d7 4 studs", "colour": "Black", "any": false, "tier": 2, "cat": "Hinges, Arms and Turntables", "img": "https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/4517986.jpg"}]};
// One-time import snapshot: Joseph's progress in the old Muse-hosted
// 8961-1 tracker, as of 2026-11-15 09:26 MST — 340 of 430 found, 96 of 138
// lots done. Key = lot id, value = pieces still to find. Used only by
// importOldProgress(); never fetched from the network.
const IMPORT_8961_PROGRESS = {"300126-3001-Black":0,"4121715-2780-Black":0,"614126-6141-Black":0,"4535739-63868-Black":0,"4556158-60470-Black":0,"302026-3020-Black":0,"403226-4032-Black":0,"4569733-88072-Black":0,"370826-3708-Black":0,"4526982-62462-Black":0,"416226-4162-Black":0,"4158848-30552-Black":0,"370726-3707-Black":0,"4211086-6587-Dark_Stone_Grey":0,"4508553-59426-Dark_Stone_Grey":0,"4210798-6112-Dark_Stone_Grey":0,"4211061-3035-Dark_Stone_Grey":0,"4256149-3028-Dark_Stone_Grey":0,"4211055-3068-Dark_Stone_Grey":0,"4211396-3021-Medium_Stone_Grey":0,"4211622-6590-Medium_Stone_Grey":0,"4521921-54200-Medium_Stone_Grey":0,"4211503-4599-Medium_Stone_Grey":0,"4211639-32073-Medium_Stone_Grey":0,"4515369-60478-Medium_Stone_Grey":0,"4211406-3034-Medium_Stone_Grey":0,"4211397-3022-Medium_Stone_Grey":0,"4211360-2445-Medium_Stone_Grey":0,"4211526-6143-Medium_Stone_Grey":0,"4211696-30388-Medium_Stone_Grey":1,"4215971-40902-Medium_Stone_Grey":1,"4211483-4274-Medium_Stone_Grey":0,"4211805-44294-Medium_Stone_Grey":0,"302201-3022-White":0,"4140583-2540-White":0,"408501-4085-White":0,"4533763-60475-White":0,"379401-3794-White":0,"379501-3795-White":0,"3005740-30057-Transparent":0,"4206482-43093-Bright_Blue":0,"4239601-32123-Bright_Yellow":0,"4164022-3004-Bright_Yellowish_Green":0,"4164037-3023-Bright_Yellowish_Green":0,"4220631-3002-Bright_Yellowish_Green":0,"4187743-3710-Bright_Yellowish_Green":0,"4212446-6091-Bright_Yellowish_Green":0,"4537927-61678-Bright_Yellowish_Green":0,"4164021-2431-Bright_Yellowish_Green":0,"4220632-3003-Bright_Yellowish_Green":0,"4160593-2431-Bright_Orange":2,"4158355-3020-Bright_Orange":0,"4234716-3010-Bright_Yellowish_Green":0,"4500755-52031-Bright_Yellowish_Green":1,"4504705-30565-Bright_Yellowish_Green":0,"4529160-3666-Bright_Yellowish_Green":0,"4541490-44126-Bright_Yellowish_Green":2,"3000841-30008-Transparent_Red":0,"4538144-62462-Bright_Orange":1,"4504850-3031-Bright_Yellowish_Green":0,"4541957-4150-Bright_Yellowish_Green":0,"4299389-56145-Black":0,"370126-3701-Black":0,"4100423-6087-Black":2,"4216660-30367-Black":2,"4244953-50861-Black":0,"4502834-53992-Black":0,"4538456-64644-Black":0,"4112282-6629-Black":0,"602026-6020-Black":0,"4153044-30663-Black":1,"4527063-62698-Black":1,"4211064-3747-Dark_Stone_Grey":0,"4210631-2412-Dark_Stone_Grey":0,"4540386-61409-Dark_Stone_Grey":0,"4514558-3648-Dark_Stone_Grey":0,"4161674-30367-Dark_Stone_Grey":2,"4210645-30170-Dark_Stone_Grey":2,"4219725-3633-Dark_Stone_Grey":2,"4520307-61780-Dark_Stone_Grey":2,"4211054-3039-Dark_Stone_Grey":0,"4516456-60169-Dark_Stone_Grey":1,"4522784-47455-Dark_Stone_Grey":0,"4277927-44728-Medium_Stone_Grey":0,"4211847-30360-Medium_Stone_Grey":0,"4590443-50862-Medium_Stone_Grey":2,"4211819-4515-Medium_Stone_Grey":1,"4523403-60779-White":2,"4521210-60592-White":1,"4278412-54196-Transparent":2,"281721-2817-Bright_Red":2,"4538780-64728-Bright_Red":1,"4540418-30325-Bright_Blue":1,"4114584-33085-Bright_Yellow":1,"4540385-61409-Bright_Yellowish_Green":0,"4494219-4185-Bright_Yellowish_Green":0,"4540817-32348-Bright_Orange":6,"4529679-3660-Bright_Yellowish_Green":0,"4244369-50746-Transparent_Bright_Orange":0,"4540299-64711-Bright_Orange":0,"4529045-33243-Bright_Yellowish_Green":0,"4261453-6536-Bright_Yellowish_Green":0,"4265684-32523-Bright_Yellowish_Green":0,"4508713-32009-Bright_Yellowish_Green":0,"4119483-30153-Transparent_Blue":2,"4541538-30385-Transparent_Blue":2,"4541536-30385-Transparent_Bright_Orange":2,"4114505-30153-Transparent_Fluorescent_Green":2,"4541537-30385-Transparent_Red":2,"4518029-59900-Bright_Orange":0,"4537923-30499-Bright_Yellowish_Green":1,"4552036-86209-Transparent_Brown":1,"4544720-64288-Transparent_Red":0,"4107558-32018-Black":0,"4530673-50859-Black":0,"4539385-64450-Black":1,"4211006-3837-Dark_Stone_Grey":0,"4542545-76382-Medium_Stone_Grey":0,"4538783-64713-Medium_Stone_Grey":1,"73737-73587-White":4,"4542547-76382-White":0,"85418-85418-White":1,"4542552-85107-Bright_Blue":0,"4542171-64881-Bright_Yellow":0,"4542175-64882-Bright_Yellow":0,"4281515-41669-Bright_Orange":24,"4508647-2634-{Not_Specified}":1,"4521107-50860-Bright_Orange":0,"4538363-30300-Bright_Orange":1,"4541465-64786-Transparent_Blue":1,"4538017-64786-Transparent_Red":1,"4186017-6562-Brick_Yellow":0,"4210677-30088-Dark_Stone_Grey":1,"4225973-48169-Dark_Stone_Grey":0,"4225975-48171-Dark_Stone_Grey":0,"4261715-3297-Dark_Stone_Grey":0,"4528323-60474-Dark_Stone_Grey":0,"4517986-61485-Black":0};

/* ---------- Supabase client (guarded: guest mode works offline) ---------- */
var sb = null;
if (window.supabase && window.supabase.createClient) {
  // Stay signed in: the session is saved in this device's own
  // localStorage and the client refreshes its own token, so closing
  // the app — or coming back tomorrow — must not ask for the password
  // again. These are the supabase-js defaults, spelled out so a CDN
  // update can never flip them silently; the key is the stock
  // sb-<project-ref>-auth-token one, so a login saved before this
  // version keeps working.
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: window.localStorage,
      storageKey: 'sb-xwekulsnfarjibawqqih-auth-token',
    },
  });
}

/* ---------- Colour families ----------
 * v3.74 audit (Joseph, Dec 13): transparent variants used to fold into
 * their base colour for BOTH the filter and the card label, so a
 * Trans-Green lot read "Lime Green" under a translucent photo and a
 * Trans-Orange lot read "Orange". The label now always says the lot's
 * real colour and the filter groups by it too — Lime Green means lime
 * green only. Lots that used to be "any colour" show the colour
 * pictured in the photo (the 3rd segment of the lot id). */
// Pictured colour (id segment, LEGO colour names) -> display colour.
// v3.67 audit: this map had only 6 entries while the import transform
// maps ~60 — an any-colour lot pictured Bright_Red formed a bogus
// "Bright Red" family the Red filter never matched. Same table as
// LEGO_TO_DISPLAY in transform.ts; keep them in agreement.
var PICTURED_FAMILY = {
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

function picturedColour(item) {
  var seg = item.id.split('-')[2] || '';
  return PICTURED_FAMILY[seg] || seg.replace(/_/g, ' ');
}

/* The colour a lot groups and displays under: its own colour, except
 * "any colour" lots group and display under the colour pictured in the
 * photo (the 3rd segment of the lot id) — the same display colour an
 * imported set stores for that element, so an any-colour lot and a
 * colour-specific lot of the same part land on one card. */
function effectiveColour(item) {
  if (item.any || !item.colour) return picturedColour(item);
  return item.colour;
}

// The colour a lot groups under, for filtering and counting: its real
// colour, no transparent folding (v3.74).
function familyOf(item) { return effectiveColour(item); }

/* The colour printed on the card: the lot's real colour — for lots that
 * used to be "any colour", the colour pictured in the photo. */
function displayColour(item) { return effectiveColour(item); }

// v3.74 — LEGO's element photos of black parts are lit so brightly the
// part reads dark grey next to a real Dark Grey lot (Joseph's Dec 13
// screenshot: 3062b and 4589 labelled Black, pictured grey; measured
// part-average grey 55 and 96 of 255). Black lots' photos get a gamma
// filter (SVG #bf-black-gamma in index.html, exponent 1.8) that pulls
// the part to true black while the white background stays white —
// brightness/contrast filters grey the background box instead.
function photoClassFor(colour) { return colour === 'Black' ? ' black-photo' : ''; }

/* Piece type: the lot's raw category (Rebrickable, with Joseph's merges:
 * Tiles fold into Plates — "anything flat is a plate" — and every
 * Minifig* category folds into 'Minifig / Accessories' (pieces, figures
 * and accessories in one bucket, so no minifig lot ever lands in
 * Miscellaneous). 'Bricks Special' + 'Containers' fold into
 * 'Miscellaneous' (the old 'Random' bucket is gone).
 * Small pieces is the one non-Rebrickable bucket: 1x1 / single-stud
 * bricks and plates, plus small Technic connectors — pins, bushes and
 * pin connectors are 1–3 studs of tiny connector, and the Technic tooth
 * (41669) and mini antenna (73587) are the same kind of small piece
 * (Joseph, 2026-11-20; the rule lives in itemCat below and in the
 * import transform, so it holds for old sets and new ones alike).
 * Future sets from the Rebrickable lookup carry
 * their own part_cat_id, so this dropdown works for any set with no
 * hand-mapping.
 *
 * Display rule (Joseph's audit, 2026-11-15; threshold loosened to 2 on
 * 2026-11-20): a raw category keeps its own section only while 2 or
 * more of its lots still have pieces left to find — fewer than 2 open
 * lots folds into 'Miscellaneous' at display time, so single-lot
 * sections never get their own dropdown entry. Tubes and Hoses
 * (2 lots) is the smallest section that stands on its own.
 * 'Minifig / Accessories' is exempt — he placed the minifig gear there
 * on purpose. Empty categories never appear: the dropdown is built
 * from the lots that are actually there. */
// Small Technic connectors are Small pieces (Joseph, 2026-11-20) —
// the same rule as the import transform, applied here so sets already
// in the app move without re-importing. Pins, bushes and pin connectors
// are 1–3 studs of tiny connector; the mini antenna (73587) and the
// Technic tooth (41669) are the same kind of small piece. Part numbers,
// so it holds for the 8961-1 list (no names) and for cached inventories
// whose stored cat is stale — a pin's old 'Technic Pins / Bushes', a
// connector's 'Tubes and Hoses', 73587's one-off Miscellaneous.
var SMALL_CONNECTOR_PARTS = { '6590': 1, '73587': 1, '41669': 1, '62462': 1 };

/* v3.90 — piece-by-piece classification audit (Joseph, Dec 17: "things
 * are definitely in the wrong section"). Every unique part in the
 * Rebrickable catalog (65,097 — a superset of every loaded/cached set)
 * plus all 1,462 lots of his five sets were checked against the v3.89
 * rules. Error classes found, each now a rule below + harness test:
 *  1. Print text hijacked keywords: a tile printed with a bow tie went
 *     to Sloped Bricks, a plate printed with gears to Technic Bricks,
 *     a tooth print to Small. -> decoration after "with ... Print" is
 *     stripped before any keyword test (cleanPartName).
 *  2. "1 x 1" matched inside "11 x 1" / "with 1 x 1 Cutout": Technic
 *     Panel 3 x 11 x 1 and Plate 2 x 3 with 1 x 1 Cutout landed in
 *     Small. -> only the FIRST footprint in the name counts, and a
 *     cutout is a hole, not the footprint.
 *  3. All Technic Connectors forced Small, including 3x6 / 4x3
 *     connector blocks. -> connectors are Small only with no footprint
 *     or a 1-wide footprint; blocks keep Technic Connectors + width.
 *  4. Wheel/tyre names are millimetres, parsed as studs ("Tyre 21 x 6"
 *     became 21x6 studs). -> mm diameter / 8 = stud width (11mm Small,
 *     15/18mm 2-wide, 21mm neither, 30.4mm 4-wide...).
 *  5. L/T/bent liftarms are 1-wide pieces with 2-D bounding boxes
 *     (Beam 3 x 5 L was excluded from Small, Beam 2 x 4 L sat in
 *     2-wide). -> liftarm shapes are width 1; beam FRAMES are not.
 *  6. Tooth count sized sprockets/turntables (Tread Sprocket Large
 *     10 Tooth -> Small; turntables' base cat was Small). -> teeth
 *     only size real gears; sprockets/turntables use diameter.
 *  7. Cloth/string/tool sizes are not footprints (Flag 2 x 2, Axle
 *     Hose Soft 11L, brick separator) -> no width section.
 *  8. Bar Ring 7L Diameter -> Small via "bar". Diameter wins.
 *  9. Minifig equipment/weapons/tools, small animals/plants/food,
 *     crystals, ball joints, worm gears, universal joints, rigid
 *     hose had no width at all -> they attach to / fit one stud: Small.
 * 10. Family umbrellas missed members: Technic Panels not in Panels,
 *     special bricks (stored Miscellaneous) not in Bricks, hinge
 *     plates not in Hinges, wedge plates, containers... -> name-family
 *     multi-membership in sectionsOf.
 * Joseph's explicit calls stand: 8/12-tooth gears Small, 16/24-tooth
 * 2-wide; Tiles are Plates; minifig body/headwear stay Minifig-only
 * (equipment/weapons also Small); explicit part overrides below only
 * where name/dim genuinely mislead. Filter/display only. */

// Decoration text ("with Bow Tie Print", "with Gear Print") describes
// ink, not shape — strip it before keyword tests.
function cleanPartName(name) {
  return String(name || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\bwith\b.*\bprint\b.*$/i, ' ')
    .replace(/\bwith\b.*\bpattern\b.*$/i, ' ')
    .replace(/\s+/g, ' ').trim();
}
/* v3.92 — nameless lots (Joseph round 3: 6091, 4287b, 41669 not
 * under Sloped). Root cause: the baked 8961-1 inventory and old
 * cached imports carry NO name field at all, so description-first
 * classification had nothing to describe; only stored cat/dim spoke,
 * and both said Small pieces. Fix: part-number -> catalog name
 * fallback for the baked set, plus a catalog-wide slope-family ID
 * set (every Rebrickable part whose name is a slope/curved-top/bow/
 * wedge/technic-tooth shape, generated Dec 17) so a nameless or
 * stale-named lot still lands in Sloped Bricks in every surface. */
var PART_NAME_FALLBACK = {"2431":"Tile 1 x 4 with Groove","2445":"Plate 2 x 12","2540":"Plate Special 1 x 2 Side Handle [Free Ends]","2780":"Technic Pin with Friction Ridges Lengthwise and Center Slots","2817":"Plate Special 2 x 2 with 2 Pin Holes","3001":"Brick 2 x 4","3002":"Brick 2 x 3","3003":"Brick 2 x 2","3004":"Brick 1 x 2","30088":"Weapon Spear Gun with Rounded Trigger and Thin Spear Base","3010":"Brick 1 x 4","30153":"Rock 1 x 1 Jewel / Gem 24 Facet","30170":"Headwear Accessory Glasses / Goggles","3020":"Plate 2 x 4","3021":"Plate 2 x 3","3022":"Plate 2 x 2","3023":"Plate 1 x 2","3028":"Plate 6 x 12","30300":"Tipper Bed 12 x 8 x 3 1/3","3031":"Plate 4 x 4","30325":"Helmet with Breathing Apparatus and Headlights","3034":"Plate 2 x 8","3035":"Plate 4 x 8","3036":"Plate 6 x 8","30360":"Cylinder 3 x 6 x 2 2/3 Horizontal Hollow Studs","30385":"Rock 1 x 1 Crystal 5 Point","30388":"Hinge Brick 1 x 6 Locking with 1 Finger Vertical End and 2 Fingers Vertical End, 9 Teeth","3039":"Brick Sloped 45\u00b0 2 x 2","30552":"Hinge Cylinder 1 x 2 Locking with 1 Finger and Axle Hole On Ends","30565":"Plate Round Corner 4 x 4","30663":"Steering Wheel Small, 2 x 2","32009":"Technic Beam 1 x 11.5 Double Bent Thick","32018":"Technic Brick 1 x 14 [13 Pin Holes]","32073":"Technic Axle 5","32348":"Technic Beam 1 x 7 Bent (4 - 4) Thick","32523":"Technic Beam 1 x 3 Thick","3297":"Brick Sloped 33\u00b0 3 x 4","33085":"Plant, Banana","33243":"Brick Curved 1 x 3 x 2","3633":"Fence Lattice 1 x 4 x 1","3660":"Brick Sloped Inverted 45\u00b0 2 x 2 [Ovoid Bottom Pin, Bar-sized Stud Holes]","3666":"Plate 1 x 6","3701":"Technic Brick 1 x 4 [3 Pin Holes]","3707":"Technic Axle 8","3708":"Technic Axle 12","3710":"Plate 1 x 4","3795":"Plate 2 x 6","3837":"Equipment Shovel [Rounded Handle End]","40902":"Hinge Brick 2 x 2 Locking with 2 Fingers Vertical and Axle Hole, 9 Teeth","4150":"Tile Round 2 x 2 with Bottom Cross","4162":"Tile 1 x 8 with Groove","41669":"Technic Tooth 1 x 3 with Axle Hole [Rounded Underside]","4185":"Technic Wedge Belt Wheel [aka Pulley]","4274":"Technic Pin 1/2 without Friction Ridges","43093":"Technic Axle Pin with Friction Ridges Lengthwise","44126":"Brick Curved 6 x 2","44294":"Technic Axle 7","44728":"Bracket 1 x 2 - 2 x 2","4515":"Brick Sloped 10\u00b0 6 x 8","47455":"Technic Rotation Joint Ball Loop with Two Perpendicular Pins with Friction","48169":"Technic Brick Special 2 x 2 with Pin Hole, Rotation Joint Socket","48171":"Technic Brick Special 2 x 2 with Pin Hole, Rotation Joint Ball Half [Vertical Side]","50860":"Fairing, Motorcycle, Dirt Bike","50861":"Tyre 21 x 6 City Motorcycle","50862":"Wheel Centre 15 x 6 City Motorcycle with Stub Axles","52031":"Brick Wedged, Curved Triple 4 x 6 x 2/3 with 4 Studs","53992":"Technic Tread Large [36 Links]","54200":"Brick Sloped 30\u00b0 1 x 1 x 2/3 (Cheese Slope)","56145":"Wheel 30.4 x 20 without Pinholes, with Reinforced Rim","59426":"Technic Axle 5.5 with Stop [Rounded Short End]","59900":"Cone 1 x 1 [Top Groove]","60169":"Chain 16L [21 Links]","6020":"Bar 7 x 3 with Double Clips (Ladder) [Straight Clips]","60474":"Plate Round 4 x 4 with Pin Hole","60478":"Plate Special 1 x 2 with Handle on End [Closed Ends]","60592":"Window 1 x 2 x 2 Flat Front","6087":"Bracket 5 x 2 x 2 1/3 with Holes, Smooth Bottom","6091":"Brick Curved 1 x 2 x 1 1/3 with Curved Top","6112":"Brick 1 x 12","61409":"Brick Sloped 18\u00b0 2 x 1 x 2/3 with 4 Slots / Grate","6141":"Plate Round 1 x 1 with Solid Stud","61485":"Turntable 4 x 4 Square Base, Locking","61678":"Brick Curved 4 x 1 No Studs [Stud Holder with Asymmetric Ridges]","61780":"Container Box 2 x 2 x 2 - Top Opening","62462":"Technic Pin Connector Round [Slotted]","62698":"Equipment Laptop","63868":"Plate Special 1 x 2 with Clip Horizontal on End","64450":"Roll Cage 6 x 4 x 3 1/3","64644":"Equipment Telescope / Torch / Spyglass, Support Round 1 x 1 x 1 2/3","64711":"Wheel Hard Plastic with Small Cleats","64713":"Cone Jagged, Drill Tip","64728":"Equipment Dynamite Sticks","6536":"Technic Axle and Pin Connector Perpendicular","6587":"Technic Axle 3 with Stud","6629":"Technic Beam 1 x 9 Bent (6 - 4) Thick","85418":"Sticker Sheet for Set 8961-1","88072":"Plate Special 1 x 2 with Bar Up [Horizontal Arm 5mm]"};
var SLOPE_PARTS = {};
('10314 10314pr0001 10314pr0002 10314pr1003 10314pr1004 10314pr1005 10314pr9996 10314pr9997 10314pr9998 10314pr9999 11153 11153pr0001 11153pr0002 11153pr0003 11153pr0004 11153pr0006 11153pr0007 11153pr0008 11153pr0009 11153pr0010 11153pr0011 11291 11291pr0001 11291pr0002 11477 11477pr0001 11477pr0002 11477pr0003 11477pr0004 11477pr0005 11477pr0006 11477pr0007 11477pr0008 11477pr0009 11477pr0010 11477pr0011 11477pr0012 11477pr0013 11477pr0014 11477pr0015 11477pr0016 11477pr0017 11477pr0018 11477pr0019 11477pr0020 11477pr0021 11477pr0022 11477pr0023 11477pr0024 11477pr0025 11477pr0026 11477pr0027 11477pr0028 11477pr0029 11477pr0030 11477pr0031 11477pr0032 11477pr0033 11477pr0034 11477pr0035 11477pr0036 11477pr0037 11477pr0038 11477pr0039 11477pr0040 11477pr0041 11477pr0042 11477pr0043 11477pr0044 11477pr0045 11477pr0046 11477pr0047 11477pr0048 11477pr0049 11477pr0050 11477pr0051 11477pr0052 11477pr0053 11477pr0054 11477pr0055 11477pr0056 11477pr0057 11477pr0058 13269 13349 13548 13548pr0001 14413 15571 15571pr0001 15571pr0002 15571pr0003 15672 1762 1762pr0001 1762pr0002 1762pr0003 1762pr0004 18052pr0001 18052pr0002 18052pr0004 18759 18759pr0001 18759pr0002 22388 22390 22391 22889 2306 2310 2341 23949 2399 24309 24309pr0001 24309pr0002 24309pr0003 24309pr0004 24309pr0005 24309pr0006 24309pr0007 24309pr0008 24309pr0009 24309pr0010 24309pr0011 24309pr0012 24309pr0013 24309pr0014 24309pr0015 24309pr0016 24309pr0017 24309pr0018 24309pr0019 24309pr0020 24309pr0021 24309pr0022 24309pr0023 2449 2449pr0001 2449pr0002 2462 2463 2464 2513 2513pr0001 2513pr0002 2513pr0003 2513pr0004 2622 2626 2743 2744 2752 28192 28192pr0002 28192pr0006 2875 2876 28884 28896 29115 29119 29119pr0001 29119pr0002 29119pr0003 29119pr0004 29119pr0005 29120 29120pr0001 29120pr0002 29120pr0003 29120pr0005 29120pr0006 2937 3010pr0080 30156 30156pr0001 30156pr0002 30156pr0003 30156pr0004 30156pr0005 30156pr0006 30180 30180pr0001 30180pr0002 30180pr0003 30181 30181pr0001 30182 30182pr0001 30182pr0002 30182pr0003 30183 30183pr0001 30235 30249 30249pr0001 30277 30283 30288 30299 30343c01 30343c02 30363 30363pr0001 30363pr0002 30363pr0003 30363pr0004 30363pr0005 30363pr0006 30363pr0007 30363pr0008 30363pr0009 30363pr0010 30363pr0011 30363pr0012 30363pr0013 30363pr0014 3037 30373 3037b 3037f 3037pr0001 3037pr0002 3037pr0003 3037pr0004 3037pr0005 3037pr0006 3037pr0007 3037pr0008 3037pr0009 3037pr0010 3037pr0011 3037pr0012 3037pr0013 3037pr0014 3037pr0015 3037pr0016 3037pr0017 3037pr0018 3037pr0019 3037pr0020 3037pr0021 3038 30382 3038pr0001 3038pr0002 3038pr0003 3039 30390a 30390b 3039f 3039pr0001 3039pr0002 3039pr0004 3039pr0005 3039pr0006 3039pr0007 3039pr0008 3039pr0009 3039pr0010 3039pr0011 3039pr0012 3039pr0013 3039pr0014 3039pr0015 3039pr0016 3039pr0017 3039pr0018 3039pr0019 3039pr0020 3039pr0021 3039pr0022 3039pr0023 3039pr0025 3039pr0026 3039pr0027 3039pr0028 3039pr0029 3039pr0030 3039pr0031 3039pr0032 3039pr0062 3039pr0076 3039pr0114 3039pr9949 3039pr9950 3039pr9952 3039pr9953 3039pr9954 3039pr9955 3039pr9956 3039pr9957 3039pr9958 3039pr9959 3039pr9960 3039pr9961 3039pr9962 3039pr9963 3039pr9964 3039pr9965 3039pr9966 3039pr9967 3039pr9968 3039pr9969 3039pr9970 3039pr9971 3039pr9972 3039pr9973 3039pr9974 3039pr9975 3039pr9976 3039pr9977 3039pr9978 3039pr9979 3039pr9980 3039pr9981 3039pr9982 3039pr9983 3039pr9984 3039pr9985 3039pr9986 3039pr9987 3039pr9988 3039pr9989 3039pr9990 3039pr9991 3039pr9992 3039pr9993 3039pr9994 3039pr9995 3039pr9996 3039pr9997 3039pr9998 3039pr9999 3040a 3040apr0001 3040b 3040bpr0001 3040bpr0002 3040bpr0003 3040bpr0004 3040bpr0005 3040bpr0006 3040bpr0007 3040bpr0008 3040bpr0009 3040bpr0010 3040bpr0011 3040bpr0012 3040bpr0013 3040bpr9998 3040bpr9999 3041 3041pr0001 3041pr0002 3041pr0003 3042 3043 3044a 3044b 3044bpr0001 3044c 3045 3046a 3046b 30474 30474pr0001 30474pr0002 30474pr0003 30474pr0004 30474pr0005 30474pr0006 30474pr0007 30474pr0008 3048a 3048b 3048c 3049a 3049c 3049d 3049dpr0001 30505 30601 30601pr0001 30601pr0002 30601pr0003 30601pr0004 30601pr0005 30601pr0006 30601pr0007 30602 30603 30603pr0001 30603pr0002 30603pr0003 30603pr0004 30603pr0005 30603pr0006 30603pr0007 30603pr0008 30603pr0009 30603pr0010 30603pr0011 30603pr0012 30603pr0013 30603pr0014 30603pr0015 30603pr0016 30603pr0017 30603pr0018 30840pr0001 3135 3135c01 3135c02 3135c03 3135c04 32083 32084 32085 32739 32802 3297 3297mia 3297mib 3297pr0001 3297pr0002 3297pr0003 3297pr0004 3297pr0005 3297pr0006 3297pr0007 3297pr0008 3297pr0009 3297pr0010 3297pr0011 3297pr0012 3297pr0013 3297pr0014 3297pr0015 3297pr0016 3297pr0017 3297pr0018 3297pr0019 3297pr0020 3297pr0021 3297pr0022 3297pr0023 3297pr0024 3297pr0025 3297pr0026 3297pr0027 3297pr0028 3297pr0029 3298 3298mia 3298mib 3298pr0001 3298pr0002 3298pr0003 3298pr0004 3298pr0005 3298pr0006 3298pr0007 3298pr0008 3298pr0009 3298pr0010 3298pr0011 3298pr0012 3298pr0013 3298pr0014 3298pr0015 3298pr0016 3298pr0017 3298pr0018 3298pr0019 3298pr0020 3298pr0021 3298pr0022 3298pr0023 3298pr0024 3298pr0025 3298pr0026 3298pr0027 3298pr0028 3298pr0029 3298pr0030 3298pr0031 3298pr0032 3298pr0033 3298pr0034 3298pr0035 3298pr0036 3298pr0037 3298pr0038 3298pr0039 3298pr0040 3298pr0041 3298pr0042 3298pr0043 3298pr0044 3298pr0045 3298pr0046 3298pr0047 3298pr0048 3298pr0049 3298pr0050 3298pr0051 3298pr0052 3299 3299mia 3299pr0001 3299pr0002 3299pr0003 3300 33055 3388 3388pr0001 3389 3389pr0001 3436 3476 3504 3504pr0001 3504pr0002 3504pr0003 3504pr0004 3504pr0005 3504pr0006 3504pr0007 3505 3505pr0001 3505pr0002 3505pr0003 3505pr0004 3505pr0005 3505pr0006 3505pr0007 3536 35464 3563 3563pr0001 3563pr0002 3563pr0003 3573 3573pr0001 3573pr0002 3573pr0003 3660 3660a 3660b 3660pr0001 3660pr0002 3660pr0003 3660pr0004 3660pr0005 3660pr0006 3660pr0007 3660pr0008 3660pr0009 3660pr0010 3665 3665a 3665pr0001 3675 3676 3678a 3678apr0001 3678apr0002 3678apr0003 3678apr0004 3678b 3678bpr0001 3678bpr0002 3678bpr0003 3678bpr0004 3678bpr0005 3678bpr0006 3678bpr0007 3678bpr0008 3678bpr0009 3678bpr0010 3678bpr0011 3678bpr0012 3678bpr0013 3678bpr0014 3678bpr0015 3678bpr0016 3678bpr0017 3678bpr0018 3678bpr0019 3678bpr0020 3678bpr0021 3678bpr0022 3678bpr0023 3678bpr0024 3678bpr0025 3678bpr0026 3678bpr0027 3678bpr0028 3678bpr0029 3678bpr0030 3678bpr0031 3678bpr0032 3678bpr0033 3678bpr0034 3678bpr0035 3678bpr0036 3678bpr0037 3678bpr0038 3678bpr0039 3678bpr0040 3678bpr0041 3678bpr0042 3678bpr0043 3678bpr0044 3678bpr0045 3678bpr0046 3678bpr0047 3678bpr0048 3678bpr0049 3678bpr0050 3678bpr0051 3678bpr0052 3678bpr0053 3678bpr0054 3678bpr0055 3678bpr0056 3678bpr0057 3678bpr0058 3678bpr0059 3678bpr0060 3678bpr0061 3678bpr0062 3678bpr0063 3678bpr0064 3678bpr0065 3678bpr0066 3678bpr0067 3678bpr0068 3678bpr0069 3678bpr0070 3678bpr0071 3678bpr0072 3678bpr0073 3678bpr0074 3678bpr0075 3678bpr0076 3678bpr0077 3678bpr0078 3678bpr0079 3678bpr0080 3678bpr0095 3684 3684b 3684pr0001 3685 3688 3688pr0001 3688pr0002 37352 37352pr0001 37352pr0002 37352pr0003 37352pr0004 37352pr0005 37352pr0006 37352pr0007 37352pr0008 37352pr0009 37352pr0010 37352pr0011 37352pr0012 37352pr0013 37352pr0014 37352pr0015 37352pr0016 37352pr0017 37352pr0018 37352pr0019 37352pr0020 37352pr0021 37352pr0022 37352pr0023 37352pr0024 37352pr0025 37352pr0026 37352pr0027 37352pr0028 37352pr0029 37352pr0030 37352pr0033 37352pr0034 37352pr0037 37352pr0040 37352pr0041 37352pr0042 37352pr9999 3747a 3747b 3939 3939pr0001 3939pr0002 3939pr0003 3939pr0004 3939pr0005 4089 40996 4161 4161pr0001 41669 41747 41747pr0001 41747pr0002 41747pr0003 41747pr0004 41747pr0005 41747pr0006 41747pr0007 41747pr0008 41747pr0009 41747pr0010 41747pr0011 41747pr0012 41747pr0013 41747pr0014 41747pr0015 41747pr0016 41747pr0017 41747pr0018 41747pr0019 41747pr0020 41747pr0021 41748 41748pr0001 41748pr0002 41748pr0003 41748pr0004 41748pr0005 41748pr0006 41748pr0007 41748pr0008 41748pr0009 41748pr0010 41748pr0011 41748pr0012 41748pr0013 41748pr0014 41748pr0015 41748pr0016 41748pr0017 41748pr0018 41748pr0019 41748pr0020 41748pr0021 41749 41749pr0001 41749pr0002 41749pr0003 41749pr0004 41749pr0005 41749pr0006 41749pr0007 41749pr0008 41749pr0009 41749pr0010 41749pr0011 41749pr0012 41749pr0013 41750 41750pr0001 41750pr0002 41750pr0003 41750pr0004 41750pr0005 41750pr0006 41750pr0007 41750pr0008 41750pr0009 41750pr0010 41750pr0011 41750pr0012 41764 41765 41767 41768 42021 42060 42060pr0001 42060pr0002 42060pr0003 42060pr0004 42060pr0005 42060pr0006 42060pr0007 42060pr0008 42060pr0009 42061 42061pr0001 42061pr0002 42061pr0003 42061pr0004 42061pr0005 42061pr0006 42061pr0007 42061pr0008 42061pr0009 4228 4286 42862 42863 4286pr0001 4286pr0002 4287a 4287b 4287c 42918 42918pr0001 42918pr0002 42918pr0003 42918pr0004 42918pr0005 42918pr0006 4323 4365 43708 43710 43710pr0001 43711 43711pr0001 43712 43713 43720 43721 4445 44571 4460a 4460b 44665 44675 44851 4509 4515 4515pr0001 4515pr0002 4515pr0003 4515pr0004 4515pr0005 4515pr0006 4515pr0007 4515pr0008 4515pr0009 45301 45301pr0001 45677 45677pr0001 45677pr0002 45677pr0003 45677pr0004 45677pr0005 45677pr0006 45677pr0007 45677pr0008 45677pr0009 45677pr0010 45677pr0011 45677pr0012 45677pr0013 45677pr0014 45677pr0015 45677pr0016 45677pr0017 45677pr0018 45677pr0019 45677pr0020 45677pr0021 45677pr0022 45677pr0023 45677pr0024 45677pr0025 45677pr0026 45677pr0027 45677pr0028 45677pr0029 45677pr0030 45677pr0031 45677pr0032 45677pr0033 45677pr0034 45677pr0035 45677pr0036 45677pr0037 4569 4569pr0001 4569pr0002 4652 47406 47456 47457 47457pr0001 47457pr0002 47458 47458pr0001 47753 47753pr0001 47753pr0002 47753pr0003 47753pr0004 47753pr0005 47753pr0006 47753pr0007 47753pr0008 47753pr0009 47753pr0010 47753pr0011 47753pr0012 47753pr0013 47753pr0014 47753pr0015 47753pr0016 47753pr0017 47753pr0018 47753pr0019 47753pr0020 47753pr0021 47753pr0022 47753pr0023 47753pr0024 47753pr0025 47757 47757pr0001 47757pr0002 47757pr0003 47759 47759pr0001 47759pr0002 47759pr0003 47759pr0004 47759pr0005 47759pr0006 47759pr0007 47759pr0008 48165 48267 4854 4855 4856a 4856b 4857 4858 4858pr0001 4858pr0002 4858pr0003 4858pr0004 4858pr0005 4858pr0006 4858pr0007 4861 4861a 4861pr0001 4871 48933 48933pr0001 48933pr0002 48933pr0003 48933pr0004 48933pr0005 48933pr0006 48933pr0007 48933pr0008 48933pr0009 49307 49618 49618pr0001 49618pr0002 50373 5093 5093pr0001 5093pr0002 5093pr0003 5093pr0004 5093pr0005 5093pr0006 50948 50948pr0001 5095 50950 50950pr0001 50950pr0002 50950pr0003 50950pr0004 50950pr0005 50950pr0006 50950pr0007 50950pr0008 50950pr0009 50950pr0010 50950pr0011 50950pr0012 50950pr0013 50950pr0014 50950pr0015 50955 50955pr0001 50955pr0002 50955pr0003 50955pr0004 50956 50956pr0001 50956pr0002 50956pr0003 50956pr0004 5095pr0001 5095pr0002 5095pr0003 5095pr0004 5095pr0005 5117 5119 5120 52031 52031pr0001 52031pr0002 52031pr0003 52031pr0004 52031pr0005 52031pr0006 52031pr0007 52031pr0008 52031pr0009 52501 5382 5382pr0001 5382pr0002 5404 5404pr0001 5404pr0002 54096 5414 5414pr0001 5414pr0002 5414pr0003 5415 5415pr0001 5415pr0002 5415pr0003 54200 54200pr0001 54200pr0002 54200pr0003 54200pr0004 54200pr0005 54200pr0006 54200pr0007 54200pr0008 54200pr0009 54200pr0010 54200pr0011 54200pr0012 54200pr0013 54200pr0014 54200pr0015 54200pr0016 54200pr0017 54200pr0018 54200pr0019 54200pr0020 54200pr0021 54200pr0022 54200pr0023 54200pr0024 54200pr0025 54200pr0026 54200pr0027 54200pr0028 54200pr0029 54200pr0030 54200pr0031 54200pr0032 54200pr0033 54200pr0034 54200pr0035 54200pr0036 54200pr0037 54200pr0038 54200pr0039 54200pr0040 5540 559c01 559c02 5600cdb01 5654 5711 5711pr0001 58181 58181pr0003 5830 5830pr0001 5841 58846 60219 6032 6044 60477 60477pr0001 60481 60481pr0001 6058 6069 6069pr0001 6069pr0002 6069pr0003 6069pr0004 6069pr0005 6069pr0006 6069pr0007 6069pr0008 6069pr0009 6069pr0010 6091 61068 61068pr0001 6107 61409 6153a 6153apr0001 6153apr0002 6153apr0003 6153apr0004 6153apr0005 6153apr0006 6153b 61678 61765 61767 61768 61769 61770 6191 6192a 6192b 6192bpr0001 6192bpr0002 6192bpr0003 6192bpr0004 6216 6216pr0001 6216pr0002 6216pr0003 64225 64225pr0001 64225pr0002 64225pr0003 64225pr0004 64225pr0005 64225pr0006 64225pr0007 64225pr0008 64225pr0009 64225pr0010 64225pr0011 64225pr0012 64225pr0013 64225pr0014 64225pr0015 64225pr0016 64225pr0017 64225pr0018 64225pr0019 64225pr0020 64225pr0021 64225pr0022 64225pr0023 64225pr0024 64225pr0025 64225pr0026 64225pr9997 64225pr9998 64225pr9999 64867 64867pr0001 64867pr0002 64867pr0003 64867pr0004 6564 6565 66956 66956pr0001 66956pr0002 66956pr0003 66956pr0004 67013pat0001 67440 67931pat0001 6929 6929pr0001 6929pr0002 6929pr0003 6929pr0004 6929pr0021 6929pr0022 6930 6930pr0001 6930pr0002 6930pr0003 6930pr0004 6930pr0021 6930pr0022 7037 7062 7064 7134 71771 7241 72454 7261 73715pat0001 7519 7520 75539 7664 7664pr0001 76795 7680 76959 7821 7821pr0001 7825 7826 7827 7835 7835pr0001 7835pr0002 787 787c01 787c02 787c03 787c04 787c05 78886 789 79756 79756pr0001 79756pr0002 79756pr0003 79756pr0004 79756pr0005 79756pr0006 79756pr0007 79757 79897 8005 80177 80177pr0001 80177pr0002 80177pr0003 80177pr0004 80177pr0005 80177pr0006 80177pr0007 80177pr0008 80177pr0009 80177pr0010 80177pr0011 80177pr0012 80177pr0013 80177pr0014 80177pr0015 80177pr0016 80178 80178pr0001 80178pr0002 80178pr0003 80178pr0004 80178pr0005 80178pr0006 80178pr0007 80178pr0008 80178pr0009 80178pr0010 80178pr0011 80178pr0012 80178pr0013 80178pr0014 80178pr0015 80178pr0020 8034 80545 8166 8166cdb01 8179 8235 8235pr0001 8235pr0002 8235pr0003 8235pr0004 8235pr0005 8235pr0006 8235pr0007 8235pr0008 8235pr0009 8235pr0010 8235pr0011 8236 8236pr0001 8236pr0002 8236pr0003 8236pr0004 8236pr0005 8236pr0006 8236pr0007 8236pr0008 8236pr0009 8236pr0010 8279 84605 84612 8496cdb01 8563 85776 85780 85984 85984pr0001 85984pr0002 85984pr0003 85984pr0004 85984pr0005 85984pr0006 85984pr0007 85984pr0008 85984pr0009 85984pr0010 85984pr0011 85984pr0012 85984pr0013 85984pr0014 85984pr0015 85984pr0016 85984pr0017 85984pr0018 85984pr0019 85984pr0020 85984pr0021 85984pr0022 85984pr0023 85984pr0024 85984pr0025 85984pr0026 85984pr0027 85984pr0028 85984pr0029 85984pr0030 85984pr0031 85984pr0032 85984pr0033 85984pr0034 85984pr0035 85984pr0036 85984pr0037 85984pr0038 85984pr0039 85984pr0040 85984pr0041 85984pr0042 85984pr0043 85984pr0044 85984pr0045 85984pr0046 85984pr0047 85984pr0048 85984pr0049 85984pr0050 85984pr0051 85984pr0052 85984pr0053 85984pr0054 85984pr0055 85984pr0056 85984pr0057 85984pr0058 85984pr0059 85984pr0143 85984pr9990 85984pr9991 85984pr9993 85984pr9996 85984pr9997 85984pr9998 85984pr9999 86148 87620 88930 88930pr0001 88930pr0002 88930pr0003 88930pr0004 88930pr0005 88930pr0006 88930pr0007 88930pr0008 88930pr0009 88930pr0010 88930pr0011 88930pr0012 88930pr0013 88930pr0014 88930pr0015 88930pr0016 88930pr0017 88930pr0018 88930pr0019 88930pr0020 88930pr0021 88930pr0022 88930pr0023 88930pr0024 88930pr0025 88930pr0026 88930pr0027 88930pr0028 88930pr0029 88930pr0030 88930pr0031 88930pr0032 88930pr0033 88930pr0034 88930pr0035 88930pr0036 88930pr0037 88930pr0038 88930pr0039 88930pr0040 88930pr0041 88930pr0042 88930pr0043 88930pr0044 88930pr0045 88930pr0046 88930pr0047 88930pr0048 88930pr0049 88930pr0050 88930pr0051 88930pr0052 88930pr0053 88930pr0054 88930pr0055 88930pr0200 88930pr9993 88930pr9995 88930pr9996 88930pr9997 88930pr9998 88930pr9999 89680 89680pr0001 90201 905c01pr0001 92946 93273 93273pr0001 93273pr0002 93273pr0003 93273pr0004 93273pr0005 93273pr0006 93273pr0007 93273pr0008 93273pr0009 93273pr0010 93273pr0011 93273pr0012 93273pr0013 93273pr0014 93273pr0015 93273pr0016 93273pr0017 93273pr0018 93273pr0019 93273pr0020 93273pr0021 93273pr0022 93273pr0023 93273pr0024 93273pr0025 93273pr0026 93273pr0027 93273pr0028 93273pr0029 93273pr0030 93273pr0031 93273pr0032 93273pr0033 93273pr0034 93273pr0035 93273pr0036 93273pr9988 93273pr9989 93273pr9991 93273pr9992 93273pr9993 93273pr9994 93273pr9995 93273pr9996 93273pr9997 93273pr9998 93273pr9999 93348 93348pr0001 93348pr0002 93348pr0003 93589 93589pr0001 93589pr0002 93589pr0003 93591 93591pr0001 93591pr0002 93591pr0003 93591pr0004 93591pr0007 93591pr0009 93591pr0010 93591pr0012 93591pr0013 93591pr0014 93591pr0015 93591pr0016 93591pr0017 93591pr0018 93591pr0019 93591pr0020 93591pr0021 93591pr0023 93591pr0024 93591pr0025 93606 93606pr0001 93606pr0002 93606pr0003 93606pr0004 93606pr0005 93606pr0006 93606pr0007 93606pr0008 93606pr0009 93606pr0010 93606pr0011 93606pr0012 93606pr0013 93606pr0014 93606pr0015 93606pr0016 93606pr0017 93606pr0018 93606pr0019 93606pr0020 93606pr0021 93606pr0022 93606pr0023 93606pr0024 93606pr0025 93606pr0026 93606pr0027 93606pr0028 93606pr0029 93606pr0030 93606pr0031 93606pr0032 93606pr0033 93606pr0034 93606pr0035 93606pr0036 93606pr0037 93606pr0038 93606pr0039 93606pr0040 93606pr0041 93606pr0042 93606pr0043 93606pr0044 93606pr0045 93606pr0046 95188 962 98560 98560pr0001 98560pr0002 99301 99563 cardupn0081 upn0028 upn0286 upn0287').split(' ').forEach(function (p) { SLOPE_PARTS[p] = 1; });
function partNameOf(item) {
  var n = cleanPartName(item && item.name);
  if (n) return n;
  return cleanPartName(PART_NAME_FALLBACK[partNumOf(item)] || '');
}
// First NxN footprint in a name (decimals allowed). A later "1 x 1
// Cutout" is a hole; "11 x 1" is eleven by one.
function footprintOf(name) {
  var m = String(name || '').match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i);
  return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
}
// Name-family -> base section, for correcting keyword-hijacked stored
// categories at display time (cached lots keep their stored data).
function familyFromName(name) {
  var n = name;
  if (/^duplo/i.test(n)) return 'Duplo, Quatro and Primo';
  if (/^modulex/i.test(n)) return 'Modulex';
  if (/^minidoll|^large figure/i.test(n)) return 'Minifig / Accessories';
  if (/^technic panel/i.test(n)) return 'Technic Panels';
  if (/^technic beam/i.test(n)) return 'Technic Beams';
  if (/connector|technic block/i.test(n)) return 'Technic Connectors';
  if (/^technic (gear|gearbox|worm gear)|^gear rack|^worm gear|gearbox/i.test(n)) return 'Technic Bricks';
  if (/^technic/i.test(n)) return 'Technic Special';
  if (/^plate special/i.test(n)) return 'Plates Special';
  if (/^plate (round|oval)|^dish/i.test(n)) return 'Plates Round Curved and Dishes';
  if (/^wedge plate/i.test(n)) return 'Plates Wedged';
  if (/^(plate|tile|baseplate)\b/i.test(n)) return 'Plates';
  if (/^(brick sloped|slope|brick curved.*slope)/i.test(n)) return 'Sloped Bricks';
  if (/^brick wedged/i.test(n)) return 'Bricks Wedged';
  if (/^brick curved/i.test(n)) return 'Bricks Curved';
  if (/^brick (round|arch)|^cone|^cylinder/i.test(n)) return 'Bricks Round and Cones';
  if (/^brick\b/i.test(n)) return 'Bricks';
  if (/^panel\b/i.test(n)) return 'Panels';
  if (/^(window|door|glass)\b/i.test(n)) return 'Windows and Doors';
  if (/^(flag|banner|sign)\b/i.test(n)) return 'Flags, Banners and Signs';
  if (/^(wheel|tyre|tire|hub)\b/i.test(n)) return 'Wheels and Tyres';
  if (/^(animal|creature|insect)\b/i.test(n)) return 'Animals / Creatures';
  if (/^(plant|flower|leaf|leaves)\b/i.test(n)) return 'Plants & Trees';
  if (/^(minifig|equipment|weapon|tool,|sports|musical|book|bag|ring|food)\b/i.test(n)) return 'Minifig / Accessories';
  if (/^duplo/i.test(n)) return 'Duplo, Quatro and Primo';
  if (/^(boat|hull|ship)\b/i.test(n)) return 'Transportation - Sea and Air';
  if (/^sticker/i.test(n)) return 'Stickers';
  if (/^(string|rubber|chain)\b/i.test(n)) return 'String, Bands and Reels';
  if (/^(hose|tube)\b/i.test(n)) return 'Tubes and Hoses';
  if (/^(bar|ladder|fence|gate|antenna|lever|handle)\b/i.test(n)) return 'Bars, Ladders and Fences';
  if (/^(hinge|turntable|arm\b)/i.test(n)) return 'Hinges, Arms and Turntables';
  if (/^(launcher|projectile|cannon)\b/i.test(n)) return 'Projectiles / Launchers';
  if (/^(wave|flame|lightning|energy|smoke|cloud|ghost)\b/i.test(n)) return 'Energy Effects';
  if (/^rock\b/i.test(n)) return 'Rock';
  if (/^minidoll|^large figure/i.test(n)) return 'Minifig / Accessories';
  if (/^(belville|scala|clikits|fabuland)/i.test(n)) return 'Belville, Scala and Fabuland';
  if (/^modulex/i.test(n)) return 'Modulex';
  if (/^(plane|helicopter|vehicle|car|truck|train|boat|ship|hull)/i.test(n)) return 'Transportation - Sea and Air';
  if (/gearbox/i.test(n)) return 'Technic Bricks';
  if (/^(container|box|crate|bucket|barrel|chest|bracket)\b/i.test(n)) return 'Miscellaneous';
  return null;
}
function isTrueGear(name) {
  return /\bgear\b|\bgearwheel\b/i.test(name) &&
    !/sprocket|turntable|duplo|landing gear|gear catcher|gear hole|wheel|large figure|gear shifter|^play gear|fits gear/i.test(name) &&
    !/^plate|^tile|^brick special/i.test(name);
}
function isBowBrick(name) {
  return /\bbow\b/i.test(name) && /brick|arch|curved|slope/i.test(name) &&
    !/boat|hull|tie|print/i.test(name);
}
function itemCat(item) {
  var pn = partNumOf(item);
  if (SMALL_CONNECTOR_PARTS[pn]) return 'Small pieces';
  var name = partNameOf(item);
  var cat = item.cat || 'Other';
  if (cat === 'Technic Pins / Bushes') return 'Small pieces';
  if (cat === 'Technic Connectors') {
    var fp = footprintOf(name);
    // Connector blocks (3x6, 4x3...) are not small pieces.
    if (fp && Math.min(fp[0], fp[1]) >= 2) return 'Technic Connectors';
    return 'Small pieces';
  }
  if (name) {
    var fam = familyFromName(name);
    if (/^(modulex|duplo)\b/i.test(name) && fam && /Small|Sloped|Technic Bricks|Gear Parts/.test(cat)) return fam;
    if (/^wedge plate/i.test(name)) return 'Plates Wedged';
    // Stored cats that keyword rules could hijack get re-derived from
    // the name when the name does not justify them.
    if (cat === 'Small pieces') {
      var fp2 = footprintOf(name);
      var smallOk = fp2 ? Math.min(fp2[0], fp2[1]) <= 1 :
        /pin|bush|connector|technic tooth|antenna/i.test(name);
      if (!smallOk) return fam || 'Miscellaneous';
    }
    if (cat === 'Sloped Bricks' && !/slop|arch|ramp|roof|wedge/i.test(name) && !isBowBrick(name)) return fam || 'Miscellaneous';
    if (cat === 'Technic Bricks' && !/^technic/i.test(name) && !isTrueGear(name) &&
        !/sprocket/i.test(name)) return fam || 'Miscellaneous';
  }
  return cat;
}

// Lots still open (pieces remaining) per raw category, per set — rebuilt
// when the selection loads and whenever a count changes, so the fold
// follows what is actually left to find, not the full inventory.
// In a multi-set view the fold also counts distinct merged pieces per
// category (catLotCountMerged), so a merged card folds the same way the
// cards around it do.
var catLotCount = {};
var catLotCountMerged = {};
function rebuildCatCounts() {
  catLotCount = {};
  items.forEach(function (it) {
    if (remOf(it) <= 0) return; // a fully found lot no longer holds a section open
    var m = catLotCount[it.setKey] || (catLotCount[it.setKey] = {});
    var c = itemCat(it);
    m[c] = (m[c] || 0) + 1;
  });
  catLotCountMerged = {};
  if (selectedKeys.length > 1) {
    viewList().forEach(function (it) {
      if (remOf(it) <= 0) return;
      var c = itemCat(it);
      catLotCountMerged[c] = (catLotCountMerged[c] || 0) + 1;
    });
  }
}

// The category shown in the type dropdown and used by the type filter.
function displayCat(item) {
  // v3.88 — every piece keeps its own category place. The old fold
  // (categories with <2 open lots -> Miscellaneous) made pieces
  // vanish from their type filter (Joseph's red 2x4 plate under
  // Plates), so no folding: Plates is always Plates.
  return itemCat(item);
}

/* v3.89 — multi-section membership (Joseph, Dec 17): a piece appears
 * in EVERY section it plausibly belongs to, so he never digs through
 * sections to find one piece. 'Small pieces' = anything 1 stud wide
 * or attaching to 1 stud (incl. Technic pieces 1-wide at the bottom
 * even if 2+ long: beams, axles, pins, bars, 1xN plates/bricks).
 * NEW '2 studs wide' = anything 2 studs wide (2xN). Diameter counts
 * as width for round parts: gears (8/12-tooth ~1 wide -> Small;
 * 16/24-tooth ~2 wide -> 2 studs wide, per Joseph), wheels,
 * turntables. Family umbrellas: Plates/Bricks/Technic families also appear
 * under Plates/Bricks/Technic. Filter/display only — lots are the
 * same objects, so updating in one section updates everywhere.
 * v3.90 width rules: see the audit block above itemCat. */
var ONE_WIDE_CATS = { 'Technic Axles':1, 'Technic Pins / Bushes':1 };
// Explicit widths where name/dim genuinely mislead (documented):
var PART_WIDTH = {
  '3648': 2,   // Technic Gear 24 Tooth (8961 dim says Ø24mm; Joseph: 24t = 2-wide)
  '4185': 3,   // Technic Wedge Belt Wheel / Pulley, Ø24mm
  '64711': 8,  // Wheel Hard Plastic with Small Cleats, Ø62mm
  '64712': 8,  // Wheel Hard Plastic with Small Cleats and Flanges, giant
  '57519': 3,  // Technic Tread Sprocket Large, 10 Tooth (~3 studs across)
  '57520': 2,  // Technic Tread Sprocket Small, 6 Tooth
  '42529': 4,  // Technic Tread Sprocket Large Diameter, 14 Tooth
  '6020': 3,   // Bar 7 x 3 with Double Clips (Ladder) — 3 wide, not 1
  '53992': 2,  // Technic Tread Large link width
  '88323': 2,  // Technic Link Tread Wide
  '64786': 1,  // Rock Crystal (attaches to one stud)
  '32072': 2,  // Technic Knob Wheel
  '30166': 2,  // Plate Special / Shield Rectangular with 4 Studs
  '6536': 1    // Technic Axle and Pin Connector Perpendicular (1-wide arms, 2x2 bbox)
};
// Bent/L/T liftarms in the nameless 8961-1 list (shape = 1 wide):
var LIFTARM_PARTS = { '32348':1, '32009':1, '6629':1, '32523':1 };
function studWidth(item) {
  var pn = partNumOf(item);
  if (PART_WIDTH[pn] !== undefined) return PART_WIDTH[pn];
  if (LIFTARM_PARTS[pn]) return 1;
  if (SMALL_CONNECTOR_PARTS[pn]) return 1;
  var name = partNameOf(item);
  var cat = item.cat || '';
  var dim = String(item.dim || '');
  // No width section: cloth/flag/string/sticker/tool sizes are not a
  // stud footprint; Duplo/Modulex studs are a different grid.
  if (/^sticker|sticker sheet|sail|cape|tent fabric|poster|booklet|trading card/i.test(name)) return null;
  if (/^(flag|banner)\b/i.test(name) || cat === 'Flags, Banners and Signs' && /^flag/i.test(name)) return null;
  if (/^string\b|rubber band|axle hose|hose soft|separator tool|brick separator/i.test(name)) return null;
  if (/^duplo|^modulex/i.test(name) || /Duplo|Modulex/.test(cat)) return null;
  if (/^chain\b/i.test(name)) return null;
  // Minifig body/headwear/hair stay Minifig-only (Joseph's bucket);
  // equipment/weapons/tools are also Small (below).
  if (/^minifig (torso|legs|head|upper|lower)|^headwear|^hair\b|helmet/i.test(name)) return null;
  if (/minifig (torso|legs|head)/i.test(dim)) return null;
  // Gears: teeth size real gears only (Joseph's mapping).
  if (name && isTrueGear(name)) {
    if (/worm gear/i.test(name)) return 1;
    var g = name.match(/(\d+)\s*[- ]?tooth/i);
    if (g) { var teeth = parseInt(g[1], 10);
      if (teeth <= 12) return 1;
      if (teeth <= 24) return 2;
      return Math.round(teeth / 8); }
    var gfp = footprintOf(name);
    if (gfp) return Math.min(gfp[0], gfp[1]);
    return null;
  }
  // Sprockets/turntables: diameter, never teeth, never Small by word.
  if (/sprocket/i.test(name)) return /small/i.test(name) ? 2 : 3;
  if (/turntable/i.test(name)) {
    var tfp = footprintOf(name);
    if (tfp) return Math.min(tfp[0], tfp[1]);
    var tt = name.match(/(\d+)\s*[- ]?tooth/i);
    if (tt) return Math.max(2, Math.round(parseInt(tt[1], 10) / 8));
    return null;
  }
  // Diameter in the name wins over bar/axle words (Bar Ring 7L Diameter).
  var dm = name.match(/(\d+(?:\.\d+)?)\s*L?\s*diameter/i) || name.match(/diameter\s*(\d+(?:\.\d+)?)/i);
  if (dm && !/wheel|tyre|tire/i.test(name)) return Math.round(parseFloat(dm[1]));
  // Wheels/tyres: name numbers are millimetres (Ø62, 30.4 x 20...).
  if (/^(wheel|tyre|tire|hub)\b/i.test(name) && !/arch|mudguard|holder|cover/i.test(name)) {
    var wm = name.match(/(\d+(?:\.\d+)?)/);
    if (wm) { var mm = parseFloat(wm[1]);
      if (mm >= 8) return Math.max(1, Math.round(mm / 8));
      var wfp = footprintOf(name); // Wheel 2 x 2 = studs
      if (wfp) return Math.min(wfp[0], wfp[1]); }
    return null;
  }
  if (/knob wheel|pulley/i.test(name)) return 2;
  // Liftarm shapes are 1-wide pieces whatever the bounding box says;
  // beam frames/H-frames and forks keep their footprint.
  if (/(beam|liftarm)/i.test(name) && !/frame|fork/i.test(name) &&
      (/liftarm/i.test(name) || /\b[LT]\b|bent|triangle|quarter ellipse|thin/i.test(name) || footprintOf(name))) {
    var bfp = footprintOf(name);
    if (!bfp || Math.min(bfp[0], bfp[1]) <= 1 || /liftarm|\b[LT]\b|bent|triangle|quarter ellipse/i.test(name)) return 1;
  }
  // Panels are walls: "Panel 3 x 11 x 1" is 3 tall, 11 long, 1 thick.
  if (/panel/i.test(name) && /x\s*1\s*$/i.test(name)) return 1;
  // Footprint wins over small-attach words (a 2x2 rotation-joint
  // brick is 2-wide, not Small); mm footprints convert at 8mm/stud.
  var fp = footprintOf(name);
  if (fp) { var w = Math.min(fp[0], fp[1]);
    if (/\d\s*x\s*[\d.]+\s*mm/i.test(name)) return Math.max(1, Math.round(w / 8));
    return w < 1 ? 1 : w; }
  // Small-attach classes: fit/attach to one stud.
  if (/^(equipment|weapon|tool,|sports|musical|food|ring|bag)\b/i.test(name) && !/wheelchair|stretcher|tent\b/i.test(name)) return 1;
  if (/^launcher (trigger|weapon)|^projectile\b/i.test(name)) return 1;
  if (/^(animal|creature)\b/i.test(name) && /small|baby|chick|duck|frog|fish|snake|spider|rat|mouse|bird|cat|dog|kitten|puppy|bunny|rabbit|turtle|snail|bee|butterfly|crab|octopus|penguin|owl|bat\b/i.test(name)) return 1;
  if (/^plant\b/i.test(name) && !footprintOf(name)) return 1;
  if (/^(flame|lightning)\b/i.test(name) && !footprintOf(name)) return 1;
  if (/^lever\b/i.test(name) && !footprintOf(name)) return 1;
  if (/^antenna\b/i.test(name) && !footprintOf(name)) return 1;
  if (/^rock\b.*(crystal|gem|jewel)/i.test(name)) return 1;
  if (/^(technic )?(ball joint|rotation joint)/i.test(name) || /universal joint|crankshaft|changeover catch|driving ring|pole reverser/i.test(name)) return 1;
  if (/^hose\b.*rigid|rigid.*hose/i.test(name)) return 1;
  if (/link tread/i.test(name)) return /wide/i.test(name) ? 2 : 1;
  if (/differential/i.test(name)) return 2;
  var dm2 = dim.match(/(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)/);
  if (dm2 && cat !== 'Wheels and Tyres' && cat !== 'Flags, Banners and Signs') {
    var w2 = Math.min(parseFloat(dm2[1]), parseFloat(dm2[2]));
    return w2 < 1 ? 1 : w2;
  }
  var dia = dim.match(/Ø\s*(\d+(?:\.\d+)?)\s*mm/i);
  if (dia) return Math.max(1, Math.round(parseFloat(dia[1]) / 8));
  if (/≈\s*1\s*stud|1 stud\b|single stud/i.test(dim)) return 1;
  if (/\baxle\b/i.test(name) && !/hose/i.test(name)) return 1;
  if (/\bbar\b[^0-9]*\d+\s*L\b/i.test(name)) return 1;
  if (/\d+\s*L\b/.test(name) && /^(technic|bar|antenna|lever|handle)/i.test(name)) return 1;
  if (ONE_WIDE_CATS[cat]) return 1;
  if (cat === 'Technic Beams' && !/frame/i.test(name)) return 1;
  if (cat === 'Technic Connectors' || cat === 'Small pieces') return 1;
  return null; // unknown: conservative, no width section
}
/* v3.91 — description-first classification (Joseph, Dec 17: "4287b
 * 61678 in small pieces. Not in sloped pieces. Use some intelligence.
 * Describe each piece and assign them to categories better.").
 * Root cause: v3.90 added Sloped only when the name ALSO said
 * brick/plate/tile, so "Slope Curved 4 x 1" and 61678 "Brick Curved
 * 4 x 1 No Studs" (a curved slope / bow brick — no slope/bow word at
 * all) never reached Sloped Bricks unless the stored cat already said
 * so. Keyword-pair matching is the wrong shape: describePart reads
 * the name as a physical description — head shape first ("Slope
 * Inverted", "Brick Curved No Studs", "Plate Special with Clip",
 * "Technic Pin Connector Hub"), then modifiers — and assigns every
 * family that description belongs to: shape family + function family
 * + umbrella, whatever the stored cat says. Exceptions are physical,
 * not lexical: minifig legs with "sloped extensions" are legs, a
 * plant leaf "with clip" is a plant, a flag's clip edge is a flag,
 * Duplo/Modulex stay on their own grid. */
var EXPLICIT_SECTIONS = {
  // Joseph's standing part calls (mirrors EXPLICIT_CAT in the import
  // transform) as guaranteed sections even when a lot is nameless or
  // its stored cat is stale.
  '61678': ['Sloped Bricks', 'Bricks Curved', 'Bricks'],
  '4287b': ['Sloped Bricks', 'Bricks'], '4287': ['Sloped Bricks', 'Bricks'],
  '4287a': ['Sloped Bricks', 'Bricks'], '4287c': ['Sloped Bricks', 'Bricks'],
  '6091': ['Sloped Bricks', 'Bricks Curved', 'Bricks'],
  '41669': ['Sloped Bricks', 'Technic Bricks', 'Technic'],
  '48169': ['Technic Bricks', 'Technic'], '48171': ['Technic Bricks', 'Technic'],
  '3648': ['Technic Bricks', 'Technic'], '14185': ['Technic Bricks', 'Technic'],
  '30385': ['Minifig / Accessories'], '64786': ['Minifig / Accessories'],
  '73587': ['Small pieces', 'Bars, Ladders and Fences']
};
function describePart(item) {
  var name = partNameOf(item);
  var fam = [], seen = {};
  function add(c) { if (c && !seen[c]) { seen[c] = 1; fam.push(c); } }
  if (!name) return { desc: '', families: fam };
  var n = name;
  var otherGrid = /^(duplo|modulex)\b/i.test(n);
  // Head shape: the first words say what the piece physically is.
  var head = n.split(/\s+\d/)[0].toLowerCase();
  var desc = head;
  if (otherGrid) { add(/^duplo/i.test(n) ? 'Duplo, Quatro and Primo' : 'Modulex'); return { desc: desc, families: fam }; }
  var minifigBody = /^(minifig|large figure|minidoll)\b/i.test(n) ||
    /^(headwear|hair|helmet|hat|cap|hood|mask|visor)\b/i.test(n) ||
    /^(legs and hips|torso)\b/i.test(n);
  // --- Slope shape: an inclined/curved-top surface, however named.
  // "Slope Curved/Inverted", "Brick Sloped", bow bricks, curved
  // no-stud bricks (61678), curved tiles, roof/ramp pieces, wedge
  // bricks. Not: minifig legs, prints (already stripped).
  var slopeShape = !minifigBody && (
    /\bslope[ds]?\b/i.test(n) || isBowBrick(n) ||
    /^brick curved\b.*\bno studs\b/i.test(n) ||
    /^(tile|plate) curved\b/i.test(n) ||
    /\broof tile\b|^ramp\b/i.test(n) ||
    /^brick wedged\b/i.test(n) || /^wedge brick\b/i.test(n) ||
    /^brick curved\b.*\bcurved top\b/i.test(n) ||  // 6091 arch/curved-top brick
    /^technic tooth\b/i.test(n));  // 41669 tooth = sloped wedge on axle hole
  if (slopeShape) add('Sloped Bricks');
  // --- Brick / plate / tile bodies and their shape families.
  if (/^brick\b/i.test(n)) add('Bricks');
  if (/^(plate|tile|baseplate)\b/i.test(n)) add('Plates');
  if (/^brick curved\b/i.test(n) || /^brick arch\b/i.test(n)) add('Bricks Curved');
  if (/^brick wedged\b|^wedge brick\b/i.test(n)) add('Bricks Wedged');
  if (/^wedge plate\b/i.test(n)) { add('Plates Wedged'); add('Plates'); }
  if (/^wedge (tile|plate)\b/i.test(n)) add('Plates Wedged');
  if (/^brick (round|arch)\b|^cone\b|^cylinder\b|^dome\b/i.test(n) && !minifigBody) add('Bricks Round and Cones');
  if (/^(plate|tile) (round|oval)\b|^dish\b/i.test(n)) add('Plates Round Curved and Dishes');
  if (/^plate special\b|^tile special\b/i.test(n)) add('Plates Special');
  if (/^brick special\b/i.test(n)) add('Bricks');
  if (/^bracket\b/i.test(n)) { add('Plates Special'); add('Plates'); }
  if (/^(support|girder|crane)\b/i.test(n)) add('Supports, Girders and Cranes');
  // --- Technic function families.
  if (/^technic\b/i.test(n)) add('Technic');
  if (/^technic panel\b/i.test(n)) { add('Technic Panels'); add('Panels'); }
  else if (/\bpanel\b/i.test(n) && !minifigBody) add('Panels');
  if (/^technic (beam|liftarm)\b|^liftarm\b/i.test(n)) add('Technic Beams');
  if (/\bconnector\b/i.test(n) && /^technic\b/i.test(n)) add('Technic Connectors');
  if (/^technic (pin|bush)\b/i.test(n) && !/connector (block|hub)/i.test(n)) add('Technic Pins / Bushes');
  if (/\baxle\s+\d/i.test(n) && !/hose|hole|connector/i.test(n) && !/^duplo/i.test(n)) add('Technic Axles');
  if (isTrueGear(n) || /sprocket|gearbox|splat gear/i.test(n) || /^technic tooth\b/i.test(n)) add('Technic Bricks');
  if (/^pneumatic\b/i.test(n)) add('Pneumatics');
  if (/^technic (steering|suspension|engine|shock|differential)/i.test(n) || /shock absorber/i.test(n)) add('Technic Steering, Suspension and Engine');
  // --- Rolling / vehicle families.
  if (/^(wheel|tyre|tire|hub)\b/i.test(n) && !/arch|mudguard|holder|cover/i.test(n)) add('Wheels and Tyres');
  if (/mudguard|wheel arch/i.test(n)) add('Transportation - Land');
  if (/^(vehicle|train|car|truck)\b/i.test(n)) add('Transportation - Land');
  if (/^(boat|hull|ship|plane|helicopter|cockpit)\b/i.test(n)) add('Transportation - Sea and Air');
  if (/^windscreen\b/i.test(n)) { add('Windscreens and Fuselage'); add('Windows and Doors'); }
  if (/^(window|door|glass)\b/i.test(n)) add('Windows and Doors');
  // --- Bars / clips / hinges: function pieces you grab or pivot on.
  // A plate/tile/brick/bar whose job is its clip or bar belongs with
  // Bars; a plant/flag/minifig part that merely has a clip does not.
  if (/^(bar|ladder|fence|gate|antenna|lever)\b/i.test(n)) add('Bars, Ladders and Fences');
  if (/^(plate|tile|brick|bar)\b.*\bwith (clip|bar handle|handle)\b/i.test(n)) add('Bars, Ladders and Fences');
  if (/\bhinge\b|turntable/i.test(n) && !minifigBody) add('Hinges, Arms and Turntables');
  if (/^arm\b/i.test(n) && !minifigBody) add('Hinges, Arms and Turntables');
  // --- Living / scene families.
  if (minifigBody || /^(equipment|weapon|tool\b|sports|musical|food|book|bag|ring|shield)\b/i.test(n)) add('Minifig / Accessories');
  if (/^(animal|creature)\b/i.test(n)) add('Animals / Creatures');
  if (/^(plant|flower|leaf|leaves|tree)\b/i.test(n)) add('Plants & Trees');
  if (/^(flag|banner|sign)\b/i.test(n)) add('Flags, Banners and Signs');
  if (/^rock\b/i.test(n)) add('Rock');
  if (/^(flame|lightning|energy|wave|smoke|cloud|ghost)\b/i.test(n)) add('Energy Effects');
  if (/^(projectile|launcher|cannon)\b/i.test(n)) add('Projectiles / Launchers');
  if (/^(hose|tube)\b|pneumatic tube/i.test(n)) add('Tubes and Hoses');
  if (/^(string|chain)\b|rubber band/i.test(n)) add('String, Bands and Reels');
  if (/^sticker\b/i.test(n)) add('Stickers');
  if (/^magnet\b/i.test(n)) add('Magnets and Holders');
  if (/^(electric|motor|battery|receiver|control unit)\b/i.test(n)) add('Electronics');
  if (/^(container|box|crate|bucket|barrel|chest)\b/i.test(n)) add('Miscellaneous');
  // Compound heads: a hinge brick is a brick, a glass pane is a
  // window, a steering wheel is a wheel, a ladder plate is a ladder.
  if (/^hinge brick\b/i.test(n)) add('Bricks');
  if (/^hinge (plate|tile)\b/i.test(n)) add('Plates');
  if (/^glass\b/i.test(n)) add('Windows and Doors');
  if (/^steering wheel\b/i.test(n)) { add('Wheels and Tyres'); add('Transportation - Land'); }
  if (/\bwith ladder\b/i.test(n)) add('Bars, Ladders and Fences');
  if (/^bar holder\b/i.test(n)) add('Bars, Ladders and Fences');
  if (/^brick round corner\b/i.test(n)) add('Bricks Curved');
  if (/^(wave|flame)\b/i.test(n)) add('Energy Effects');
  return { desc: desc, families: fam };
}
function sectionsOf(item) {
  var out = [], seen = {};
  function add(c) { if (c && !seen[c]) { seen[c] = 1; out.push(c); } }
  var base = displayCat(item);
  add(base);
  if (/^Plates/.test(base)) add('Plates');
  if (/Bricks/.test(base)) add('Bricks');
  if (/^Technic/.test(base)) add('Technic');
  if (/^Minifig/.test(base)) add('Minifig / Accessories');
  if (/^Technic Panels/.test(base)) add('Panels');
  // Description families (v3.91): shape + function + umbrella from
  // what the piece physically is, whatever the stored cat says.
  describePart(item).families.forEach(add);
  (EXPLICIT_SECTIONS[partNumOf(item)] || []).forEach(add);
  if (SLOPE_PARTS[partNumOf(item)]) add('Sloped Bricks');
  var w = studWidth(item);
  if (w === 1) add('Small pieces');
  if (w === 2) add('2 studs wide');
  return out;
}

/* Piece number = the LEGO design ID (middle segment of the lot id,
 * e.g. 6590). Shown on every card so a mis-sorted piece can be reported
 * by number and re-binned. */
function partNumOf(item) {
  var raw = String((item && (item.id || item.part)) || '');
  var parts = raw.split('-');
  if (parts.length > 2) return parts[1];           // element-part-colour
  if (parts.length === 2) return parts[0];          // part-colour
  return raw;                                        // bare part number
}

/* ---------- Local storage ----------
 * bf:sets            — set metas known on this device
 * bf:counts:<setNum> — remaining map { partKey: remaining } for a set
 * bf:kinda:<setNum>  — placeholder map { partKey: kindaQty } (v3.65)
 * bf:kindaOn         — placeholder UI toggle on this device (v3.65)
 * bf:cloudIds        — { setNum: user_sets.id } for cloud sets
 * bf:outbox          — pending sync ops (retried until they land)
 * bf:activeSet       — last opened set
 * bf:selectedSets    — set keys shown together in the combined view
 * bf:view            — { date, status, type, colour } for the filter + set
 *                      view (same-day restore; a new day resets to defaults)
 * bf:guestDismissed  — auth card dismissed for this session's guest
 * bf:bulkLists       — scanned bulk lists (local only): [{ id, name,
 *                      created, parts: [{ part, name, colour, qty, img }] }] */
var LS = {
  get: function (k, fallback) {
    try {
      var v = localStorage.getItem(k);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set: function (k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {
      // v165: quota full silently ate kinda/find-later saves. Purge
      // cached inventories (they reload from Supabase) and retry once;
      // if still failing, say so visibly instead of pretending.
      try {
        // Expendable caches only — never counts/kinda/bottom/outbox.
        ['bf:prices', 'bf:suggest', 'bf:nophoto', 'bf:3dready'].forEach(function (key) {
          localStorage.removeItem(key);
        });
        Object.keys(localStorage).forEach(function (key) {
          if (key.indexOf('bf:inv:') === 0) localStorage.removeItem(key);
        });
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e2) {
        var el2 = document.getElementById('syncStatus');
        if (el2) { el2.hidden = false; el2.textContent = '⚠️ Phone storage full — changes may not save'; }
      }
    }
  },
  remove: function (k) {
    try { localStorage.removeItem(k); } catch (e) { /* already gone */ }
  }
};

/* ---------- Sounds ---------- */
// Stud tick when a piece is found (the counter's minus button); the
// minikit jingle when a tap finishes a lot (1 left -> 0). The toggle
// lives in the header; the choice is remembered on this device.
var soundOn = LS.get('bf:soundOn', true);
// The clip as base64 (the 24 KB mp3 is ~32 KB of text). The push tool
// only handles UTF-8 files, so the sound rides inside app.js instead of
// as a separate binary. Regenerate with: base64 -w0 sounds/stud-pickup.mp3
var STUD_SOUND_B64 = 'SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYyLjEyLjEwMgAAAAAAAAAAAAAA//uQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAA4AABdDgAIDQ0RERYWGh8fIyMoKCwsMTU1Ojo+PkNHR0xMUFBVVVleXmJiZ2dra3B0dHl5fX2ChoaLi4+PlJSYnZ2hoaamqqqvs7O4uLy8wcXFysrOztPT19zc4ODl5enp7vLy9/f7+/8AAAAATGF2ZgAAAAAAAAAAAAAAAAAAAAAAJAXAAAAAAAAAXQ6vUUOTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//uQZAAP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEFz/56WGxZScvKv/nLjWSENspH/ikvNBrE1eS/95odPc4bMhwI//XWtd0BIDzAcGjBkg///gRdjMUczK0ZTRNSzO8aDW5Av//8OAdwJAuFlR1e1pm6VpmOOpstAR3Fsn///4YAAkADA3nZPDB2Ijx/dChiKd5iOEhn6LZgSNP////3qKSOJAkrvmWYzmW5KGsSKAARzG8iTH0YTDcAf/////4foJZUg1p634dV2Yqg2YEhOYmhSaLEkVQBMSBGOh2BNU5jO0V////////5W0RNRCQVAFAwRgINy9jeJ8S8z1hE7BlE1ZIM32hQ5Mjo4oVY4/O8yTR811N80+HYwwMT/////////+MZVZfP4fz////zRYljBIMhoWAgFzIMSSYG4mpNnFWwolLWkmyQkAYtVIVkKmAcTGQDxsysBkg34sPQmDNBwwgKcRuxcQGi5l5CIhpVQFBP89KjcPorCo4okDADPzOtkSGNwU8x2VvNIGYv2juplFvu0Huo7a7//uSZL6AAAwAgAU8AAgAAA0goAABJKWQ/hnOgAAAADSDAAAA4f7YicXgPGxUlbO2buGsypn/I+yCGpqUXX8ss8Rob53cFkCgJzACAgHDsVlNFSLkfVQRxH0opfG37g6pZjTuWL1fuNWO0/cMrsjvRqPJoIOKaIKLD4t1WNOwC7qEyAaPDH8rmmXwG4ac6fcsgpXJihtChDQKbmWfP0zNf0v5ZWheqQ6876PxXtSGAnMf+bnoYgilj05PEFmdSA8muhETAYgAABmCD5t8KvpPeBV/pJLhjy2FzP9FMU0ktV1269+dtUjcJHhmlRYSmRiJRavV7gTwY6FsGtQ0PU7hbOMtRWfEVuSsJNjEKSWrBDf7Y93uxyuEtq9uVqhQtR497WlP/EF7IzLKjvqikJwgFOzPU+qG1iiwN0gTQC7DBYbv2rz0tVC40c4ejlNnT51KC7j3FkaD1qkt5p3Zz9bPHUxYw1/yiGLMr/+7+I87zfblJjBSROnyVaREZkIAAAADEPFtYNYelQVlsggqRO87+3xdqjhh4o5IK+c1G5FjZ/MxNf/7kmTqAPeNW1NvbyAGAAANIOAAARbxY1nNvxPIAAA0gAAABE8JPwVKnVcikOCPqqIyxbZvuucL9sbP8dcz16FBT1P+9is9Kvnyfz8qdRt1mVdHX7Y1lE31jNoTm+jsjmDfcJKqdZgWmbEmSwn6XaNqSAGEOp2mISlsqRx7D2VatudiN6xvKYfezhlzkcsSPX/dxwpMOclExDz4Vdfncyz38slMvs38cMMsdd+iwUh2p0YSAACKREn8YjSeSEmebr6AwaQpG89i4szMzZ3e0jw5498Y8FmUMax2DpivXsDdJ/ZnV9tw1NqWsJ99nqzAjr905mi9IMFtpcrXrNzJTinO/jF1tcIrrM36dnPFB8fIiaOAZnKVQMUAVibhqydq+VGqVdlvhplR5w3tR+QYuf/ZrVbU4RKvK4rPNXMll5WOCveV1t+KA9qpBxyJSGdREAAAADwDmJ6XdXDOjmmikOU5uKZ0feqotZYrP6vCxzn9ta1nG20luaXbg/RY2fNfLrX1SDqPI8IMhannenJbwbazbwZIkVla39FySUcZcJcQ4zr/+5Jk1AL1pF3Xcw/E8gAADSAAAAETjVljx7H5AAAANIAAAARi35nsB+1qGEhjwkIgIx2K87bK+8CC6PVwgtw+kJSSwiFrSnTAhVilUwtAFDZ0IArGWc/0xH4YbC02iZ9U5qvY/sdub6/tHfk9HDzSoLmJazdr0PT8ayj/WHsnyAF99EB5ODBAciaeVpD4uhVl0ZjlqEv1EcZ2Goy/0nnERqqq7AHWpaCfs2r+FBlfiBsNLsO/PSCXUs1DdA0hdICKcmKIRSCcaCJnMNZ4udm7JVzNHdRl6xW5M7c5vF5M/bRxl2oIhbCqrUGROHHGhSjXY1S0F+U0EdiDQmnR1tWSr0cZ2YGh+JVYai7uRh+38aUtKVqOCHhGFkQsJ5oPLhDxmbtOxQ5DTgAB+nWdOtON0aiziVzt+ItPbDAlmkpYccNe7TGDQ9IpU7U9LZyatMDt1aWaNJ406sqwOnNog1QgAAEDViU5W0NC7aoYZbC+jZYKiraurNR2y/N25I5dhWy01VTKQw/Hocr01nLO5VkgqBk/8/Ll3eeUfbHMpHmOpjxN//uSZOqD9aJU13HvxPAAAA0gAAABGzFXVQxrGggAADSAAAAExLNuvU7Uvb/6vNa5L7H5Xa9wVDDcVjG2vXGA1QX7p/aLH3lfkPx4s2j5Utd3+stzFGzvvgzhRKmj1ljN45ITnGmai3ITJOwp9QKJw1flD4wWsPX9mucvLWWmfOzmszzsSW8AC45l5FsAOAr3KDFb3gb1Q+LuxLXCdGBbMvijxu7Zsy+vUl8sTfLLvyh6AhGdtbmM4leqUqjAOL7cjlj+RmiwmqkZQGv+0Qzr2QOXTDjJWlFpGoVpBKcrVqD4DcOItZxrRtpbltySePE15uXLqWiqRa9udmYoyaRWoLjcw7SKSQDEXgtPxSRunn7mu8h+E5djBCA5KKfMOWowSWx9GRRSil16m5Nv+8bbjwbDA1u0lzfFpnHrUD+3c8SwI7IhDrcdvP9vFrxPu2fFdw+fDFVWuCWGMggAAADJCvmsng/QNFUjTOaKfyVRDpMvW5SLhuHyeSmP5agVSlmAEQbyNONEJ9XazZTBQjktvePq+7FueoWaOLDlNSaqP/IdZ//7kmTigvVgVtbzT2egAAANIAAAARllXU6N4fzAAAA0gAAABJb+srlxsrsayuH00pzFxF2LxnPmg6xqNXcGtKqVUzq5Dh3DobkfCcZ4ERhpqCpoKHE2A3BzKhvjTCLlhj6pdSODdJCR8bUeBHm3h7GtGnd6/1KnY/itcNVVzfHziU3YiOBU6N5dTSQEAAAB0ZW3jIQqLVQWysVlt5+b0oaZDbcHQdyVPVcv1KaNRm26ViSQ+jskC73YrG6v34ISNjc9ZrbwuaqXWU34HOJKfypS9jwcDkfeZ3IV48SCyoT7H4dDS1q8uLeX8dPjwp3TiyWkmrVcIQrT/LeMIQFrCbKWzFHUpKitZ6fTYkzARTYT4HMHOQwB0E8C6T63THclSqnGY+2OPNalzmIhmiaEuOeHlwBYnH8fWR25v/XHTtq11CRJVncQAAAALgzJ1eJK4ktVaZsnSWlzTyFMSjVxup0rDzgvo8GIPmjEdauBuQHyHs601NUMT0kADojcakteLsW5tN06ctzJVHoGlKXrdnfrzEcj+GqTDcPVLsBQO+T9qif/+5Jk5YD1fldW+fp+ggAADSAAAAEXRXFXzT18yAAANIAAAATlsD7yPkBuvFX2jM5dpq+G4Cp46024rDdfVNJO1HNyIYdx04czrxigg93ZXJILfXJXJaYwogSBJBRpmDiTMN5y+LyiCYEo8s8t9LBolyEm5KlyJRAdB4BLQRV+Xn//jK22E5N1S3X+CAthtFyVBfzhOEto+CCJRzVpyGMpGw/Zd0AvFxmixcm8/lMqOA0xS2gEgjBcnKCpT/YwEcxIUbs9G+YYK5Q44UKL/dmq92dgeSUmdrf4XrtF+qksuSJrNPHZVDr+sF+5P8ywlE7P435i/da5AUPW5qfYSBQjVom3R1IOh6fx7Db9w4rY/MfpS/L5u8zxHBrrTndgKLUUKnbMIyz+mS36jiuoL0Ki5gZEYbJpDJdGja8P7zzuo2omUWeqADqxV2HSfmVMvqwM9jq43LMZxuRFaL7KWtNfyWZ1MG4xaP0stjE/JBUoHL4Yd9UghKgYsmIvhbsprP7DmVamSelaqR30o0Ul1aftSlYaLwyviIO5djU5LZdB+VyV//uSZO+D9ilb1XH6TsIAAA0gAAABFz1pVIfpOwgAADSAAAAESd/WvSypnSxmGXZeFdrGspyzqamIYawyOSsovWO5TD1kqk1WUtTtyWR2rNPONjfF5lCVdJjAWAJe1yGDDBBCNHgepeicUl1atE628v+8yK2v5poRNezYGukHNjHpTz7ruJbH18am1TOXLQKnKIxgAEFmN8hascE8q6nWJKGYHjq5gbUXuCijSCqH60t9x8dtZaFq1SkS2RSu4Q+Z8GyOBFZCAK5M9D7/35iyo7HnPOhVRHnYvS09aGZqflD7K7kEtoreMM7x/94yqcpKSX41o1uVbsRmVQxbcWnpIzMT3MbGdimgGXQSWAcZhuWv84LVnyl0ufamhLuRVdz/vopszp/m3j7DSgdOXM5R+r/Pren1b4FwUsF43HUzd7WN6/6teH8bxJX6x9W/fywAMcfpV8Zc+9Al5/WuT7DX5hmHYzLX2ufxo6xnGntZP/LLFDfw3yJxvVaC01Ls8pgFBL9KRlvLl+URCHmFAW4ySZtYVK0Yt9mZEbtmNrBZecKa3P/7kmTvA/ZTWtQjWH8wAAANIAAAAReZY1HH6fXIAAA0gAAABC9p6+LC5ozG41JCzaN4EfT6Q6i9jrfMyGv2e1GNTR73Xb5rdNbljOE4EPYFEnk640zLT6/+bwcZzGxCYk6j9/4rqCuhyiNCTNeV5UAAOBpISWMbK4ATAkSiMc4zsL+USaY3jFCV0KcnR/qNVyh92gM15tVI2U1PafRVjJpt4BQSAqZEESrLTpFqMsoWxBqJptbokphqikdXcqlUclsNHAqHBqWyfi3p1xVGVRvN4MykjOMRsPJD4+PjcFqTmy/qqmbWyX1XLVGIqScc8hdQxzrU2kcdxLh0o9rowMAS4Fs2xauzCQOmpprfW/mZy2i26lftTHF9/7T9I2L48ODsJfCVAXMzADoRSPyyA3/bk+8xxskrlcgwmJC88blcRltRsCIj9WRAI0nla9jUoV8w5ljKg46Jxm4squXhMDYQpKjL+rtUXgQGlmzU5pIqzRnVS3LJnGHJI+awhIDLCw3VbjDED34XGGc0mVNZltirzltiLiLydufr2421h24eaC//+5Jk6gP06lLVo0l/EAAADSAAAAEXIVlRx+n2iAAANIAAAAQtjGX5x5rE8ySab7JTBAQxErDQENPNV1njBhe5BaLyjKIwK90EPpKS7ifCv4Q4UVt2K2WodlQzAyCZHcX2YTmLMONLvyfrYhEw/fD7DV82hJzNUAF1bVFMaTIllKXQ8E+kHB5AYHZ+1ewGeRTjViThzIHcd+xqdSos6DIbVGnmt22HoqCiEZQEIUpa44pfdC5C8wyeMVCkkXnsTL/x6erU82OxkbpH0cWYTBDWJDJ3z2JK/pAnPwnDBMp3NgjNsuMruPdU7RppQfaNI1kqPIuxzjwJuhCfW8PVHBkNxRu1xBjabj3EzbH6jU+NZ/+ob15eUvKpg6xffljY9N/DxWPI1QVY3QoTSTVFIAAAAiCxCcE4HIJkFcHU1C3oUQsuTRAMFQKGRWYhxWFDYQ1QScH7uwqN6A8sS8oxXAHkfyEu12og5QXKF8bUsUyYEAIJrCwS6KMrfKkQcVwj2qddDsPxYhMw3Wfu3qZbL1Yv4/zlTnOYVbFWkVvGgN+Zll2j//uSZP2D9mRXUiM7ZsAAAA0gAAABFp1bTIft+EAAADSAAAAEzvwLNLDrANBb9rMZgpvZfDCtkfgqUQdUuXWCoJQc4Zvu3E3bgejtPU9cD2ZuRPjar/hHGqOLPbaYAXHcOonLoD0Wqb8xNl2xx7RrGg6tvN7Sld/cX09Bhw+MiugAAAzEsP4IMAURBymWXNCDIKQk6zZXscH3fM1tseJ4jSr4F4GPqtnrYPLTMnS7FAtvFlPpGpI3KiWYMAyCq/rdpEocNMBopGpbLYzuU8Z+/O9OHDvbNaQ42v+m5Ut6mZyrHKa1PbjkzZcF0c87FPRyrlVjz2pGJcNDlW2frZZGYIJpmkkmlYUFbkEAUQYBpdKv+5FADTSfa/pL/ed+znuerfhOkXUmhUNWMwAAAWWbXdHnbL+w8i+yCA3bhcDO5LXjnqDesrHK0s7SO3QW6v2LeGHa1TDHOnmFVG6K4LcCyDgprqdxkkIZqZDoK/mbiiguMmCqRdbhJiQiO7QxMp+J2yK3wjcIi+tZcmRkiMdz/V8mlJBeub1+exuD8LmgUORyQP/7kmT7gvaDXtLx+l5QAAANIAAAARUhYVPH6NkIAAA0gAAABKoTY6xDDGIwLgEcLiN4R4ByHKXgfQCIy4OcW9WWfTzemVc+Zr1tbK7MjPD9dRZQ6MaH6HGgIA4MJuRgrJrBfrD9r9LWQLEV41CHKVozJmfsRi7+vkz5pyakdfPLC3lKJRi5dBalbi2ZD97Ol/n4XLXd3HSWrEgrJ6Im/0FvGsMnmYiADg0A8bCVAin4YKqVfBWGjFukdyA4Wpm1ykn5Q6luxQSuXVo7LbNNYv1JBS27FJUpcq7YHml0/rV5wpRYuxqKw7FVSJyJxAAypEaCOmyqC4hDkHS7HtA7FLK4blGNPQTeGWFdV+SZWcRm3IHb/ix+cxSSKhtIFUE4oWSTlLmFTEFNRTMuMTAwVVVVVVU1aGZEMAAAAB6Vgt6OG4c6JOgn5kIItli6nhDZzoRSEnEptzvqruhoKB4wK2PJXN5NSwM7aoz0dw6SQsqMTwGYAVGP4LIwXE0q1F1TMEHaSA1Xr4zcWfdkIWcEilC2U4Q0/7quPRqlWH5FiQHzC13/+5Jk/YP17FnUcy9HMgAADSAAAAEYAV9QjGk7AAAANIAAAARivIkBsmhy3XijzSNhkMtLw1K2vFY4KBsOI4hxA2kScqsEzJWgDyOVdTym+B8Od40x2N/Au8thzmhR6MGn9UKQMGJJeJDdTRst82HKE9OjbSd6ND0zkYAGjGObZuKJaJ0wE3QpRIecCmljtiao1vd5m65gOmZhrWsKsTWMf23bsCTQDkwthoCdoWITkYXRayhiAWI1SoUShjJu08kmpYYSgGkqdnGMSF91A0x0ad5b4ioYWOrhLAxa0BobVKu1p9BTCfVyu3al35tuk6P5cocZUr9PM0JtOkxXNoT7Lt6TWSFOoGV9PWJb7rpijyRNbX3Hd5o9GOTD44GQTEnWNXhjIiIAAAARg8iWuBuKwvhkl+NWKb5pnW0oGG8P2CW9XXhOF6pmbSJvvWWBZjXw9xn2bC4HueDesLQK0OGGKRWC3VNmQg6KsKqsPDzUGBCFSMlbBmtt8SxVrkwCSvLNKAP+kSCpJjBiRUvf2NWXuf2RPm/MPYS+koMWJTKVgPUM//uSZPaD9gVWVHH5fpAAAA0gAAABFWlJU8fh+kAAADSAAAAE5aip1eORFsRyBECZF+Y3jGr2BVqB22bCWqJpYEPOxBQJKKxDB+2pTdcZzq+8Hq933tYjNqNSVlr621b/f+I+6Un8ZbrGRhQANBgPOY4BuH3GN0VBpgCEyoidXaPYIbxPx/7w2yWJSW24sNqjVtVzpjEOiuZlOuIMdGHvUYIrPlMCYqughrZKTDGD0sXQCBcKOgAwiaeGGrTIjxAKLuiwNTBeawBiRCCZw4Yf1/muquXouRAQmmrYw+MWXHa41uIyKBH/gSMwp1EJ85DToo5PBBtPAlG/sDHp+YQlQ5fM2CSPREO0JaO4H4IYzA7XRfN2GUaxPRALDdqr4Ic6l8n6Xm8/Tdo+sN0fGXWJdEJCAAAADJPFcPUpFMA2TLVDaTs+DtLs5QvlXPI2ob+PZtd3tua0fCzAq/boucUclMosUVj2q9OVAZWHmZZPNcoKFDqLBYapIAcuUtyBywBRGpLAq1s+LiNZMOjNPDBWAVDgYWz5IiDnbft0jBBy/NS3Xv/7kmT/g/YYWNNx+n6iAAANIAAAARjdZVPH6ZrAAAA0gAAABJ5u5J33d+mnJl+60QXQ/EQYkmuuyKwHm/j9O0IGUbZJMjQo0ZEKNgUJeJGjrSTM9rJtQjr1pyh5sQzYX897Vbn8GJT7+4n8ff6XsEAjK5H67RHmFnVZbixQ1ja09T7J/JHfs9Jmvc6dmo/j3Vaibo10AsZzCWmHSutJuaUkQoEkQe+0th2W02lH0zbdPA0jgNpAFUkAKg0PNhZy1pOpeZxwQYEDAoKZahSp5bSu4GGQcGEClAkBgoDBIGtQiAwqArCt2fGQO8577wTaRWWIsaGXBQAp4PdKZuWQ4JCygspBtKDIlCAjMCRbFkkTCB8oNvXRtyfdwZzF1dnNSmM/v7kK1yDPv/9VXr3PfUFGJEi4ZUVSAAAAMV8JY5y4OR8HScsdlLGh6LadJBxSiriz1lcYGZI7VFxFgz5gbiLhXqVlu2KzN8azmbbodBrOu4U1rvxF7atLe+VWAqAYtQymU0uFOo8ceBD8+7r+rtTlL+lpQsVEWkADQgCumGBGWL//+5Jk+YP15VtU8fpOsAAADSAAAAEYzY1Oh+06yAAANIAAAATCwpyoi+r6t68kUorsXygeAREFaLJqsMxmVZa4lAVUISjh5xwyQ5FWZjihYPIZVnvvhRU1K596mvVf/yZ6/7//tuPEtNUTC0zEAsFRCCiO4lBOGGKmCVhYDUNkTllWV0xWista33p88fxJIFoa5dfTOzYhv4UPeoksksHNx8lrNePveKzX+H29kIFOqQY5zEp7AZjE6VUHU9+IR1y6YWCGrxL6WWmuFhhmmhpgBgQJftI9WNaDTHnlkHMpEQBQdxHKdlJJyH5cO1G58FAmFxCBwaFw7OCQcIZ4oKjRp5BjuH+9OlSfFPT6K7QtcJ3CaVoQPiEGT63CaSLvFeJFa6zXZ1AEAABYkQLgrvd4hMRbbqtldj0rAy2Kt4/UCS7OzdjP1aXnKl77uNF3cAwLnudczeW4BtXd2ce577SM8Vqeyr/fpd772vUx2jrQ2c8OZbuEjmy3O46jU3DqKxuqJaltmErEMjmN8ACBTIYUyGBMIXDkTh4dGsFU1diIvSX9//uSZPcD9Z9j1PH6RrAAAA0gAAABFxWNU8fpHIAAADSAAAAEQGNiSZeJpIEgIhqUkGCemVLHEjyLLevnHOKTBTZYuWvb3ETEP90ILHGU+XS8uNaiYWLZ/6j3GJCfyVtLvSOrCAADQYFU2iMPL2QaUAB2FApieIo7B0oOyawTVa/rurTJmK6O1q+QLKoToG7j2ieQ00KkhF8wLaEVhwQtaAovG523Xr7tTPaW1hL16u/cjdu5XYAg+2CEUlJEYxLmihYCbuMYEU/8qqmbfgfwPE1NUvXIUuQxScDgYGKmHTGMpnObiMoXDFiJZoQAUjAUWTtYm6SygCfWgsKw2EPs90tpaaG4Q7zgxK5DUTjEWhmQ24zM2aOHcJ6W5ZSqhqW7FDaq2KlNnE4acXDdWGaK1Kak/LY9BqX8PZ3sv53f723vP/tzinqlupZiBAAAQNgFisYnEzHOQEnmEDv1KHtHQRCkZQaeIFIcPWmsZ6aWU9ULFua2gv5pVHiJy9adRhezJruEcykEs7Y5vP9yuj33OxhnTPFGlF2vR+V5vzQuXL0GAf/7kmT/gfXdY1RzGl+QAAANIAAAARy5j0vMM0vAAAA0gAAABAIoB5E+jCREnjRSiVfsRSphDjsSBWYE0QJC0i67ru+1uUvm2Mu00ERgIFFwwrSClEMQhx3bZ3D03G8/3YpOc1hrWv1VwqWMP5+sKliCpRDkojcrf+JwuHn4sQxN37+f/zVRc2f///3//U60mRM9MIAAHg0ksa8c9ksbpcZ0JRKtQ0NEL0NEnohYTposOIca8tt3eUxazFEi1SJ0wYsRjKVhkLfRghZRJxGkJItKJS2etzf2h1BuoC9PoDhq0NlUro4IrLZTZ7KpxXMmMCAlbUyYyrYYcktHJgqzPOc71TKvLkZTWbkVBA4rcJylNlTI9InGDgxgQKYYJmMIn6xHjFGfKGJBFki2yYpUKiQQAg2gw7LbtJNwzDr+w7VmbGXORHHGZlMRlt/utUzLVpLg/Va+3Jr4lLrxWlbpLqa1ardoIUXpw/nMOf3l25nl/1skVYxXm3pRAAAAEo5iLG5BLkX081t+rki3SDOaTcHiKeqa1vn4i/4r59drc7Xy88D/+5Jk7YH2OWDT8yza8AAADSAAAAEcoY1Jx+9eQAAANIAAAASMvq9XvGael+e6oX0gwZqiVXO1vHd4uSBPoFt4dKw6IF7VKWhzwyjUA7Ze+sZbAkMFwVQQMEn/b5r0TeVyI+9UJDKwOKQgieyKXI3RuwrBGnlCgIY7RDQKNCbMC7CAQqgRjgQZcLGJACGi20H1/vAu9p80/Ehzl7/y+ROUZ1HdgQxkUhbFYkyDmsOwZisONuZCQCminP6UaYs+d7zIryKxn3zrGPiFrmWerqDQ5ATMZ+pusBFH3jqxFg0cCqVEtBInSom7TBG7ilG0gVFbIOEeI0ilzKRm5esc0kqjP2sh3IPEOKsoZIiepka5iU8ImWTsKVGmGWn93h3O9lT4Tsx2lyUdvYRKVTMO3Iu4rhWiFJMQeKcV2nalMSo6KUzkOmq2VsEwERhhpUgQzCdZ5r0uzkri9pZ3O5Lt2WQNOuZ1uzudamq0kutUstUbIiaX+WaOyize3hQ45fzW5imzJM3J6ql1SIAAAAkBciUjpOo6zROBEF7OI5cno/ZYCqjs//uSZNYB9qZgU3H7f6AAAA0gAAABFuVrVcwnL8gAADSAAAAEyp2xNFD7aToPibNniZS0OWTIniByvTmFXRNVdPRm8U3aOkK1OjstdPhKLG67hXw3rHBr09alkvppbTTkDv+2BbIMSgMVK30YicbZSJNgzG1Ztyykt1K9JTyh459hjqy6zax7jfv4Z4Z2oBb3mOWEfoJyqwy6pEZWT19CmgAs8rCEqB0CiGG4/CQV2CyER4epBSpYX/CxaOd1/JmW+ruUrktD7VO7P3xCmeozxJRT4YN7+QUjKXZZq9ICFR4cy3/cfr51I1rGHo3b5rv/jlmKBeNs1Bapf5TUMTxtCmVeJzP/nUaWwMo680N0dBOVKlS5nvf0JgWEKaJMrTWdXWgQQfYoqCcycwIi7KU/zjHfyNVJmVN5UwAAACxKUfA8AQAodiRWulJGs8hlk5dK7FvdemvS847S7la/QmnD/cfu2dgjrTI5jkQCyey/KciiUjGZwHFlkYWZGFzLQK4yHNCV9FMcYKGpX8ZwTrdZXMBmXSRoxCRD1BXQNLohA9SI9v/7kmTPAfSxVNb56MRwAAANIAAAARMhaU/GYh6AAAA0gAAABHGnAx0Cg8jxxp1YfdiVt0g6AF1GQ4k4EDiLpOMwELABDzUd3FNqkXjDDmw4RWRxSFrwCvjGpzpDB8Yp7zswVborskcp9y8sul2Ea62WCmh4ZdrfrDPmPeS79biZomXZBBFxzQZpLJyQLRTZcqKfHJ7U2Ufl7+xPWvAcNNxGF/WbHrOdLNK3T7YoVFpZTy5RdFKBI/hTu8oS93xoWlvQVArxR1/xRdD12604+7lvovgwCIo4kzD8gp5Y8cQYnXeR+6CX14vFNy69N1qGXRsHBp9Ao2JQ3DkXfJ5nydV+o6FuEHzjaIiUkmWuSI2is1W9vnffxyWVPs/7gMzYYyNQ5StC1CSHIqZOS15rsWsyqVUNqcjVt6WhTNexG0jKFdVXCufBbX9EoDTv5VU1iZiIRQAAACLtrja5sI4UIbhusGZePjJlNjp3CJpaf/tbMnjF+RqX1wujgsWGA0LskEB0E/VlnspSFlsZf+dbOkE9sNrBEVlJJX3p4EcMALkwDQr/+5Jk9gP2RlrQ8Y/GMAAADSAAAAEZ0Ws9xmTXwAAANIAAAATlqNQ7GG/HyobZw9XwDH86fFARCJ+LNffWbdeNxGQXas5LOU8ogHTtSqRuvLo5LI4/EGizYMHOQ9UEQquwVBho5Qxl0ZgOV1439SvK5+ksjhpbWTYVvvb7bsbq15ex6NtT7X7ej7utB53hENpxQ76rEV4mZtUAAShNKPStaGRpY4QxmbFsliHOvK7QmmTemrea/X3OzRJmZeWrFaZm05jVz090voftuyrBDVt0Cgj6SCITlKregGBjmyNAiD6S6JstMgUvKCB52UzkOVnxESWeva/tK8URjuUNi3jTqWq6U2nLCdVMJ82sPdMYmKXnOXCeZRPhagbR9x1M3RVU5SsMBiiOBCCKV71qYvFpCrZ9t63WZq29YtHa1nTzRF+lK0eJmXlSAAABAjwKEKEKhsGydkgFINicsFUM0yhFSaOvs+SFnpRsXp1E6uuA94Yyzhe/aS9NyyKyy7lGG6pntcfcqQGguI/LE3eghIsk8IYs7qvfFpJBSPBaZYOOq2ME//uSZOkC9iJazvGZFmAAAA0gAAABFdlRP8Zh+MAAADSAAAAEbm2Jgj7qzgEjRmsvA4FI6NCTm2klEt0iwcxJLcZ6neOHTOEANIXj4rt6ovhaUHbxMQ1YlpjQrwGp+Vh/A7BEnYdP4HFC0Mnl8zJpH3Bzi7//7R+OkKn++ZCBOVs2OwRiKsfcHkfhLfPjNuS5jCddj9nz88HqA7P1hej12YUjZmYjBKsj7EAQSFRmVzUBko5EfLKzF3nIiEHN+MohqSRAViLxWq094DA0lXLHSGLxIjIJIdDD5rd5lDS0F5sHa+rYuFVeGwIDVjaOtluhI+bqxR3YYnLFNXfXHIVBMWhp4YLisms0UbsUhfJ5DeJ6UCq42T2jcKQ/g1MzwyXVVnsmK5p/uXQ4m6leyaZ7PY1jlF30ncyev8FJmZmZnITnIzR5iIliAAACCP3Uzo2AaQFnWQdmImRKWTRoie7JJ38cr+v1k6icEON86ySidqB6O3XqvvUln6l7RFltIgND4ezBL9uPKYIkbDhZTLnhlrKmUO4yEwaSKdxzIclDAGKL1f/7kmTugvWeTc9xOGYyAAANIAAAARkpgTKGaZdIAAA0gAAABCmMpFZUxFhE6AqRSL21Y3BcbprdmgexeisSl7puPAde1M3ZbOPuqnC+V3LceYhx3JRSTs3XsclDsO5OYVH8hwBk00yZMmTJkCCGRDP+2aUghGVnu26jpf3/3/5at+uY9CM7RNSyEAAtrW2l9V7SE4BoxEQRoj9fh8PTv61LNN+8FmrWenoCNXJFdzQ0JS1a7QNSbOzUq1VRShl1xQAmIdWUxWhhpqiI40lPV4DjMQadZC1N2AJtwYzOumsVc5NyXGdiFtAICVYHFmWyVo9TPtFos5Re9mkO3oMcJ/r9LBDsrCqlZDB8qkris6rTL6urFYzO2XBcp+pFV5TQ9T8QilirCpLiJD9VimZZws++0145u/dlLdV+COfVCebtEBQzstQXn1s09K4tP7vp8jgdsywoYlhxcNChw7Do7HHRrNSJCtASNA3gEYRqdWPzEGjgVXFp1ZW9zIwUVe9H8RyBYIXkbErhiqHQt4ZauZkiWjEYWH3OZGXVXkbdYFTSNAb/+5Jk7wL2AWNO8Tg2UAAADSAAAAEXBWs7xmU7AAAANIAAAAQFd5UzWGWovko074cdRvoXkEQkzdcxQ0OCoDQgE/zWqNf79wzAxjpjwJgMvnoah6GtQptZYkaYxADhTNoCfa9F1FWgxCWPo6kQxicbh+H92oRGKSfqU9JWjEouVcbtftWc7IcOWu/G1aruHrcVM9mABkj+KrWB03A01UlV3WaRTLOvk6eZxZSHB9BLNStJxKNF00mJPbJyJejGmpRjqvUZiJmr3pB8A7WpqkcmVvv9CllRmm+5qrTisqtygztPtLq1NEUAKFLqv/K8XYoYQ6aDjjQLDUREBpM04MdqvDZp6OYlsBl42/cyw/cqllLUuWKGkL7SyB5RTyuURSHJuv8xOV8OXa+qn41B40a6XdxofsxQ+B3VXINI7Ur9gRv9YvpVE0ZmZ4IAAABNV99Is8XGAyvXT6aTTCypKGUKN3LSmbWne/7vOt6ZrPHcfvEqxhtGmpJ8TlUe1NfkMSYWBgD3U5CCXBFJyYlUuYWY4KJEWDqYs55DTTm7GKMp4pGl//uQZPGD9vpjSyGaRmIAAA0gAAABFMGFO8XkuwAAADSAAAAE4XFjLxPszNgZMrLqtFfldgMmG1AMQcZwLDjt3hiAFqIPGgdgIapFSL6MLrNSgF/KaINo7azYpKqCRVBGSZPyRyWWR5p1NhftV8aa1aWyh6xsvKyh9p0woMQTj7rWPFI+n+7qtrntOgRnn1/+9MfuJRLbdfQim0shzeW3pfYqrtKGlNxNDxfqLt2a5nU1tilWCyuuqeG7Y9EpvvOkarOI5ZSpBLCHbT8fCNTEx8roiAsHCH7kURk8XwaMCXCftBEYZr9h1aKRgqcR5VQaE0whcGRDK/a7In5jmGFV0GdGBwF53JfqMx6IROHLsifpnIhBDxRr7jw7Fo8rc7dXO/bsU9ed7Wp8O3nDGkvUPU6LWavUJEok8Q84yAJCvj++aewEr//+VXyiBbbrKAwmb+st9K6cWVpJqvYVJ3YouohzayrkB1OnMYFcR8RF/khp0MIEEYqSgiUjUdV1Y+Q7UwBwKGIHKhovM+rgp3uQxxLkKVBkapiXcRQkDD2BqKGH//uSZO0D9mhhTHH6XsAAAA0gAAABFrWBMoZpewAAADSAAAAEOiwKJP7G2vR1lKagFEHmkw4BikPuIYGoBADv11drXV/LX/XwuQQBTY/wUmCAS2GzxN0JSqovmRjgRvjI6TaBWbrFTCssxU5S0bRvLkMuu88M0dDhLJRNX2cJdyOntdqcqV9VOTGbP2nzFFG5VGohQDxWcnsBi2ruocwJCimrZOtM6UGusd5orM8SiCCEVuPJPtLJHGCUSgvB8QMmqfEr6Q0ca70zLscK1BTK0gNCEoWUaZYowFDKO+dsvEIwO3EaGX08/WedACw+Gbcip7dmVt1AZm3jU88aq6Zi/nKrSSGrdm7HIJMgnFTjoJVlLbNvWFyGwA9i7UJ2mhqQL0XtD0tszP36+89c7hg/w8PVqYZyxKmpsaG9Ou3lAe6nZ//Tyd9GchHbdaygSyzzJjjDq3Fpf1TRkpGqH9aMF23ehrZ7qtP/Anbya1SvBIH9H3F54oadi7g3QzpCJLLGeoZfddkXwk8Hz0/EpQZMDG3ZcmrQ1n1zZubgbxvI3zkkJ//7kmTqg/bnY0ohmm5gAAANIAAAARO9azfEYXzAAAA0gAAABKoRoekeOTzmcXq8aSZJamgCHkbYHrqS+UwXKoOU5MDwrBhNO59Rho7Mie3jbZOzbfe1L7tJlSyuXsLKRY1D9qYjRYUfvIwyRam2PNmU7wyvP7a/zimnJlb5rPgFJOJgMZybMM1tasUOV6FDXVbcbrWHqfuY+3OrHPcR3vZPFsmwO7TSibf6eZ5MRuHbtO2CNUSGEy7NFSw/mimpyRHourHKYWzd5YBC7soDtwnoFqzDqtNTcNu8cJMFoT3gAmp8aTStv29mJfSvrg002DwuiX+fFK2OM6dN8I5Ai81MjRwFFBJeux830awMqCJvfYjrJ34Cei9ZgSmhiOOwFAopqibHJwy4Q2JRNVtx5BFRrxGpvnaCRiYKTWmPFbWvRiciHb/xj//xt/G8PN0BBrVshz/5L+quVE4NMTejUXuEJrKTtJeG5ssh5wtJQ6keGINGoiUyVk0fp4dtuRT0CT1HK5XDFLF4kgwY4ddgEOO3I4xL0Apflx4zdxlEpf+VHFD/+5Jk7AP1pVrLoZl/MAAADSAAAAEZ4Y8mhmn5QAAANIAAAASXVh6mdtNMSbVc28ipYTJozctsoONIWGTYeR4ojDT7wQ219wUEpi7odHPcB52UxlEArfWBfaJTspfqQX6WK2ZfDNhZBD47K0XlexbtW4e10pWQeb2C9tsuwzfnVLe2cfMBUeMN58V75YFZmr6G9eeZh0zQWVdMbDZhkSLjGvqA3wm+JPmiKlmjwsQGVTNUNDz9i5PFrjK1zRSuhMK7nTgAZeMh9t1jl+CHnTtHWIQSWiytTdj7DJapQZIcVQaV7E1nOPEH4f1CaaU00pbDxr4MgcIu5WDYZGWDzMOQ8+NKvAyldBECks3ADmvC1+StNhNlmRnq4svLX5qAU6RCNZywK/k+LDzSui3AkYgi9EsYYL3LkfuL4byu3bsuzvcl8STcXtVtVa8RTuXvJLPipCDnsRKjcHNvW9w/fBUBtNuNAxfqIdG8Uqyv0HdZ3sacSw3iuCntWaysQRehQG0kjmHhD+X51F/S27DknfygmsKObHBXlj0nfu1AsORgzRaa//uSZOkB9cpayqE5fsAAAA0gAAABGqGFIwfo/QgAADSAAAAELR+Uv7LeP49SGKfElzpBDcTBN/MvpNz0gi9yVp+EAZZwmJafAkGxKX/apnpclJAaOQYe6zdmBFKCwl3TcplFNPxa3yW5XK0wOgpW5/lUq2ca3O2tymPEIjt2e48hqAmr489m9T8FyAz3iYFKrA1eYmjb6f17rl0mSUfRut7SqzS3Z0q40YDZTYPtJ6+4rPPBa05UWpI21CBZtBqaqbayu15aNKoHEWWsEbAtaVO9FwxqBgK/ncicNR55pOssIHtFZooFCgSCGgrzv9JqeU2p6Ow6p0Ic1VS6rLHI5T2WxxBORjpVVIzAoi7raMQjAqpBw5UDpXYCo6koilSSzMvmbbOW+jk7GNynuerV3K7bgMhGQ1TxvVt6XjU/K+53e/+f50PHez///n/+uXlVIEmQABU0+70pv0xmPLFzh612l+bxns1qSf4kc2KaLBmYoGMd9CXSmowPpTOISyKM8YbQOM6FecxcYL6XQC/NIrYRLE6ofXa6TLkqVemJSOEt5f/7kmTgg/VqWsohGTbQAAANIAAAARgpgyEGm0nIAAA0gAAABDtMWCpGwFS1nJUFMlT5ZWgLMmjMENe9WxuL15TUczdJiZr1oYKGhTlOk17crYFAytzbMqC95YBPqe1QUwwpXTDDtT8cyhqBZNYlVM/NFFUZFRxuIX609T0sZpq9u7qMIFQjOlnKaTKGuFyl0iZKtsSQeUeq1SkCg0/AUU5C38JMvm49/ym9amPi0atSu4lB9y82eeUSR2PXlQwk/JafOnRuL03sVK7NLS1EPmkU1mbrR3N2UEcPTdaM94+cFNOGA4xF2tKlC1bIXzcmXTrs0Nio/CqYCpVpe9/5+BMKsvxk+Tkp5LURRjEof1xywWmpAMUrRr8Jucqarc5xXQECrjWouTsUzcO0EItpFzh7HkGW3si/qXPM///9InWqB06e0xj0rNTvbxtZl3Bpq+oskeBty234expJ55U63PndF6IfrI8ovzIej0i9gLS22EpZDfD4BVMRPolGWuPwOMAUGD1dw2/8dgCjMQ9fDEm4xFtXDd131kgEgvk67qKrBxL/+5Jk6AP2XGFHQfpvQgAADSAAAAEUNYEhBeV8wAAANIAAAARvgq2PMwFxG5uEwNoy5l3GbUZSZgpMLZMlSvKBYUoLJJcu8ATyUDhK/cl0X7ZxPKldV8W9dloMim7MF2at2WhQsTFYVqEuLK2rLc1svewz9VA9TEysLChkjDjws+8kGBOnm1m/xn7+faEtNhzOkEZfN79hbM2h6hahMGdZyrkOTzZCfMOK7iwWTKl2rXWWFgurawYMJgVS+ysU6uVRyvYDmf0dEKthuECJMToyoCdJryMwKeDknitPsy6HtzAXKYg50gryGRzbEWUTMNstghS5nADehcTfqXpCwiXSuIrxBADSVeyqf1L5NLq7azoXBABzG0DHWa0uVurBXHhyAqOAbMQlX4yKhkD+wGmKJZFKp8oTXqdVdW9+IoVqHAmAkXgJIo4dmvZ/+uyeta37PfZ83S12F0xBTUUzLjEwMKqqqqqqqqqqqgXDWLxrG5YSSBUQXHPGuRw4/C7nCxuhgEFRRqO5P8tOGtsnPIMlRqJF0kiRK1rsdR5Zd2rGbMqd//uSZPAL9nlgxAH5fzAAAA0gAAABGN2DCqflnMgAADSAAAAEprzR0iou7Lu2a0uhp2msvzZ3GAaIv1dyx1dqX726kvdqHoal1DDtyXQ1SP9Fk9S0LTb3ZqxD1De7jjv9d/6tjtLTFD8lLiaJWJWoaX5UHQCjL+flYyjU5Z1bIaYCpERBoVCp6FkhLOKw6zVSwKhkhJYkQaapqSLIhJVo0sieQgiSoYpoWEW4iTQ2hxEKhURBoZNSlJVyJYmrUMSEKiULNgqJUMGvbPSehWaySYBSYVNs+aFJvUmtVhJIAx62EQqek90UOetshVRTFJKFQyw0hm6VxVYRbVIgSE2+1UUusi2Mk5oRShj5CoNMxQs+OLIkmtqSoIkpCiatDkULNUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVURCaJETJukQ7WxiWNELAVPIrIwFFovOerROJChwKiDByMEsOvPVOiJEpYmEIlEQmELYpg1vWRIslaFI0QimP/7kmTbD/SyWsGA2EcwAAANIAAAARPFmuQEmTJIAAA0gAAABDhU+NETUkSFCkKpoUhUjJipKk2KUAJH0SJpWkWkKAUoASRhlZcEUApZypKskRcmTBEwKlxS5pZpVmVxQwQsrNhUyiTFKZKkiTz+1mk2SxMqwKoEU0KzVx9ockmSqExVpVQEm0IKDACswMXGs7PGVLfycJAzLx2dr2advRooUeZbScWIMTzfskhIk4vC1lSx0ugbzc1CiIiqSaSpECoPAcRoG4Tg9lCsmlaxCIgdB0QI0E0k1EbbpRlFEQiIaGyBGodLB8YIG3bmoSIQgqHi6i6xUaGy6BvNzUKIiOqTpVYqHjhdicLhPETnZ2NFCRIi4dizL3K/9GihR8PqqlVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5Jk3gz1H2YxASZMQgAADSAAAAES1ZKGQyTbSAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSZECP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7kmRAj/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5JkQI/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSZECP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7kmRAj/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5JkQI/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSZECP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7kmRAj/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5JkQI/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSZECP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7kmRAj/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5JkQI/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSZECP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7kmRAj/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5BkQQ/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5JkQI/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSZECP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7kmRAj/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+5JkQI/wAABpAAAACAAADSAAAAEAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uSZECP8AAAaQAAAAgAAA0gAAABAAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7kmRAj/AAAGkAAAAIAAANIAAAAQAAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=';
var studSound = (typeof Audio !== 'undefined') ? new Audio('data:audio/mpeg;base64,' + STUD_SOUND_B64) : null;
if (studSound) studSound.preload = 'auto';

// The minikit-collect jingle (LEGO Star Wars), 1.1 s, 5 KB. Same
// embedding as the stud clip: base64 in app.js because the push tool
// only handles UTF-8 files. Regenerate with:
// base64 -w0 sounds/minikit-collect.mp3
var MINIKIT_SOUND_B64 = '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';
var minikitSound = (typeof Audio !== 'undefined') ? new Audio('data:audio/mpeg;base64,' + MINIKIT_SOUND_B64) : null;
if (minikitSound) minikitSound.preload = 'auto';

// The kinda drop click (Joseph's pick, Dec 20: sfxfree fs-233639
// "Lego Brick Drop", CC0, loudness-normalized — original was very
// quiet). Plays on every \u2248+ kinda tap/hold. Same base64 embedding.
// Regenerate with: base64 -w0 sounds/kinda-drop.mp3
var KINDA_SOUND_B64 = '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l8ir1Zllilp+drtdmA2WCIBPXDLI4y5bI56ULCT1r7Gtz/////6gA2qwiUAAEBUGSkQAADPLVaGcJpgOQIQgKEpMpdN0fsVDCzdayFTD1fwBko4JWl+EjFUI2SgK4A+LGDHBhimNA/EaDdNkIKagvR/knhGnZHlkqS/H2+OwmTil46fRUdWKgcBMjTfKphYHjPuniqBDU4odNq2zvWpcsCdeNjqSeBCu5R6Umr4CObHKHiL64xFjxd7pn7/x9f1hQjVjgdZCDUfN/mr0YASgCQEA9CBwwUVGwH6FlNzcjruP//t0xAsAEb0lPNmHgAIToOi3MvAAJen5ZF6Bxow7YH6lL+DbOVFl/KtSHGFmAcBqEGLYciuZoReCzIOoFuPqqiTp0njIeY3CEHAXO7nquNPp8dm0aZxmQrHBWfHvelNVxbGuhjI/OdHkIJxqPul97pJnX/zhUavaGxx///////////SI/vHeAgU//0ggEreimiAAACiCAQFEABJmVEZK2jsDYVHE6XEQ2edLR1l4wM3d1pWQkMyAZkytD6ABJVhxMzm3vpQHE5CTMUka7bogDK24YWKms0kgeM9ep1gNJiUtN/PrFtv6onTlkgMzC9z7b3vfg4/xzRxZ9mZ9b/f+/4uda//P5VNrKhsBVYrLq5jPogK+29LUknAkkwAAAkQs//t0xAcAELjxOVmHgAIMn6m3MxADFRAOUipLnFLuVl0OUsEPDcNJKNqigZyJixGczkCG4eCdGEONbJ8gUy5IyAdLad5JSaKc/YsNmQlDy2MafmY1Fg60L0tN1YrrabTjZAZD+Q6R8xRcyNkGlKNS4fQHjnbzPGf4gx7RfNimGnXxTe8M6PYMVtEZP/a9tyvWyRIlBt1hoRhgAANVRSbtCsf2gCVWgT9AI9HhiTpWqwapATiHC51oh/wbkh5CoOaQ5WKTJsbBNpq4LMALBYaIWFeHCQUwN0UlPhaOJQGXFaB84g1I6lSR/SIeM2JwEExPwn2tFRii38RkHtB84bYIIiCwxo6Sa1K/+VD5kZlxK+dFC3CbEKVUFWssW1t1e6hJ//t0xAgDzc3I4hzzgAgAADSAAAAE5DiI8NiT0Hhsw8NhsNnEUBoDS4ig9ElDlEUBpIdGpE1R0RRJcag9GpFB4bDZh4bEnWhzId6Hb9DjmQ456mm5rf/zv///////////r+pprqab1aabQ51NO+aaRmjU2EpMQU1FMy4xMDCqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
var kindaSound = (typeof Audio !== 'undefined') ? new Audio('data:audio/mpeg;base64,' + KINDA_SOUND_B64) : null;
if (kindaSound) kindaSound.preload = 'auto';

var UNDO_SOUND_B64 = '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6b26GRtoAXbuXaxLYTl+Dw98BkhEQRNM+7Qj/N/L0BiRTP/5HUwoVJdv+sIJIBAYB0s6JbSp6KHJb/gHFFJB5EwRh02w6Kxgh1XS/+46Qs7DwaET7ej+8A3a67RWKo6DNWMWCQAAB31gia1VwSw1fSsvEcCFWo7wlxYWFOxIlDrH4vndOutROEHVERax//tUZEcA8WIj1+gpEXwAAA0gAAABBaxvMzSTgAAAADSCgAAE9UlZ495X9Ef65XU//3fUkRscI+fbOH2+oSsbi3yZd8SgACSEANtyAD/7CTomdepi17F2s6/1YkOlBuWAPB2LCS5ysaj2Olnea+oWI/5EynqphpEQAIAAfnqltlFJ8gVPvMwJVxUCMFHFLH4BzFKpkv0dJ0ZdjFLdm9YwAqpdiEQBYdvASONLBzugleaaavKM2wYKP1roC6VVLKfC//tUZGgAAqMl2m4x4AQAAA0gwAAABciRfbwTgBAAADSDgAAEsC/Fr021Z6j8Z9bgq////IZCn7iVE2mzAAYBcAHzOYKiVi3INNthoOuX3PAmbAlL2FH1R82zOo9hcTGfM7/2f4OgDAH////////ITOcwgHAADiAAIjzehtAANpgaraxuUnMVIDoBRz45BoT4WDEzD3ygWyON0xSYGyKAEpy603KiYGnCkFIBpoIsyBcUZkgSoeuMbqrr1l+Qo5hk//tUZHSA0V4b13DIazAAAA0gAAABBZhFVeAZg8AkgBNIAAgEUz5P/0X+ZGhumXyKGn//pnTdM0THf+GP///Fp/5D//4H0IX+7fDDqv//9a2Eg5Kw4NtaBgAMOQ7VAQtXoWqzu5OVU3JiUWyWQ8Ou5MTmGqxgwCsB4TqERMd/qeyrmN+6NHiEhMDsrqs7v/Qj//yBw6l5A+A4OwgQBhYv0+7Q60Qhf4hChDWyRAJGAYBInAwCASTgoBWCgEJAQNHg//tUZJGAAWMRUm0h4AAUZQYCoBQAS7jtQrjaAAA+luKDACAAaPdQNFQ2JQVg0o9+JZ0QP6G5jPUvUrZv6GQMBPFFQRVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//tUZIgAAh4oX24ZQAQTZElAwBQABVxQ9hwTAABHjpgHgCADVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV';
var undoSound = (typeof Audio !== 'undefined') ? new Audio('data:audio/mpeg;base64,' + UNDO_SOUND_B64) : null;
function playUndoSound() { if (!soundOn || !undoSound) return; try { undoSound.currentTime = 0; var p = undoSound.play(); if (p && p.catch) p.catch(function(){}); } catch(e){} }
function playKindaSound() {
  if (!soundOn || !kindaSound) return;
  try {
    kindaSound.currentTime = 0;
    var p = kindaSound.play();
    if (p && p.catch) p.catch(function () {});
  } catch (e) {}
}

function playStudSound() {
  if (!soundOn || !studSound) return;
  try {
    studSound.currentTime = 0;
    var p = studSound.play();
    if (p && p.catch) p.catch(function () {});
  } catch (e) {}
}

function playMinikitSound() {
  if (!soundOn || !minikitSound) return;
  try {
    minikitSound.currentTime = 0;
    var p = minikitSound.play();
    if (p && p.catch) p.catch(function () {});
  } catch (e) {}
}

function setSoundOn(on) {
  soundOn = !!on;
  LS.set('bf:soundOn', soundOn);
  var btn = $('soundToggleBtn');
  if (btn) {
    btn.textContent = soundOn ? '🔊' : '🔇';
    btn.setAttribute('aria-label', soundOn ? 'Sound on' : 'Sound off');
    btn.title = soundOn ? 'Sound on — tap to mute' : 'Sound off — tap to unmute';
  }
}

/* ---------- Columns across ("Displayed", v3.24) ----------
 * Two saved values, one per device type, each remembered on this device
 * (same localStorage pattern as the sound toggle — bf:cols:phone /
 * bf:cols:desktop, NOT synced to the account, so the phone's number
 * stays on the phone and the laptop's stays on the laptop):
 * phone (viewport <= 700px): 2-4 across, default 2; computer: 2-5
 * across, default 5 (the view it already had). The grid reads the CSS
 * variable --bf-cols, so a re-render picks a change up with no extra
 * work. The sidebar control always edits the setting for the device in
 * hand — resizing across the phone/laptop boundary switches which
 * value it shows and which value it saves. */
var COLS_PHONE = { key: 'bf:cols:phone', min: 2, max: 4, def: 2 };
var COLS_DESKTOP = { key: 'bf:cols:desktop', min: 2, max: 5, def: 5 };
function colsBand() {
  return (typeof window !== 'undefined' && window.innerWidth <= 700) ? COLS_PHONE : COLS_DESKTOP;
}
function colsClamp(n, band) {
  n = parseInt(n, 10);
  if (isNaN(n)) return band.def;
  return Math.max(band.min, Math.min(band.max, n));
}
function getCols(band) {
  return colsClamp(LS.get(band.key, band.def), band);
}
function setCols(n, band) {
  band = band || colsBand();
  var v = colsClamp(n, band);
  LS.set(band.key, v);
  applyCols();
  return v;
}
// Push the current band's saved value into the grid + the control.
function applyCols() {
  var band = colsBand();
  var n = getCols(band);
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.style && document.documentElement.style.setProperty) {
    document.documentElement.style.setProperty('--bf-cols', String(n));
  }
  var input = $('colsInput');
  if (input) {
    input.value = String(n);
    input.min = String(band.min);
    input.max = String(band.max);
  }
  var minus = $('colsMinusBtn');
  if (minus) minus.disabled = n <= band.min;
  var plus = $('colsPlusBtn');
  if (plus) plus.disabled = n >= band.max;
  return n;
}

/* ---------- State ---------- */
var user = null;              // Supabase auth user, or null = guest
var sets = [];                // [{ key, set_num, set_name, total_parts, total_lots, user_set_id }]
var activeSetKey = null;      // set_num of the set the sidebar last opened
var selectedKeys = [];        // set keys shown together in the combined view
var items = [];               // combined inventory of the selected sets (each item carries setKey)
var remainingBySet = {};      // setKey -> { partKey -> pieces still to find }
// Pieces still to find for one combined-view item (its own set's map).
// A merged card (v3.32) sums what is left across its sets.
function remOf(item) {
  if (item.merged) {
    var total = 0;
    item.lots.forEach(function (lot) {
      var m = remainingBySet[lot.setKey];
      total += (m && m[lot.id] !== undefined) ? m[lot.id] : lot.qty;
    });
    return total;
  }
  var map = remainingBySet[item.setKey];
  if (!map) return item.qty;
  return map[item.id] === undefined ? item.qty : map[item.id];
}

/* ---------- Kinda placeholders (v3.65) ----------
 * A semi-correct piece (wrong shade, old mold, close variant) is
 * tracked separately from exact finds: kinda never reduces the
 * remaining count. Displayed kinda is capped at remaining, so a
 * real find silently replaces one placeholder; undoing that find
 * brings the placeholder back. Raw counts persist locally per lot
 * and sync as deltas once the kinda_qty migration has run. */
var kindaOn = LS.get('bf:kindaOn', true) !== false;
var kindaBySet = {}; // setKey -> { lotId -> raw placeholder count }
function kindaKey(setNum) { return 'bf:kinda:' + setNum; }
function loadKinda(setNum) {
  if (!kindaBySet[setNum]) {
    var saved = LS.get(kindaKey(setNum), {});
    var map = {};
    if (saved && typeof saved === 'object') {
      Object.keys(saved).forEach(function (k) {
        var n = Math.floor(Number(saved[k]));
        if (isFinite(n) && n > 0) map[k] = n;
      });
    }
    kindaBySet[setNum] = map;
  }
  return kindaBySet[setNum];
}
function saveKinda(setNum) { LS.set(kindaKey(setNum), loadKinda(setNum)); }
function rawKindaOfLot(lot) {
  if (!lot || !lot.setKey) return 0;
  return loadKinda(lot.setKey)[lot.id] || 0;
}
function effectiveKindaOfLot(lot) { return Math.min(rawKindaOfLot(lot), remOf(lot)); }
// Lot records behind a card: merged cards carry refs, a plain card is
// its own lot. lotRecord only searches the loaded combined items, so
// fall back to a minimal record (remOf/kinda only need setKey/id/qty).
function kindaLotsFor(item) {
  if (!item) return [];
  if (!item.merged) return [item];
  return (item.lots || []).map(function (lr) {
    var lot = lotRecord(lr.setKey, lr.id);
    if (lot) return lot;
    return { setKey: lr.setKey, id: lr.id, qty: lr.qty };
  });
}
function kindaStateFor(item) {
  var lots = kindaLotsFor(item);
  var left = 0, kinda = 0, raw = 0;
  lots.forEach(function (lot) {
    left += remOf(lot);
    raw += rawKindaOfLot(lot);
    kinda += effectiveKindaOfLot(lot);
  });
  return {
    lots: lots, left: left, kinda: kinda, raw: raw,
    covered: left > 0 && kinda >= left,
    badge: kinda <= 0 ? '' : (left > 0 && kinda >= left ? 'covered by kinda' : kinda + '/' + left + ' kinda')
  };
}
// Which list section a card belongs in (v3.67): no kinda stays in
// the main list, partial kinda goes to Semi-covered, fully covered
// to Covered — both below main, above Find later. Toggle off (or a
// done lot, whose effective kinda is 0) means main, data untouched.
function kindaSectionFor(item) {
  if (isBottomed(partKeyOf(item))) return 'bottom';
  if (!kindaOn) return 'main';
  var st = kindaStateFor(item);
  if (st.kinda <= 0) return 'main';
  return st.covered ? 'covered' : 'semi';
}
// v3.94 — multi-set views keep the three kinda sections AND
// integrate within each (Joseph, Dec 18: v3.93 integrated the sets
// but "the covered by Kinda has been lost... those still need to be
// three separate sections even though you're integrating stuff").
// So section assignment is kindaSectionFor in every view: still
// needed (main), semi-covered, fully covered, then Find later.
// Integration: the view list is the merged multi-set list (one card
// per like piece across all selected sets) and sortViewList sorts
// each section's merged cards once under the active filters/sort —
// no per-set runs layered inside a section, sizes never restart
// within a section. Single-set views unchanged from v3.67.
function isMinifigPart(item) {
  if (!item) return false;
  // v129: Weapon Spike (64727) is a vehicle spike, not held by a
  // minifig — the Weapon* name rule filed it under Minifig /
  // Accessories, and this section trusted that category blindly.
  if (/^weapon spike\b/i.test(item.name || '')) return false;
  if (/minifig/i.test(item.cat || '')) return true;
  if (/minifig/i.test(item.dim || '')) return true;
  if (/^minifig\b/i.test(item.name || '')) return true;
  // v134 audit (65 cached sets, 19,665 lots): body parts present
  // as lots were already in via cat, but name-only body parts
  // (Torso/Legs/Hips/Head/Hair/Headwear) now count too. Prints,
  // creature heads and plate arms stay out.
  if (/^(torso|legs|hips|head|hair|headwear)\b/i.test(item.name || '')) return true;
  return false;
}
function viewSectionFor(item) {
  if (isBottomed(partKeyOf(item))) return 'bottom';
  if (isMinifigPart(item)) return 'minifig';
  return kindaSectionFor(item);
}
// Build-list row order within each type > colour group (v3.68):
// still looking (no kinda) 0, semi-covered 1, covered by kinda 2,
// completely done (Need 0) 3 at the bottom. Toggle off collapses
// semi/covered into still-looking; done still sinks.
function buildRowRank(lot) {
  if (remOf(lot) === 0) return 3;
  if (!kindaOn) return 0;
  var st = kindaStateFor(lot);
  if (st.kinda <= 0) return 0;
  return st.covered ? 2 : 1;
}
// v3.72: a tap that would move a card/row to another section waits
// ~2s before relocating, so Joseph can tap again (more pieces found)
// before it jumps away. Every new tap resets the timer; counts and
// badges update immediately, only the relocation is delayed.
var SECTION_MOVE_DELAY_MS = 2000;
var pendingSectionMoves = {}; // cardKey -> timer (set cards)
var buildRankHolds = {};      // setKey|lotId -> { rank, timer } (build list)
function buildLotKey(lot) { return lot.setKey + '|' + lot.id; }
function effectiveBuildRank(lot) {
  var hold = buildRankHolds[buildLotKey(lot)];
  return hold ? hold.rank : buildRowRank(lot);
}
function holdBuildRank(lot, rank) {
  var key = buildLotKey(lot);
  if (buildRankHolds[key]) clearTimeout(buildRankHolds[key].timer);
  buildRankHolds[key] = {
    rank: rank,
    timer: setTimeout(function () {
      delete buildRankHolds[key];
      if (buildPanel && !buildPanel.hidden) renderBuildPanel();
    }, SECTION_MOVE_DELAY_MS)
  };
}
function clearBuildRankHolds() {
  Object.keys(buildRankHolds).forEach(function (k) { clearTimeout(buildRankHolds[k].timer); });
  buildRankHolds = {};
}
function setRawKinda(lot, nextRaw, queueCloud) {
  nextRaw = Math.max(0, Math.floor(Number(nextRaw) || 0));
  var map = loadKinda(lot.setKey);
  var before = map[lot.id] || 0;
  if (nextRaw === before) return 0;
  if (nextRaw > 0) map[lot.id] = nextRaw; else delete map[lot.id];
  saveKinda(lot.setKey);
  if (queueCloud !== false) {
    var meta = findSet(lot.setKey);
    if (meta) enqueueKindaPartSync(meta, lot, nextRaw - before);
  }
  recordUndo({ kind: 'kinda', setKey: lot.setKey, id: lot.id, before: before, cardKey: cardKeyFor(viewItemForCard(lot)) });
  return nextRaw - before;
}
// Merged-card choice: a tap fills the first lot (in card order) that
// still has uncovered remaining; a long-press takes from the last
// lot holding placeholders, mirroring fill order in reverse.
function changeKinda(item, delta, after) {
  if (!kindaOn || !delta) return false;
  var lots = kindaLotsFor(item);
  var i, lot;
  if (delta > 0) {
    for (i = 0; i < lots.length; i++) {
      lot = lots[i];
      if (effectiveKindaOfLot(lot) < remOf(lot)) {
        setRawKinda(lot, Math.min(rawKindaOfLot(lot), remOf(lot)) + 1);
        if (after) after(); else updateOneCard(item);
        return true;
      }
    }
    return false;
  }
  for (i = lots.length - 1; i >= 0; i--) {
    lot = lots[i];
    var eff = effectiveKindaOfLot(lot);
    if (eff > 0) {
      setRawKinda(lot, eff - 1);
      if (after) after(); else updateOneCard(item);
      return true;
    }
  }
  return false;
}
function acceptKinda(item, after) {
  var st = kindaStateFor(item);
  if (!st.covered) return false;
  var conversions = st.lots.map(function (lot) {
    return { lot: lot, n: effectiveKindaOfLot(lot) };
  }).filter(function (c) { return c.n > 0; });
  // Clear placeholders first (including any raw excess above left),
  // then credit the exact finds lot by lot.
  st.lots.forEach(function (lot) { if (rawKindaOfLot(lot) > 0) setRawKinda(lot, 0); });
  conversions.forEach(function (c) { changeRemaining(c.lot, -c.n, { silent: true }); });
  if (remOf(viewItemForCard(item)) === 0) playMinikitSound(); else playStudSound();
  if (after) after(); else updateOneCard(item);
  return true;
}
function confirmAcceptKinda(item, after) {
  var st = kindaStateFor(item);
  if (!st.covered) return;
  showConfirm({
    title: 'Accept placeholders?',
    message: 'Count ' + st.kinda + ' semi-correct piece' + (st.kinda === 1 ? '' : 's') + ' as found and stop hunting this part?',
    confirmLabel: 'Accept placeholders',
    danger: false,
    onConfirm: function () { acceptKinda(item, after); }
  });
}
// Long-press = decrement, tap = increment. Movement cancels (scroll
// stays scroll), and the click after a long-press is swallowed.
// v3.72 audit: the 500ms timer raced Android's own long-press
// (context menu / text selection / image callout), which can
// pointercancel the gesture first — Joseph's hold did nothing.
// 450ms beats the OS threshold, contextmenu during a hold fires the
// long-press as a fallback (deduped), pointerleave no longer
// cancels (it fires spuriously drifting over child elements), and
// the movement threshold is 14px so an in-hand hold survives tremor.
var LONG_PRESS_MS = 450;
function attachKindaPress(btn, onTap, onLong) {
  var timer = null, startX = 0, startY = 0, pointerId = null;
  function cancel() { if (timer) { clearTimeout(timer); timer = null; } pointerId = null; }
  function fire() {
    if (!timer) return;
    clearTimeout(timer); timer = null; pointerId = null;
    btn._kindaSuppressClick = true;
    setTimeout(function () { btn._kindaSuppressClick = false; }, 1000);
    playKindaSound();
    onLong();
  }
  function mine(e) {
    return pointerId === null || pointerId === undefined ||
      e.pointerId === undefined || e.pointerId === pointerId;
  }
  btn.addEventListener('pointerdown', function (e) {
    if (timer) return; // second finger never restarts the hold
    if (e.button !== undefined && e.button !== 0) return;
    startX = e.clientX || 0; startY = e.clientY || 0;
    pointerId = e.pointerId;
    timer = setTimeout(fire, LONG_PRESS_MS);
  });
  btn.addEventListener('pointermove', function (e) {
    if (!timer || !mine(e)) return;
    var dx = (e.clientX || 0) - startX, dy = (e.clientY || 0) - startY;
    if (dx * dx + dy * dy > 196) cancel();
  });
  btn.addEventListener('pointerup', function (e) { if (mine(e)) cancel(); });
  btn.addEventListener('pointercancel', function (e) { if (mine(e)) cancel(); });
  btn.addEventListener('contextmenu', function (e) { e.preventDefault(); fire(); });
  btn.addEventListener('click', function () {
    if (btn._kindaSuppressClick) { btn._kindaSuppressClick = false; return; }
    playKindaSound();
    onTap();
  });
}
function setKindaOn(on) {
  kindaOn = !!on;
  LS.set('bf:kindaOn', kindaOn);
  var btn = $('kindaToggleBtn');
  if (btn) {
    btn.textContent = '≈ Kinda placeholders: ' + (kindaOn ? 'On' : 'Off');
    btn.setAttribute('aria-checked', kindaOn ? 'true' : 'false');
    btn.classList.toggle('kinda-toggle-on', kindaOn);
  }
  // Data is never touched here — off only hides the UI.
  if (buildPanel && !buildPanel.hidden) renderBuildPanel();
  renderSets();
  if (bulkViewId) renderBulkViewPreservingScroll();
  else if (selectedKeys.length) renderSetView();
  return kindaOn;
}

var mergedThisSession = {};   // set_num -> true once cloud merge ran
var cloudMergePromises = {};  // set_num -> in-flight cloud-merge promise
var statusFilter = 'needed'; // all | needed | done (Still needed is the default)
var colourFilter = 'all';     // all | family name
var typeFilter = 'all';       // Rebrickable category name, or 'all'
var viewSort = 'volAsc';      // volAsc | volDesc | needDesc | needAsc | groupAsc | priceAsc | priceDesc (v3.52 adds the need sorts)

// ---------- View state (filters + set selection) ----------
// Joseph's rule (2026-11-15): a refresh keeps whatever view he's on —
// status, sets, type, colour — but a brand-new day starts fresh at the
// defaults (Still needed, all sets). The view is stamped with the local
// date; a stored view from any other day is ignored and the defaults win.
// Counts are never part of this — they live in bf:counts:<setNum> and a
// refresh or a new day never touches them.
function todayStr() {
  var d = new Date();
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function saveViewState() {
  LS.set('bf:view', { date: todayStr(), status: statusFilter, type: typeFilter, colour: colourFilter });
}
// Restore the saved view when it is from today; otherwise fall back to
// the defaults. Returns true when a same-day view was restored.
function loadViewState() {
  var v = LS.get('bf:view', null);
  var sameDay = !!(v && v.date === todayStr());
  if (sameDay) {
    if (v.status === 'all' || v.status === 'needed' || v.status === 'done') statusFilter = v.status;
    if (typeof v.type === 'string') typeFilter = v.type;
    if (typeof v.colour === 'string') colourFilter = v.colour;
  } else {
    statusFilter = 'needed';
    typeFilter = 'all';
    colourFilter = 'all';
  }
  syncFilterButtons();
  return sameDay;
}
// The status buttons are static HTML — keep the highlighted one on the
// filter that is actually active (restored, default, or just tapped).
function syncFilterButtons() {
  document.querySelectorAll('.filter-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.filter === statusFilter);
  });
}
// Set once init() has restored the saved view (filters + selection).
// handleAuthChange must not open a set before this is true — it would
// overwrite the saved selection before init has read it.
var viewRestored = false;

var SEED_SET = {
  key: '8961-1',
  set_num: '8961-1',
  set_name: 'Crystal Sweeper',
  total_parts: 430,
  total_lots: 138,
  set_img_url: 'https://cdn.rebrickable.com/media/sets/8961-1.jpg',
  user_set_id: null
};

/* Inventories by set number. 8961-1 is baked in (the audited list);
 * every other set arrives from the set_inventories cache table — the
 * import-set Edge Function writes the row the first time a set is
 * imported, and any device can read it after that (public read). */
var INVENTORIES = { '8961-1': INVENTORY_8961 };
try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('bf:inv:') === 0) { INVENTORIES[k.slice(7)] = JSON.parse(localStorage.getItem(k)); localStorage.removeItem(k); } }); } catch (e) {}
function getInventory(setNum) { return INVENTORIES[setNum] || null; }

var cloudInvFetched = {};
async function fetchSetInventory(setNum) {
  // 8961 counts now key on the Rebrickable inventory; the baked list
  // must not win over the cloud cache after the bf:inv purge.
  if (INVENTORIES[setNum] && !(setNum === '8961-1' && !cloudInvFetched[setNum])) return INVENTORIES[setNum];
  cloudInvFetched[setNum] = true;
  if (!sb) return null;
  var res = await sb.from('set_inventories').select('inventory, set_img_url').eq('set_num', setNum).maybeSingle();
  if (res.error || !res.data || !res.data.inventory) return null;
  INVENTORIES[setNum] = res.data.inventory;
  if (res.data.set_img_url) INVENTORIES[setNum].set_img_url = res.data.set_img_url;
  return INVENTORIES[setNum];
}

// Load the inventory for every set in the sidebar list, before open.
async function loadInventoriesForSets() {
  for (var i = 0; i < sets.length; i++) await fetchSetInventory(sets[i].set_num);
}

// A set whose inventory never arrived (its fetch failed at startup,
// or the row is missing) is invisible everywhere that ranks or
// renders from it — the optimizer skips it and tapping it in the
// sidebar shows the empty state, which reads as a dead tap (v3.38).
// Fetch a missing inventory on demand instead, and re-render the
// view that asked when one lands. A failed fetch resolves to null
// and never re-renders, so a missing inventory can't loop.
var inventoryFetchPending = {};
function ensureInventories(keys, onLoad) {
  var pending = [];
  (keys || []).forEach(function (key) {
    if (!key || getInventory(key)) return;
    // One fetch per set, shared: a second caller while a fetch is
    // in flight attaches its own re-render to the same promise
    // instead of starting a duplicate — or, worse, skipping the
    // re-render because the first caller's (now stale) onLoad is
    // the only one attached.
    if (!inventoryFetchPending[key]) {
      inventoryFetchPending[key] = fetchSetInventory(key).then(function (inv) {
        delete inventoryFetchPending[key];
        return inv;
      });
    }
    pending.push(inventoryFetchPending[key]);
  });
  if (!pending.length || !onLoad) return;
  Promise.all(pending).then(function (got) {
    if (got.some(function (g) { return !!g; })) onLoad();
  });
}

/* ---------- Small DOM helpers ---------- */
function $(id) { return document.getElementById(id); }
function el(tag, cls, text) {
  var n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

/* ---------- Sets: local + cloud ---------- */
function localSets() { return LS.get('bf:sets', []); }
function saveLocalSets(list) { LS.set('bf:sets', list); }

function countsKey(setNum) { return 'bf:counts:' + setNum; }

function loadCounts(setNum) {
  var inv = getInventory(setNum);
  var saved = LS.get(countsKey(setNum), null);
  var map = {};
  if (inv) {
    inv.items.forEach(function (it) {
      // Saved value wins; a lot with no saved row starts at full qty.
      map[it.id] = (saved && typeof saved[it.id] === 'number')
        ? Math.max(0, Math.min(it.qty, saved[it.id])) : it.qty;
    });
  }
  return map;
}
function saveCounts(setNum, map) { LS.set(countsKey(setNum), map); }

function cloudIds() { return LS.get('bf:cloudIds', {}); }
function saveCloudIds(map) { LS.set('bf:cloudIds', map); }

/* ---------- Kinda cloud capability (v3.65) ----------
 * kinda_qty ships in a migration Joseph may not have run yet. Until
 * a select/write proves the column exists, kinda stays local-first:
 * a missing-column error marks it unavailable for the session, the
 * kinda op is dropped (local data kept), and found-count sync is
 * never blocked or broken by it. */
var kindaCloudAvailable = null; // null unknown, true present, false missing
function isKindaColumnMissing(error) {
  if (!error) return false;
  var text = String(error.message || '') + ' ' + String(error.details || '') + ' ' + String(error.hint || '');
  return error.code === 'PGRST204' || error.code === '42703' || /kinda_qty/.test(text);
}
function stripKindaQty(rows) {
  return (Array.isArray(rows) ? rows : [rows]).map(function (r) {
    var copy = {};
    Object.keys(r || {}).forEach(function (k) { if (k !== 'kinda_qty') copy[k] = r[k]; });
    return copy;
  });
}

/* ---------- Sync: outbox (retry queue) ---------- */
function outbox() { return LS.get('bf:outbox', []); }
function saveOutbox(list) { LS.set('bf:outbox', list); }

function enqueueSync(op) {
  if (!user) return; // guests have nothing to sync
  var box = outbox();
  box.push(op);
  saveOutbox(box);
  updateSyncStatus();
  processOutbox();
}

// One changed lot, queued as a DELTA (v3.63). With several hunters
// signed into one account, an absolute "remaining = 4" write loses a
// find when two devices tap the same lot at once (both read 5, both
// write 4, one piece vanishes). A delta applies to whatever the cloud
// holds when it lands, so every find counts. The absolute row rides
// along only as the insert fallback for a lot with no cloud row yet.
function enqueuePartSync(setMeta, item, delta) {
  if (!setMeta.user_set_id) return; // no cloud row yet; bulk upload on next open covers it
  if (!delta) return;
  enqueueSync({ kind: 'partDelta', user_set_id: setMeta.user_set_id, part_key: item.id, delta: delta, row: partRow(setMeta.user_set_id, item, remOf(item)) });
}

function enqueueKindaPartSync(setMeta, item, delta) {
  if (!setMeta.user_set_id || !delta) return;
  if (kindaCloudAvailable === false) return; // local-only until migration
  enqueueSync({ kind: 'kindaPartDelta', user_set_id: setMeta.user_set_id, part_key: item.id, delta: delta, row: partRow(setMeta.user_set_id, item, remOf(item)) });
}

// One upsert carrying every lot of a set (used when a set is added).
function enqueueBulkSync(setMeta) {
  if (!setMeta.user_set_id) return;
  var inv = getInventory(setMeta.set_num);
  if (!inv) return;
  var map = remainingBySet[setMeta.set_num] || {};
  var rows = inv.items.map(function (it) {
    return partRow(setMeta.user_set_id, it, map[it.id] === undefined ? it.qty : map[it.id], setMeta.set_num);
  });
  enqueueSync({ kind: 'bulk', user_set_id: setMeta.user_set_id, rows: rows });
}

function partRow(userSetId, item, qtyRemaining, setNum) {
  return {
    user_set_id: userSetId,
    part_key: item.id,
    part_num: item.id.split('-')[1] || '',
    color_name: item.colour || picturedColour(item),
    qty_needed: item.qty,
    qty_remaining: qtyRemaining,
    kinda_qty: (setNum || item.setKey) ? (loadKinda(setNum || item.setKey)[item.id] || 0) : 0,
    img_url: item.img,
    tier: item.tier,
    is_any_color: !!item.any,
    dimension: item.dim
  };
}

// Apply one queued lot delta to the cloud row, compare-and-swap
// style: read the row, then write current+delta only if the row
// still holds the value just read. If another hunter's write landed
// in between, the update matches zero rows and we re-read and retry
// — so simultaneous taps on the same lot all count, clamped to
// [0, qty_needed] (never negative, never over full). Plain
// PostgREST, no schema change or RPC, so this works before the RLS
// migration runs. Bounded retries: if contention somehow outlasts
// them the op stays queued and the next sync tick tries again — a
// delta is never dropped.
async function applyPartDelta(op) {
  for (var attempt = 0; attempt < 8; attempt++) {
    var sel = await sb.from('set_parts').select('qty_remaining,qty_needed')
      .eq('user_set_id', op.user_set_id).eq('part_key', op.part_key);
    if (sel.error) return sel;
    var row = sel.data && sel.data[0];
    if (!row) {
      // No cloud row for this lot yet (set added here, first sync):
      // insert the absolute local value the op carried.
      var ins = await sb.from('set_parts').upsert([op.row], { onConflict: 'user_set_id,part_key' });
      if (ins.error && isKindaColumnMissing(ins.error)) {
        kindaCloudAvailable = false;
        return sb.from('set_parts').upsert(stripKindaQty([op.row]), { onConflict: 'user_set_id,part_key' });
      }
      if (!ins.error) kindaCloudAvailable = true;
      return ins;
    }
    var cur = Math.max(0, row.qty_remaining);
    var cap = (typeof row.qty_needed === 'number' && row.qty_needed > 0) ? row.qty_needed : (op.row.qty_needed || cur);
    var next = Math.max(0, Math.min(cap, cur + op.delta));
    if (next === cur) return { error: null }; // already at the bound; the tap is absorbed
    var upd = await sb.from('set_parts').update({ qty_remaining: next })
      .eq('user_set_id', op.user_set_id).eq('part_key', op.part_key).eq('qty_remaining', row.qty_remaining)
      .select('part_key');
    if (upd.error) return upd;
    if (upd.data && upd.data.length) return { error: null };
    // Zero rows: another device wrote between our read and write.
  }
  return { error: { message: 'sync contention — will retry' } };
}

// Same compare-and-swap for a bulk-list scan/remove delta, so two
// hunters scanning the same piece into one list both count. A delta
// that takes the row to zero deletes it (guarded by the qty just
// read, so a scan that landed meanwhile is never deleted under us).
async function applyBulkDelta(op) {
  for (var attempt = 0; attempt < 8; attempt++) {
    var sel = await sb.from('bulk_list_items').select('qty,kinda_qty')
      .eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour);
    if (sel.error && isKindaColumnMissing(sel.error)) {
      kindaCloudAvailable = false;
      sel = await sb.from('bulk_list_items').select('qty')
        .eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour);
    } else if (!sel.error) kindaCloudAvailable = true;
    if (sel.error) return sel;
    var row = sel.data && sel.data[0];
    if (!row) {
      if (op.delta <= 0) return { error: null }; // already gone
      var insRow = { list_id: op.list_id, part: op.part, colour: op.colour, qty: op.delta };
      if (kindaCloudAvailable !== false) insRow.kinda_qty = op.kinda_qty || 0;
      var ins = await sb.from('bulk_list_items').upsert([insRow], { onConflict: 'list_id,part,colour' });
      if (ins.error && isKindaColumnMissing(ins.error)) {
        kindaCloudAvailable = false;
        return sb.from('bulk_list_items').upsert(stripKindaQty([insRow]), { onConflict: 'list_id,part,colour' });
      }
      return ins;
    }
    var next = row.qty + op.delta;
    var kindaQty = typeof row.kinda_qty === 'number' ? row.kinda_qty : 0;
    if (next <= 0 && kindaQty <= 0) {
      var del = await sb.from('bulk_list_items').delete()
        .eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour).eq('qty', row.qty)
        .select('part');
      if (del.error) return del;
      if (del.data && del.data.length) return { error: null };
    } else {
      // Exact qty can sit at 0 while placeholders remain (v3.65):
      // keep the row so kinda is not deleted with the last exact piece.
      var upd = await sb.from('bulk_list_items').update({ qty: Math.max(0, next) })
        .eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour).eq('qty', row.qty)
        .select('part');
      if (upd.error) return upd;
      if (upd.data && upd.data.length) return { error: null };
    }
    // Zero rows: another device wrote between our read and write.
  }
  return { error: { message: 'sync contention — will retry' } };
}

// Kinda delta for a set lot: same compare-and-swap as found counts.
// Missing column = local-only mode: report success so the op drains
// and found-count ops behind it are never blocked.
async function applyKindaPartDelta(op) {
  if (kindaCloudAvailable === false) return { error: null };
  for (var attempt = 0; attempt < 8; attempt++) {
    var sel = await sb.from('set_parts').select('qty_remaining,qty_needed,kinda_qty')
      .eq('user_set_id', op.user_set_id).eq('part_key', op.part_key);
    if (sel.error) {
      if (isKindaColumnMissing(sel.error)) { kindaCloudAvailable = false; return { error: null }; }
      return sel;
    }
    kindaCloudAvailable = true;
    var row = sel.data && sel.data[0];
    if (!row) {
      return sb.from('set_parts').upsert([op.row], { onConflict: 'user_set_id,part_key' });
    }
    var cur = typeof row.kinda_qty === 'number' ? Math.max(0, row.kinda_qty) : 0;
    var cap = (typeof row.qty_needed === 'number' && row.qty_needed > 0) ? row.qty_needed : (op.row.qty_needed || cur);
    var next = Math.max(0, Math.min(cap, cur + op.delta));
    if (next === cur) return { error: null };
    var upd = await sb.from('set_parts').update({ kinda_qty: next })
      .eq('user_set_id', op.user_set_id).eq('part_key', op.part_key).eq('kinda_qty', row.kinda_qty)
      .select('part_key');
    if (upd.error) {
      if (isKindaColumnMissing(upd.error)) { kindaCloudAvailable = false; return { error: null }; }
      return upd;
    }
    if (upd.data && upd.data.length) return { error: null };
  }
  return { error: { message: 'sync contention — will retry' } };
}

// Kinda delta for a bulk-list row. The row may exist only to hold
// placeholders (qty 0); a decrement to 0/0 deletes it.
async function applyKindaBulkDelta(op) {
  if (kindaCloudAvailable === false) return { error: null };
  for (var attempt = 0; attempt < 8; attempt++) {
    var sel = await sb.from('bulk_list_items').select('qty,kinda_qty')
      .eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour);
    if (sel.error) {
      if (isKindaColumnMissing(sel.error)) { kindaCloudAvailable = false; return { error: null }; }
      return sel;
    }
    kindaCloudAvailable = true;
    var row = sel.data && sel.data[0];
    if (!row) {
      if (op.delta <= 0) return { error: null };
      return sb.from('bulk_list_items').upsert([{
        list_id: op.list_id, part: op.part, colour: op.colour,
        qty: op.qty || 0, kinda_qty: Math.max(0, op.delta)
      }], { onConflict: 'list_id,part,colour' });
    }
    var cur = typeof row.kinda_qty === 'number' ? Math.max(0, row.kinda_qty) : 0;
    var next = Math.max(0, cur + op.delta);
    if (next === cur) return { error: null };
    if (next === 0 && !(row.qty > 0)) {
      var del = await sb.from('bulk_list_items').delete()
        .eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour).eq('kinda_qty', row.kinda_qty)
        .select('part');
      if (del.error) return del;
      if (del.data && del.data.length) return { error: null };
    } else {
      var upd = await sb.from('bulk_list_items').update({ kinda_qty: next })
        .eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour).eq('kinda_qty', row.kinda_qty)
        .select('part');
      if (upd.error) {
        if (isKindaColumnMissing(upd.error)) { kindaCloudAvailable = false; return { error: null }; }
        return upd;
      }
      if (upd.data && upd.data.length) return { error: null };
    }
  }
  return { error: { message: 'sync contention — will retry' } };
}

var syncing = false;
async function processOutbox() {
  if (!sb || !user || syncing) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  var box = outbox();
  if (!box.length) { updateSyncStatus(); return; }
  syncing = true;
  updateSyncStatus();
  try {
    var attemptsLeft = box.length; // each queued op gets one try per run
    while (box.length && attemptsLeft-- > 0) {
      var op = box[0];
      var res;
      if (op.kind === 'partDelta') {
        res = await applyPartDelta(op);
      } else if (op.kind === 'kindaPartDelta') {
        res = await applyKindaPartDelta(op);
      } else if (op.kind === 'bulkPartDelta') {
        res = await applyBulkDelta(op);
      } else if (op.kind === 'kindaBulkDelta') {
        res = await applyKindaBulkDelta(op);
      } else if (op.kind === 'bulkPart') {
        res = await sb.from('bulk_list_items').upsert([op.row], { onConflict: 'list_id,part,colour' });
        if (res.error && isKindaColumnMissing(res.error)) {
          kindaCloudAvailable = false;
          res = await sb.from('bulk_list_items').upsert(stripKindaQty([op.row]), { onConflict: 'list_id,part,colour' });
        } else if (!res.error && op.row && 'kinda_qty' in op.row) kindaCloudAvailable = true;
      } else if (op.kind === 'bulkPartDelete') {
        res = await sb.from('bulk_list_items').delete().eq('list_id', op.list_id).eq('part', op.part).eq('colour', op.colour);
      } else if (op.kind === 'bulkListDelete') {
        res = await sb.from('bulk_list_items').delete().eq('list_id', op.list_id);
        if (!res.error) res = await sb.from('bulk_lists').delete().eq('id', op.list_id).eq('user_id', user.id);
      } else {
        var rows = op.kind === 'bulk' ? op.rows : [op.row];
        res = await sb.from('set_parts').upsert(rows, { onConflict: 'user_set_id,part_key' });
        if (res.error && isKindaColumnMissing(res.error)) {
          kindaCloudAvailable = false;
          res = await sb.from('set_parts').upsert(stripKindaQty(rows), { onConflict: 'user_set_id,part_key' });
        } else if (!res.error && rows[0] && 'kinda_qty' in rows[0]) kindaCloudAvailable = true;
      }
      if (res.error) {
        // A stuck kinda op must never block found-count sync (v3.65):
        // rotate it to the back and keep draining the rest this run.
        if (op.kind === 'kindaPartDelta' || op.kind === 'kindaBulkDelta') {
          box.push(box.shift());
          saveOutbox(box);
          continue;
        }
        break; // leave the rest queued; retry later
      }
      box.shift();
      saveOutbox(box);
    }
  } catch (e) {
    // Network blip etc. — queue stays intact, retry later.
  } finally {
    syncing = false;
    updateSyncStatus();
  }
}

var cloudError = null; // last cloud-save failure, shown in the status pill

function updateSyncStatus() {
  var pill = $('syncStatus');
  if (!pill) return;
  if (!user) {
    pill.textContent = 'Guest — saved on this phone only';
    return;
  }
  var pending = outbox().length;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    pill.textContent = pending
      ? 'Offline — ' + pending + ' change' + (pending === 1 ? '' : 's') + ' saved on this phone, will sync later'
      : 'Offline — saved on this phone';
  } else if (syncing || pending) {
    pill.textContent = 'Syncing… (' + pending + ' pending)';
  } else if (cloudError) {
    pill.textContent = 'Cloud save failed — will retry';
  } else {
    pill.textContent = 'Synced';
  }
}

/* ---------- Cloud: sets + merge ---------- */
async function fetchCloudSets() {
  if (!sb || !user) return [];
  // Client-side ownership filter: RLS is the real isolation (see
  // supabase/migrations/20261210_store_isolation.sql), but the read
  // must never ask for another account's rows in the first place.
  var res = await sb.from('user_sets').select('*').eq('user_id', user.id).order('created_at', { ascending: true });
  if (res.error) { console.warn('user_sets fetch failed', res.error); return null; }
  return (res.data || []).map(function (r) {
    return {
      key: r.set_num, set_num: r.set_num, set_name: r.set_name,
      total_parts: r.total_parts, total_lots: r.total_lots, user_set_id: r.id
    };
  });
}

async function createCloudSet(meta) {
  if (!user) return null;
  var res = await sb.from('user_sets')
    .upsert({ user_id: user.id, set_num: meta.set_num, set_name: meta.set_name, total_parts: meta.total_parts, total_lots: meta.total_lots }, { onConflict: 'user_id,set_num' })
    .select().single();
  if (res.error) { console.warn('user_sets save failed', res.error); cloudError = res.error.message || 'save failed'; updateSyncStatus(); return null; }
  cloudError = null;
  var ids = cloudIds();
  ids[meta.set_num] = res.data.id;
  saveCloudIds(ids);
  return res.data.id;
}

async function fetchCloudParts(userSetId) {
  var res = await sb.from('set_parts').select('part_key,qty_remaining,kinda_qty,qty_needed,part_num,color_name').eq('user_set_id', userSetId);
  if (res.error && isKindaColumnMissing(res.error)) {
    kindaCloudAvailable = false;
    res = await sb.from('set_parts').select('part_key,qty_remaining,qty_needed,part_num,color_name').eq('user_set_id', userSetId);
  } else if (!res.error) kindaCloudAvailable = true;
  if (res.error) { console.warn('set_parts fetch failed', res.error); return null; }
  return res.data || [];
}

async function uploadAllParts(userSetId, setNum, counts) {
  var inv = getInventory(setNum);
  if (!inv) return false;
  var rows = inv.items.map(function (it) { return partRow(userSetId, it, counts[it.id], setNum); });
  var res = await sb.from('set_parts').upsert(rows, { onConflict: 'user_set_id,part_key' });
  if (res.error && isKindaColumnMissing(res.error)) {
    kindaCloudAvailable = false;
    res = await sb.from('set_parts').upsert(stripKindaQty(rows), { onConflict: 'user_set_id,part_key' });
  } else if (!res.error) kindaCloudAvailable = true;
  if (res.error) { console.warn('set_parts upload failed', res.error); return false; }
  return true;
}

// Merge rule (runs once per set per session, when logged in):
// cloud already has rows for the set -> cloud counts win, adopt them.
// cloud has no rows -> push the local counts up.
async function ensureCloudSet(meta) {
  if (!sb || !user) return;
  if (mergedThisSession[meta.set_num]) return;
  // A merge may already be running in the background (openSet starts one).
  // Await that same promise instead of starting a second merge or returning
  // at once on the flag — otherwise a caller that merges on top (the old
  // progress import) can race the late cloud adopt and lose its counts.
  if (cloudMergePromises[meta.set_num]) return cloudMergePromises[meta.set_num];
  cloudMergePromises[meta.set_num] = (async function () {
    mergedThisSession[meta.set_num] = true;
    var ids = cloudIds();
    var userSetId = meta.user_set_id || ids[meta.set_num] || null;
    if (!userSetId) {
      userSetId = await createCloudSet(meta);
      if (!userSetId) return;
      meta.user_set_id = userSetId;
      await uploadAllParts(userSetId, meta.set_num, remainingBySet[meta.set_num] || loadCounts(meta.set_num));
      updateSyncStatus();
      return;
    }
    meta.user_set_id = userSetId;
    var rows = await fetchCloudParts(userSetId);
    if (rows === null) return; // fetch failed: keep local, retry next open
    if (rows.length > 0) {
      var inv = getInventory(meta.set_num);
      if (!inv) return; // inventory not loaded (its fetch failed): the
      // merge waits for the next open instead of crashing the refresh.
      var map = {};
      inv.items.forEach(function (it) { map[it.id] = it.qty; });
      var local = remainingBySet[meta.set_num] || loadCounts(meta.set_num);
      // First contact = this device never saved this set's cloud row
      // (no bf:cloudIds entry). Merge best-of-both per lot and push the
      // merged counts back up, so neither device's progress is lost.
      // Already-synced devices keep cloud-wins.
      var firstContact = !ids[meta.set_num];
      rows.forEach(function (r) {
        if (map.hasOwnProperty(r.part_key)) {
          var cloudRem = Math.max(0, r.qty_remaining);
          // v3.83 data-loss guard: never let a cloud adopt raise
          // remaining (erase finds made on this device while logged
          // out / unsynced / pre-RLS). Best-of-both always.
          map[r.part_key] = Math.min(cloudRem, (typeof local[r.part_key] === 'number' ? local[r.part_key] : cloudRem));
        }
      });
      // v162 orphan recovery: rows whose part_key is no longer in the
      // inventory (refresh changed element/variant IDs, e.g. 8961
      // baked->Rebrickable) carry Joseph's real found/kinda counts.
      // Map by normalized part+colour (variant letter stripped),
      // unique matches only; ambiguous orphans are left untouched.
      var orphanKinda = {};
      rows.forEach(function (r) {
        if (map.hasOwnProperty(r.part_key)) return;
        var op = (r.part_num || (r.part_key.split('-')[1] || '')).replace(/[a-z]+$/i, '');
        var oc = (r.color_name || '').replace(/_/g, ' ');
        var matches = inv.items.filter(function (it) {
          return (it.id.split('-')[1] || '').replace(/[a-z]+$/i, '') === op && it.colour === oc;
        });
        if (matches.length !== 1) return;
        var lot = matches[0];
        var needed = typeof r.qty_needed === 'number' ? r.qty_needed : lot.qty;
        var found = Math.max(0, needed - Math.max(0, r.qty_remaining));
        var rem = Math.max(0, lot.qty - found);
        map[lot.id] = Math.min(map[lot.id], rem);
        if (typeof r.kinda_qty === 'number' && r.kinda_qty > 0) {
          orphanKinda[lot.id] = Math.max(orphanKinda[lot.id] || 0, r.kinda_qty);
        }
      });
      if (Object.keys(orphanKinda).length) {
        var kmap2 = loadKinda(meta.set_num);
        Object.keys(orphanKinda).forEach(function (k) {
          kmap2[k] = Math.max(kmap2[k] || 0, orphanKinda[k]);
        });
        saveKinda(meta.set_num);
      }
      remainingBySet[meta.set_num] = map;
      saveCounts(meta.set_num, map);
      adoptCloudKinda(meta, rows, true);
      if (true) {
        await uploadAllParts(userSetId, meta.set_num, map);
        var ids2 = cloudIds();
        ids2[meta.set_num] = userSetId;
        saveCloudIds(ids2);
      }
    } else {
      await uploadAllParts(userSetId, meta.set_num, remainingBySet[meta.set_num] || loadCounts(meta.set_num));
      var ids3 = cloudIds();
      ids3[meta.set_num] = userSetId;
      saveCloudIds(ids3);
    }
    updateSyncStatus();
  })();
  try { await cloudMergePromises[meta.set_num]; }
  finally { delete cloudMergePromises[meta.set_num]; }
}

// After login: every set known on this device gets a cloud home, and
// the sidebar list becomes the cloud list (union with local).
async function refreshSetsFromCloud() {
  var cloud = await fetchCloudSets();
  if (cloud === null) return; // fetch failed (e.g. RLS): keep local untouched, never recreate sets
  // A deleted set's cloud row may still be out there (offline delete):
  // never let the pull resurrect it — the tombstone's retry wipes it.
  var tombs = deletedSets();
  cloud = cloud.filter(function (s) { return !tombs[s.user_set_id]; });
  var local = localSets();
  // v3.30 — the sidebar order is the user's order: start from the
  // local list (so a grip reorder survives a cloud refresh) and
  // append cloud-only sets at the end. Cloud data still wins per set
  // (it carries the account id); only the position comes from local.
  var byNum = {};
  var order = [];
  local.forEach(function (s) { byNum[s.set_num] = s; order.push(s.set_num); });
  cloud.forEach(function (s) {
    if (!byNum[s.set_num]) { byNum[s.set_num] = s; order.push(s.set_num); }
    else byNum[s.set_num] = s;
  });
  sets = order.map(function (k) {
    var m = byNum[k];
    // Cloud rows carry no picture — keep the local one when there is one.
    if (!m.set_img_url) {
      var lm = null;
      local.forEach(function (s) { if (s.set_num === k) lm = s; });
      if (lm && lm.set_img_url) m.set_img_url = lm.set_img_url;
    }
    return m;
  });
  // Create cloud rows for local-only sets (their counts upload on open).
  for (var i = 0; i < sets.length; i++) {
    var s = sets[i];
    if (!s.user_set_id) {
      var id = await createCloudSet(s);
      if (id) s.user_set_id = id;
    }
  }
  saveLocalSets(sets.map(function (s) {
    return { key: s.set_num, set_num: s.set_num, set_name: s.set_name, total_parts: s.total_parts, total_lots: s.total_lots, set_img_url: s.set_img_url || null, user_set_id: s.user_set_id || null };
  }));
  // Inventories for every set in the list, so openSet can use them.
  await loadInventoriesForSets();
  // First-contact sync for every set (merge or upload): the merge must
  // land before any 20s pull can adopt cloud counts over local progress.
  for (var i = 0; i < sets.length; i++) {
    await ensureCloudSet(sets[i]);
  }
}

/* ---------- Live sync (v3.3): other devices, no refresh ----------
 * Pulls only happen on login and set-open (ensureCloudSet) — so a tap
 * on device A would sit invisible on device B until B reloaded. Two
 * mechanisms close that gap:
 *   1. Supabase Realtime: a channel on set_parts + user_sets. Needs
 *      both tables in the `supabase_realtime` publication (migration
 *      20261115_enable_realtime.sql) — without it, the channel
 *      subscribes fine but never delivers an event (silent no-op).
 *   2. Fallback pull: every 20s (and on tab-visible / back-online)
 *      the open sets re-pull their cloud counts.
 * A pull NEVER overwrites a lot this device changed but hasn't synced
 * yet: lots with a pending outbox op keep their local value. Writes
 * are deltas applied compare-and-swap (v3.63, applyPartDelta), so
 * several hunters on one account can tap the same lot at the same
 * moment and every find counts — no last-writer-wins. Bulk-list
 * rows ride the same channel, but bulk_lists / bulk_list_items only
 * join the realtime publication with the 20261210 migration; until
 * it runs, bulk changes arrive on the 20s pull instead of instantly
 * (sets are already instant via the 20261115 migration). */
var liveChannel = null;
var pulling = {}; // set_num -> true while a pull for that set is in flight

function pendingOutboxKeys(userSetId) {
  // Lots this device changed but hasn't synced yet. A bulk op (a
  // whole-set upload, e.g. when a set is added) covers every lot, so
  // the whole pull is skipped for that set.
  var keys = {};
  var box = outbox();
  for (var i = 0; i < box.length; i++) {
    var op = box[i];
    if (op.user_set_id !== userSetId) continue;
    if (op.kind === 'bulk') return null;
    if (op.kind === 'part' && op.row && op.row.part_key) keys[op.row.part_key] = true;
    if (op.kind === 'partDelta' && op.part_key) keys[op.part_key] = true;
  }
  return keys;
}

function pendingKindaKeys(userSetId) {
  var keys = {};
  outbox().forEach(function (op) {
    if (op.user_set_id === userSetId && op.kind === 'kindaPartDelta' && op.part_key) keys[op.part_key] = true;
  });
  return keys;
}
// Adopt cloud kinda_qty into the local map. Rows without the column
// (pre-migration fallback select) leave local data untouched. The
// first successful read merges max(local, cloud) and queues the
// difference up, so placeholders recorded before the migration are
// uploaded instead of wiped; later reads are cloud-wins except lots
// with a pending kinda delta. Returns lots whose raw kinda changed.
function adoptCloudKinda(meta, rows, queueDiffs) {
  var inv = getInventory(meta.set_num);
  if (!inv || !rows.some(function (r) { return 'kinda_qty' in r; })) return [];
  var seenKey = 'bf:kindaCloudSeen:' + meta.set_num;
  var firstRead = !LS.get(seenKey, false);
  var pending = pendingKindaKeys(meta.user_set_id);
  var local = loadKinda(meta.set_num);
  var changed = [];
  rows.forEach(function (r) {
    var lot = null;
    inv.items.forEach(function (it) { if (it.id === r.part_key) lot = it; });
    if (!lot || pending[r.part_key]) return;
    var cloud = typeof r.kinda_qty === 'number' ? Math.max(0, Math.floor(r.kinda_qty)) : 0;
    var mine = local[r.part_key] || 0;
    if (mine > cloud) {
      // v3.83: local placeholders are never wiped by a lower cloud
      // value (e.g. kinda_qty newly added defaulting to 0); push the
      // difference up instead. firstRead no longer gates this.
      if (queueDiffs) {
        var copy = {}; for (var k in lot) copy[k] = lot[k]; copy.setKey = meta.set_num;
        enqueueKindaPartSync(meta, copy, mine - cloud);
      }
      return;
    }
    if (mine !== cloud) {
      if (cloud > 0) local[r.part_key] = cloud; else delete local[r.part_key];
      changed.push(lot);
    }
  });
  saveKinda(meta.set_num);
  LS.set(seenKey, true);
  return changed;
}

// Pull one set's cloud counts and adopt them (except pending lots).
// Returns true when something on screen changed. A remote event that
// lands while a pull is in flight is not dropped (v3.63): it marks
// the set dirty and the pull runs once more, so the last tap of a
// burst always lands without waiting for the 20s tick.
var pullDirty = {}; // set_num -> a remote event arrived mid-pull
async function pullRemoteCounts(meta) {
  if (!sb || !user || !meta || !meta.user_set_id) return false;
  if (pulling[meta.set_num]) { pullDirty[meta.set_num] = true; return false; }
  // Don't race the once-per-session cloud merge for the same set.
  if (cloudMergePromises[meta.set_num]) {
    try { await cloudMergePromises[meta.set_num]; } catch (e) { /* fall through */ }
  }
  pulling[meta.set_num] = true;
  try {
    var pending = pendingOutboxKeys(meta.user_set_id);
    if (pending === null) return false; // a bulk sync is queued; it lands shortly
    var rows = await fetchCloudParts(meta.user_set_id);
    if (rows === null) return false;
    // No cloud rows: the set isn't uploaded yet, or another device is
    // mid-delete. Adopting would reset every count to full — never do
    // that on an empty read (v3.63).
    if (!rows.length) return false;
    var inv = getInventory(meta.set_num);
    if (!inv) return false;
    var current = remainingBySet[meta.set_num] || loadCounts(meta.set_num);
    var map = {};
    inv.items.forEach(function (it) { map[it.id] = it.qty; });
    rows.forEach(function (r) {
      if (map.hasOwnProperty(r.part_key) && !pending[r.part_key]) {
        // v3.83 data-loss guard: a pull never raises remaining above
        // this device's value (stale/full cloud rows must not erase
        // local finds). Tradeoff: an undo on another device does not
        // propagate here until counts are corrected on this device.
        var cloudRem2 = Math.max(0, r.qty_remaining);
        map[r.part_key] = (typeof current[r.part_key] === 'number')
          ? Math.min(cloudRem2, current[r.part_key]) : cloudRem2;
      }
    });
    // Pending lots keep their local (unsynced) value — never the cloud
    // value, and never the full qty the map started with.
    Object.keys(pending).forEach(function (k) {
      if (map.hasOwnProperty(k) && typeof current[k] === 'number') map[k] = current[k];
    });
    var changedLots = [];
    inv.items.forEach(function (it) {
      if (current[it.id] !== map[it.id]) changedLots.push(it);
    });
    remainingBySet[meta.set_num] = map;
    saveCounts(meta.set_num, map);
    adoptCloudKinda(meta, rows, true).forEach(function (lot) {
      if (changedLots.indexOf(lot) < 0) changedLots.push(lot);
    });
    if (!changedLots.length) return false;
    if (selectedKeys.indexOf(meta.set_num) >= 0 && !bulkViewId) {
      // Update the changed cards in place (v3.63). A full re-render
      // per remote tap reset the scroll position and the card chunks,
      // so with several hunters nobody could stay scrolled to their
      // piece. Cards not rendered yet read fresh counts when scrolled
      // to; the one case that still needs a full render is a card the
      // filters kept out of the view entirely that now belongs in it.
      rebuildCatCounts();
      var pendingKeys = {};
      viewPending.concat(semiPending, coveredPending, bottomPending).forEach(function (it) { pendingKeys[cardKeyFor(it)] = true; });
      var seenCards = {};
      var needsFullRender = false;
      changedLots.forEach(function (it) {
        var lot = {};
        for (var k in it) lot[k] = it[k];
        lot.setKey = meta.set_num;
        var view = viewItemForCard(lot);
        var ck = cardKeyFor(view);
        if (seenCards[ck]) return;
        seenCards[ck] = true;
        if (!viewRenderedKeys[ck] && !pendingKeys[ck] && cardVisibleInView(view)) {
          needsFullRender = true;
          return;
        }
        updateOneCard(lot);
        // A card an earlier change hid (display:none) that matches the
        // filters again comes back.
        var card = document.querySelector('.card[data-key="' + CSS.escape(ck) + '"]');
        if (card && card.style.display === 'none' && cardVisibleInView(view)) card.style.display = '';
      });
      if (needsFullRender) {
        renderSetView();
      } else {
        rebuildColourSelect();
        rebuildTypeSelect();
        renderProgress();
      }
    }
    // Sidebar progress numbers, selected or not — but never rebuild
    // the sidebar under a grip-drag reorder; the next pull catches up.
    if (!dragActive) renderSets();
    return true;
  } finally {
    delete pulling[meta.set_num];
    if (pullDirty[meta.set_num]) {
      delete pullDirty[meta.set_num];
      pullRemoteCounts(meta);
    }
  }
}

// Pull every set currently on screen.
async function pullSelectedRemote() {
  if (!sb || !user) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  for (var i = 0; i < selectedKeys.length; i++) {
    var meta = findSet(selectedKeys[i]);
    if (meta) await pullRemoteCounts(meta);
  }
}

// Push what's queued, then pull what other devices changed.
async function tickSync() {
  await retryDeletedSets();
  await retryDeletedBulkLists();
  await processOutbox();
  await pullSelectedRemote();
  await pullBulkLists();
  await syncFindLater();
}

// A part row changed somewhere: re-pull that set (the event itself
// carries one row; a full re-pull is cheaper than trusting it, and it
// picks up any other rows that changed with it).
function onRemoteParts(payload) {
  var row = (payload && payload.new) || (payload && payload.old) || {};
  var userSetId = row.user_set_id;
  if (!userSetId) return;
  var meta = null;
  for (var i = 0; i < sets.length; i++) {
    if (sets[i].user_set_id === userSetId) { meta = sets[i]; break; }
  }
  if (meta) pullRemoteCounts(meta);
}

// A set was added or removed somewhere: rebuild the sidebar list.
// Coalesced (v3.63): a burst of set events runs one refresh, then
// one more if events arrived during it — never a stack of them.
var remoteSetsRefreshing = false;
var remoteSetsDirty = false;
function onRemoteSets() {
  if (remoteSetsRefreshing) { remoteSetsDirty = true; return; }
  remoteSetsRefreshing = true;
  var done = function () {
    remoteSetsRefreshing = false;
    if (remoteSetsDirty) { remoteSetsDirty = false; onRemoteSets(); }
  };
  refreshSetsFromCloud().then(function () {
    renderSets();
    if (activeSetKey && !findSet(activeSetKey)) {
      if (sets.length) openSet(sets[0].key);
      else { activeSetKey = null; showEmpty(); }
    } else if (activeSetKey && !bulkViewId) {
      renderSetView();
    }
  }).then(done, done);
}

var liveWanted = false; // true while logged in and the channel should exist
var liveRetryTimer = null;
var liveRetryDelayMs = 5000;
function subscribeLive() {
  if (!sb || !user || liveChannel) return;
  liveWanted = true;
  try {
    // The two parent tables carry user_id, so their subscriptions filter
    // to the caller's rows. The child tables have no user_id column, so
    // they stay unfiltered here — RLS (exists-policy on the parent) is
    // what keeps another account's child rows out of the live feed.
    var ch = sb.channel('bf-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'set_parts' }, onRemoteParts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_sets', filter: 'user_id=eq.' + user.id }, onRemoteSets)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bulk_list_items' }, onRemoteBulkItems)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bulk_lists', filter: 'user_id=eq.' + user.id }, onRemoteBulkLists)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'find_later', filter: 'user_id=eq.' + user.id }, onRemoteFindLater);
    liveChannel = ch;
    ch.subscribe(function (status) {
      if (liveChannel !== ch) return; // superseded, or intentionally removed
      if (status === 'SUBSCRIBED') {
        // (Re)joined: pull once to catch anything missed while the
        // socket was down — Realtime does not replay missed events.
        tickSync();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        // The socket dropped or the channel errored (v3.63): stay
        // current via the pull path and rejoin shortly, instead of
        // sitting silently stale until the next 20s tick or refresh.
        liveChannel = null;
        try { if (sb) sb.removeChannel(ch); } catch (e) { /* already gone */ }
        tickSync();
        if (liveWanted && user && !liveRetryTimer) {
          liveRetryTimer = setTimeout(function () {
            liveRetryTimer = null;
            subscribeLive();
          }, liveRetryDelayMs);
        }
      }
    });
  } catch (e) {
    liveChannel = null;
  }
}

function unsubscribeLive() {
  liveWanted = false;
  if (liveRetryTimer) { clearTimeout(liveRetryTimer); liveRetryTimer = null; }
  if (!liveChannel) return;
  var ch = liveChannel;
  liveChannel = null; // first, so the CLOSED status reads as intentional
  try { if (sb) sb.removeChannel(ch); } catch (e) { /* already gone */ }
}

/* ---------- Cloud: bulk lists (v3.43) ----------
 * Bulk lists move from phone-only storage (bf:bulkLists) to the same
 * Supabase account the sets already sync through, so one shared
 * account works across devices: sign in with the same email and
 * password on every phone (Supabase Auth keeps a separate session
 * per device — signing in on a second phone never signs the first
 * one out), and every scan, qty change or colour fix lands in
 * bulk_lists / bulk_list_items and shows up on the other phones.
 * Delivery is the same two mechanisms the sets use: a Realtime
 * channel on both tables (the migration adds them to the
 * supabase_realtime publication) plus the 20s tickSync pull, so an
 * update on one phone appears on the others without a refresh.
 * Local storage stays the offline cache: guests keep working exactly
 * as before, and a list's first login uploads it (first-time upload).
 * Merge rules mirror the sets: a local-only list is created in the
 * cloud and its parts uploaded; a cloud list is adopted wholesale,
 * except rows this device changed but hasn't synced yet (pending
 * outbox ops keep their local value). A cloud row with the same name
 * as a local list that has no cloud id yet is the same list — its
 * items merge by max qty and the merged list uploads. A deleted
 * list leaves a tombstone (bf:deletedBulkLists) so the pull can never
 * resurrect it; the wipe retries on the next sync. */
var bulkMergedThisSession = {};
var bulkMergePromises = {};

function bulkCloudIds() { return LS.get('bf:bulkCloudIds', {}); }
function saveBulkCloudIds(m) { LS.set('bf:bulkCloudIds', m); }
function deletedBulkLists() { return LS.get('bf:deletedBulkLists', {}); }
function saveDeletedBulkLists(map) { LS.set('bf:deletedBulkLists', map); }

async function fetchCloudBulkLists() {
  if (!sb || !user) return [];
  // Same ownership filter as fetchCloudSets: only this account's lists.
  var res = await sb.from('bulk_lists').select('*').eq('user_id', user.id).order('created_at', { ascending: true });
  if (res.error) { console.warn('bulk_lists fetch failed', res.error); return null; }
  return res.data || [];
}
async function createCloudBulkList(list) {
  if (!user) return null;
  var res = await sb.from('bulk_lists').insert({ user_id: user.id, name: list.name }).select().single();
  if (res.error) { console.warn('bulk_lists save failed', res.error); cloudError = res.error.message || 'save failed'; updateSyncStatus(); return null; }
  cloudError = null;
  var ids = bulkCloudIds();
  ids[list.id] = res.data.id;
  saveBulkCloudIds(ids);
  return res.data.id;
}
async function fetchCloudBulkItems(cloudListId) {
  var res = await sb.from('bulk_list_items').select('part,colour,qty,kinda_qty').eq('list_id', cloudListId);
  if (res.error && isKindaColumnMissing(res.error)) {
    kindaCloudAvailable = false;
    res = await sb.from('bulk_list_items').select('part,colour,qty').eq('list_id', cloudListId);
  } else if (!res.error) kindaCloudAvailable = true;
  if (res.error) { console.warn('bulk_list_items fetch failed', res.error); return null; }
  return res.data || [];
}
async function uploadBulkItems(cloudListId, list) {
  var rows = (list.parts || []).map(function (p) { return { list_id: cloudListId, part: p.part, colour: p.colour, qty: p.qty, kinda_qty: p.kinda || 0 }; });
  if (!rows.length) return true;
  var res = await sb.from('bulk_list_items').upsert(rows, { onConflict: 'list_id,part,colour' });
  if (res.error && isKindaColumnMissing(res.error)) {
    kindaCloudAvailable = false;
    res = await sb.from('bulk_list_items').upsert(stripKindaQty(rows), { onConflict: 'list_id,part,colour' });
  } else if (!res.error) kindaCloudAvailable = true;
  if (res.error) { console.warn('bulk_list_items upload failed', res.error); return false; }
  return true;
}
async function deleteCloudBulkList(cloudListId) {
  if (!sb || !user || !cloudListId) return false;
  try {
    var items = await sb.from('bulk_list_items').delete().eq('list_id', cloudListId);
    if (items.error) return false;
    var row = await sb.from('bulk_lists').delete().eq('id', cloudListId).eq('user_id', user.id);
    if (row.error) return false;
    return true;
  } catch (e) { return false; }
}
async function retryDeletedBulkLists() {
  if (!sb || !user) return;
  var tombs = deletedBulkLists();
  var ids = Object.keys(tombs);
  if (!ids.length) return;
  var left = {};
  for (var i = 0; i < ids.length; i++) {
    var ok = await deleteCloudBulkList(ids[i]);
    if (!ok) left[ids[i]] = tombs[ids[i]];
  }
  saveDeletedBulkLists(left);
}
// (part, colour) keys this device changed but hasn't synced yet.
function pendingBulkKeys(cloudListId) {
  var keys = {};
  var box = outbox();
  for (var i = 0; i < box.length; i++) {
    var op = box[i];
    if (op.list_id !== cloudListId) continue;
    if (op.kind === 'bulkListDelete') return null;
    if (op.kind === 'bulkPart' && op.row) keys[op.row.part + '|' + op.row.colour] = true;
    if (op.kind === 'bulkPartDelta') keys[op.part + '|' + op.colour] = true;
    if (op.kind === 'bulkPartDelete') keys[op.part + '|' + op.colour] = true;
  }
  return keys;
}
function pendingBulkKindaKeys(cloudListId) {
  var keys = {};
  outbox().forEach(function (op) {
    if (op.list_id === cloudListId && op.kind === 'kindaBulkDelta') keys[op.part + '|' + op.colour] = true;
  });
  return keys;
}
function bulkRowKey(p) { return p.part + '|' + p.colour; }
function cloudItemsToParts(rows) {
  return (rows || []).map(function (r) {
    return { part: r.part, name: '', colour: r.colour, qty: r.qty, kinda: typeof r.kinda_qty === 'number' ? Math.max(0, r.kinda_qty) : 0, img: bulkPartImg(r.part, r.colour) };
  }).filter(function (p) { return p.qty > 0 || p.kinda > 0; });
}
// Adopt cloud rows into a local list, keeping pending local rows.
// Kinda (v3.65): pre-migration rows carry no kinda_qty, so local
// placeholders are preserved; the first read with the column merges
// max(local, cloud) and queues the difference up (pre-migration
// placeholders upload instead of being wiped); later reads are
// cloud-wins except rows with a pending kinda delta.
function adoptBulkItems(list, rows, pending) {
  var local = {};
  (list.parts || []).forEach(function (p) { local[bulkRowKey(p)] = p; });
  var hasKinda = (rows || []).some(function (r) { return 'kinda_qty' in r; });
  var seenKey = 'bf:kindaBulkCloudSeen:' + list.id;
  var firstRead = hasKinda && !LS.get(seenKey, false);
  var pendingKinda = pendingBulkKindaKeys(bulkCloudIdFor(list));
  var byKey = {};
  cloudItemsToParts(rows).forEach(function (p) {
    var k = bulkRowKey(p);
    var mine = local[k];
    if (mine && mine.name) p.name = mine.name;
    if (!hasKinda) p.kinda = mine ? (mine.kinda || 0) : 0;
    else if (pendingKinda[k] && mine) p.kinda = mine.kinda || 0;
    else if (mine && (mine.kinda || 0) > p.kinda) { // v3.83: never wipe local kinda
      enqueueBulkKindaSync(list, p.part, p.colour, (mine.kinda || 0) - p.kinda, p.qty);
      p.kinda = mine.kinda || 0;
    }
    byKey[k] = p;
  });
  Object.keys(pending).forEach(function (k) { if (local[k]) byKey[k] = local[k]; });
  Object.keys(local).forEach(function (k) {
    if (!byKey[k] && !(local[k].qty > 0) && (local[k].kinda || 0) > 0) byKey[k] = local[k];
  });
  if (hasKinda) LS.set(seenKey, true);
  var next = Object.keys(byKey).map(function (k) { return byKey[k]; });
  var changed = (list.parts || []).length !== next.length;
  if (!changed) {
    var before = {};
    (list.parts || []).forEach(function (p) { before[bulkRowKey(p)] = p.qty + '|' + (p.kinda || 0); });
    next.forEach(function (p) { if (before[bulkRowKey(p)] !== p.qty + '|' + (p.kinda || 0)) changed = true; });
  }
  if (!changed) return false;
  list.parts = next;
  saveBulkLists();
  return true;
}
// Merge rule (runs once per list per session, when logged in):
// cloud already has rows for the list -> cloud counts win, adopt them.
// cloud has no rows -> push the local parts up.
async function ensureCloudBulkList(list) {
  if (!sb || !user) return;
  if (bulkMergePromises[list.id]) return bulkMergePromises[list.id];
  if (bulkMergedThisSession[list.id]) return;
  bulkMergePromises[list.id] = (async function () {
    bulkMergedThisSession[list.id] = true;
    var ids = bulkCloudIds();
    var cloudId = ids[list.id] || null;
    if (!cloudId) {
      cloudId = await createCloudBulkList(list);
      if (!cloudId) return;
      await uploadBulkItems(cloudId, list);
      updateSyncStatus();
      return;
    }
    var rows = await fetchCloudBulkItems(cloudId);
    if (rows === null) return; // fetch failed: keep local, retry next open
    if (!rows.length) {
      // No cloud rows: the list is new in the cloud (upload the local
      // parts) — an empty cloud list never wipes local parts here.
      await uploadBulkItems(cloudId, list);
      updateSyncStatus();
      return;
    }
    var pending = pendingBulkKeys(cloudId);
    if (pending === null) return; // a list-level op is queued; it lands shortly
    if (adoptBulkItems(list, rows, pending)) {
      renderBulkLists();
      if (bulkViewId === list.id) renderBulkViewPreservingScroll();
    }
  })();
  try { await bulkMergePromises[list.id]; }
  finally { delete bulkMergePromises[list.id]; }
}
// After login: every bulk list known on this device gets a cloud home,
// and the sidebar list becomes the cloud list (union with local).
async function refreshBulkListsFromCloud() {
  if (!sb || !user) return;
  var cloud = await fetchCloudBulkLists();
  if (cloud === null) return; // fetch failed: keep local untouched
  var tombs = deletedBulkLists();
  cloud = cloud.filter(function (s) { return !tombs[s.id]; });
  var ids = bulkCloudIds();
  for (var i = 0; i < cloud.length; i++) {
    var row = cloud[i];
    var localId = null;
    Object.keys(ids).forEach(function (k) { if (ids[k] === row.id) localId = k; });
    if (!localId) {
      // Same name, no cloud id yet: this device made the same list
      // before it ever synced. Merge by max qty and upload the merge.
      var sameName = null;
      bulkLists.forEach(function (l) { if (!sameName && l.name === row.name && !ids[l.id]) sameName = l; });
      if (sameName) {
        ids[sameName.id] = row.id;
        saveBulkCloudIds(ids);
        localId = sameName.id;
        var rows = await fetchCloudBulkItems(row.id);
        if (rows) {
          var merged = {};
          (sameName.parts || []).forEach(function (p) { merged[bulkRowKey(p)] = { part: p.part, name: p.name || '', colour: p.colour, qty: p.qty, kinda: p.kinda || 0, img: p.img || bulkPartImg(p.part, p.colour) }; });
          rows.forEach(function (r) {
            var k = r.part + '|' + r.colour;
            if (!merged[k]) merged[k] = { part: r.part, name: '', colour: r.colour, qty: r.qty, kinda: typeof r.kinda_qty === 'number' ? r.kinda_qty : 0, img: bulkPartImg(r.part, r.colour) };
            else {
              if (r.qty > merged[k].qty) merged[k].qty = r.qty;
              if (typeof r.kinda_qty === 'number' && r.kinda_qty > (merged[k].kinda || 0)) merged[k].kinda = r.kinda_qty;
            }
          });
          sameName.parts = Object.keys(merged).map(function (k) { return merged[k]; });
          saveBulkLists();
          await uploadBulkItems(row.id, sameName);
          bulkMergedThisSession[sameName.id] = true;
        }
      }
    }
    if (!localId) {
      var nl = { id: 'bl-' + Date.now() + '-' + Math.floor(Math.random() * 1000), name: row.name, created: Date.parse(row.created_at) || Date.now(), parts: [] };
      bulkLists.push(nl);
      ids[nl.id] = row.id;
      saveBulkCloudIds(ids);
      localId = nl.id;
    }
  }
  saveBulkLists();
  for (var j = 0; j < bulkLists.length; j++) await ensureCloudBulkList(bulkLists[j]);
  renderBulkLists();
  if (bulkViewId) renderBulkViewPreservingScroll();
  updateSyncStatus();
}
// Re-render the open bulk list without losing the scroll position
// (v3.63): a remote scan used to rebuild the view and throw the
// reader back to the top. The bulk view is unchunked, so restoring
// scrollY after the rebuild lands exactly where they were.
function renderBulkViewPreservingScroll() {
  var y = (typeof window !== 'undefined' && window.scrollY) || 0;
  renderBulkListView();
  if (y && typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, y);
}

// Pull one list's cloud items and adopt them (except pending rows).
// Same mid-pull dirty flag as the set pull (v3.63): an event during
// a pull re-pulls once instead of being dropped or interleaving.
var bulkPulling = {};
var bulkPullDirty = {};
async function pullBulkListItems(list) {
  if (!sb || !user) return false;
  var cloudId = bulkCloudIds()[list.id];
  if (!cloudId) return false;
  if (bulkPulling[list.id]) { bulkPullDirty[list.id] = true; return false; }
  bulkPulling[list.id] = true;
  try {
    var rows = await fetchCloudBulkItems(cloudId);
    if (rows === null) return false;
    // Empty cloud: before this device's first merge it means "not
    // uploaded yet" (keep local); after the merge it means another
    // device deleted every row — adopt the empty list (v3.63).
    if (!rows.length && !bulkMergedThisSession[list.id]) return false;
    var pending = pendingBulkKeys(cloudId);
    if (pending === null) return false;
    if (adoptBulkItems(list, rows, pending)) {
      renderBulkLists();
      if (bulkViewId === list.id) renderBulkViewPreservingScroll();
      return true;
    }
    return false;
  } finally {
    delete bulkPulling[list.id];
    if (bulkPullDirty[list.id]) {
      delete bulkPullDirty[list.id];
      pullBulkListItems(list);
    }
  }
}
async function pullBulkLists() {
  if (!sb || !user) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  for (var i = 0; i < bulkLists.length; i++) await pullBulkListItems(bulkLists[i]);
}
// A bulk row changed somewhere: re-pull that list (the event carries
// one row; a full re-pull is cheaper than trusting it).
function onRemoteBulkItems(payload) {
  var row = (payload && payload.new) || (payload && payload.old) || {};
  if (!row.list_id) return;
  var list = null;
  bulkLists.forEach(function (l) { if (bulkCloudIds()[l.id] === row.list_id) list = l; });
  if (list) pullBulkListItems(list);
}
// A bulk list was added or removed somewhere: rebuild the list.
// Coalesced like onRemoteSets (v3.63).
var remoteBulkRefreshing = false;
var remoteBulkDirty = false;
function onRemoteBulkLists() {
  if (remoteBulkRefreshing) { remoteBulkDirty = true; return; }
  remoteBulkRefreshing = true;
  var done = function () {
    remoteBulkRefreshing = false;
    if (remoteBulkDirty) { remoteBulkDirty = false; onRemoteBulkLists(); }
  };
  refreshBulkListsFromCloud().then(done, done);
}
// Queue one bulk-list change for the cloud. Called after the local
// save, from every bulk-list mutation. Scan/remove pass a delta
// (v3.63, compare-and-swap like set lots, so simultaneous scans of
// the same piece both count); a typed qty or a colour rename passes
// no delta and stays an absolute write — a deliberate correction,
// last writer wins.
function bulkCloudIdFor(list) { return bulkCloudIds()[list.id] || null; }
function enqueueBulkPartSync(list, part, colour, delta) {
  if (!user || !sb) return;
  var cloudId = bulkCloudIdFor(list);
  if (!cloudId) return; // no cloud row yet; the next login/open uploads the whole list
  if (delta) {
    var cur = null;
    (list.parts || []).forEach(function (x) { if (x.part === part && x.colour === colour) cur = x; });
    enqueueSync({ kind: 'bulkPartDelta', list_id: cloudId, part: part, colour: colour, delta: delta, kinda_qty: cur ? (cur.kinda || 0) : 0 });
    return;
  }
  var p = null;
  (list.parts || []).forEach(function (x) { if (x.part === part && x.colour === colour) p = x; });
  if (p) enqueueSync({ kind: 'bulkPart', list_id: cloudId, row: { list_id: cloudId, part: part, colour: colour, qty: p.qty, kinda_qty: p.kinda || 0 } });
  else enqueueSync({ kind: 'bulkPartDelete', list_id: cloudId, part: part, colour: colour });
}

function enqueueBulkKindaSync(list, part, colour, delta, qty) {
  if (!user || !sb || !delta) return;
  if (kindaCloudAvailable === false) return;
  var cloudId = bulkCloudIdFor(list);
  if (!cloudId) return;
  enqueueSync({ kind: 'kindaBulkDelta', list_id: cloudId, part: part, colour: colour, delta: delta, qty: qty || 0 });
}

/* ---------- Confirm modal ----------
 * One shared Yes/Cancel popup for destructive or wide actions (delete
 * a set, mark a set complete). Real buttons, not window.confirm, so it
 * looks like the app and works in the PWA. Built once in JS; the
 * title/message/confirm elements are kept by reference (getElementById
 * would miss them in a stub DOM, and the modal is built, not in HTML).
 * z-index sits above the instructions viewer, so it can confirm a
 * build action from inside the viewer too. */
var confirmModal = null;
var confirmTitleEl = null;
var confirmMsgEl = null;
var confirmYesEl = null;
var confirmCallback = null;
var confirmGuardUntil = 0; // overlay clicks ignored until this time (v3.43 long-press)
function ensureConfirmModal() {
  if (confirmModal) return confirmModal;
  var overlay = document.createElement('div');
  overlay.className = 'confirm-modal';
  overlay.hidden = true;
  var box = document.createElement('div');
  box.className = 'confirm-box';
  confirmTitleEl = document.createElement('h3');
  box.appendChild(confirmTitleEl);
  confirmMsgEl = document.createElement('p');
  box.appendChild(confirmMsgEl);
  var row = document.createElement('div');
  row.className = 'confirm-buttons';
  var no = document.createElement('button');
  no.type = 'button'; no.className = 'btn'; no.textContent = 'Cancel';
  no.addEventListener('click', hideConfirm);
  confirmYesEl = document.createElement('button');
  confirmYesEl.type = 'button'; confirmYesEl.className = 'btn btn-danger';
  confirmYesEl.addEventListener('click', function () {
    var cb = confirmCallback; confirmCallback = null; hideConfirm();
    if (cb) cb();
  });
  row.appendChild(no); row.appendChild(confirmYesEl);
  box.appendChild(row);
  overlay.appendChild(box);
  overlay.addEventListener('click', function (e) { if (Date.now() < confirmGuardUntil) return; if (e.target === overlay) hideConfirm(); });
  document.body.appendChild(overlay);
  confirmModal = overlay;
  return overlay;
}
function showConfirm(opts) {
  var m = ensureConfirmModal();
  confirmTitleEl.textContent = opts.title || 'Are you sure?';
  confirmMsgEl.textContent = opts.message || '';
  confirmYesEl.textContent = opts.confirmLabel || 'Yes';
  confirmYesEl.className = 'btn' + (opts.danger === false ? '' : ' btn-danger');
  confirmCallback = opts.onConfirm || null;
  m.hidden = false;
}
function hideConfirm() {
  if (confirmModal) confirmModal.hidden = true;
  confirmCallback = null;
}

/* ---------- Auth ----------
 * Multi-device: Supabase Auth issues a separate session per device
 * (each device keeps its own token in its own localStorage), so two
 * or more devices can be logged in at the same time. Nothing here
 * revokes another device: log out is local-only (signOut defaults
 * to global scope, which would kick every device — we never use it).
 * "Invalid login credentials" is Supabase's wrong-email-or-password
 * error; it is never caused by another device being logged in. */
var pwSetMode = false; // true when the Log in button sets a new password:
// entered from a password-reset link, or from Change password while logged in

// The reset link lands here as #access_token=...&type=recovery. The
// client fires PASSWORD_RECOVERY while it reads that hash — before
// init() has registered its listener — so the event alone can't be
// trusted. Spot the token in the URL at startup instead.
function isRecoveryUrl() {
  try {
    var h = (window.location && window.location.hash) || '';
    return /(^|&)type=recovery(&|$)/.test(h.replace(/^#/, ''));
  } catch (e) { return false; }
}

// Drop the #access_token=... fragment once it's been used, so a reload
// doesn't re-enter recovery mode.
function clearUrlHash() {
  try {
    if (window.history && window.history.replaceState && window.location) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch (e) { /* leaving the hash is harmless */ }
}

// After an email-link landing (signup confirm), the #access_token=...
// fragment has done its job once the session exists. Clear it so the
// URL is clean — but never on a recovery landing, where the form still
// owns the hash until the password is set, and never without a session
// (nothing landed yet).
function clearAuthHashIfLanded() {
  if (!user || isRecoveryUrl()) return;
  try {
    var h = (typeof window !== 'undefined' && window.location) ? (window.location.hash || '') : '';
    if (/access_token=/.test(h)) clearUrlHash();
  } catch (e) { /* a stale hash is cosmetic; the session is what matters */ }
}

// Show the "Set new password" form (used by both the event handler
// and the startup URL check).
function enterRecoveryMode(msg) {
  pwSetMode = true;
  $('authCard').hidden = false;
  renderAuth();
  setAuthMsg(msg || 'Choose a new password, then tap Set new password.', true);
}

function setAuthMsg(msg, ok) {
  var n = $('authMsg');
  n.textContent = msg || '';
  n.className = 'auth-msg' + (ok ? ' ok' : '');
}

// Email as typed on a phone keyboard: trim stray spaces, lowercase
// (a capital letter from autocapitalise must never fail a login).
function authEmail() { return $('authEmail').value.trim().toLowerCase(); }

function authErrorText(err) {
  var m = (err && err.message) || 'Something went wrong signing in.';
  if (/invalid login credentials/i.test(m)) {
    return 'That email and password didn\u2019t match \u2014 check for a typo, a capital letter, or a password your phone filled in for you. Signing in on a second device doesn\u2019t sign the first one out.';
  }
  return m;
}

async function doLogin() {
  if (!sb) { setAuthMsg('Log in needs a connection — try again when you are online.'); return; }
  var email = authEmail();
  var password = $('authPassword').value;
  if (!email || !password) { setAuthMsg('Enter an email and password.'); return; }
  if (pwSetMode) {
    // Came in from a password-reset email or Change password: set the new password.
    setAuthMsg('Setting your new password…', true);
    var upd = await sb.auth.updateUser({ password: password });
    if (upd.error) { setAuthMsg(authErrorText(upd.error)); return; }
    pwSetMode = false;
    clearUrlHash();
    renderAuth();
    setAuthMsg('Password updated — logged in.', true);
    return;
  }
  setAuthMsg('Logging in…', true);
  var res = await sb.auth.signInWithPassword({ email: email, password: password });
  if (res.error) setAuthMsg(authErrorText(res.error));
  else setAuthMsg('Logged in.', true);
}

async function doSignup() {
  if (!sb) { setAuthMsg('Sign up needs a connection — try again when you are online.'); return; }
  var email = authEmail();
  var password = $('authPassword').value;
  if (!email || !password) { setAuthMsg('Enter an email and password.'); return; }
  if (password.length < 6) { setAuthMsg('Password needs at least 6 characters.'); return; }
  setAuthMsg('Creating your account…', true);
  var opts = {};
  if (typeof window !== 'undefined' && window.location && window.location.href) {
    // The confirm link must come back to this app, not to the project's
    // default Site URL (v3.28: the dashboard Site URL is already the
    // app, but an explicit redirect means the link survives a future
    // dashboard change instead of landing on a dead page).
    opts.emailRedirectTo = window.location.href.split('#')[0];
  }
  var res = await sb.auth.signUp({ email: email, password: password, options: opts });
  if (res.error) { setAuthMsg(authErrorText(res.error)); return; }
  if (res.data && res.data.session) {
    setAuthMsg('Account created — logged in.', true);
  } else {
    // Email confirmation is on: no session until they confirm.
    setAuthMsg('Check your email to confirm your account, then log in.', true);
  }
}

// "Change password" (logged in): set a new password right here, no
// email involved — the bypass when the reset-email budget is spent.
function startChangePassword() {
  if (!user) return;
  $('authPassword').value = '';
  enterRecoveryMode('Choose a new password, then tap Set new password.');
}

// "Forgot password?" — emails a reset link that opens this app;
// the link fires a PASSWORD_RECOVERY event (see handleAuthChange),
// which turns the log-in button into "Set new password".
async function doForgotPassword() {
  if (!sb) { setAuthMsg('Password reset needs a connection — try again when you are online.'); return; }
  var email = authEmail();
  if (!email) { setAuthMsg('Type your email above first, then tap Forgot password?'); return; }
  setAuthMsg('Sending a reset link…', true);
  var opts = {};
  if (typeof window !== 'undefined' && window.location && window.location.href) {
    opts.redirectTo = window.location.href.split('#')[0];
  }
  var res = await sb.auth.resetPasswordForEmail(email, opts);
  if (res.error) setAuthMsg(authErrorText(res.error));
  else setAuthMsg('Reset link sent to ' + email + ' — check your email.', true);
}

function applyLoggedOutUI() {
  user = null;
  mergedThisSession = {};
  sets = localSets();
  renderAuth();
  renderSets();
  if (activeSetKey && sets.some(function (s) { return s.key === activeSetKey; })) {
    openSet(activeSetKey);
  } else {
    activeSetKey = null;
    showEmpty();
  }
  updateSyncStatus();
}

async function doLogout() {
  unsubscribeLive();
  // Local scope only: logging out on this device must NOT sign out
  // the user's other devices (the default global scope would).
  if (sb) await sb.auth.signOut({ scope: 'local' });
  applyLoggedOutUI();
}

// Stay signed in, part 2: if the app opened while offline (or the
// token refresh failed the first time), the first getSession finds
// nothing and the app looks logged out — even though the saved login
// is still in this device's storage. Re-check whenever the app comes
// back online or comes to the front, so a good connection restores
// the login without asking for the password again.
async function refreshSessionIfLoggedOut() {
  if (!sb || user) return;
  try {
    var sess = await sb.auth.getSession();
    if (sess.data && sess.data.session && sess.data.session.user) {
      user = sess.data.session.user;
      subscribeLive();
      await refreshSetsFromCloud();
      await refreshBulkListsFromCloud();
      renderAuth();
      renderSets();
      updateSyncStatus();
    }
  } catch (e) { /* still logged out; the Log in button stays */ }
}

async function handleAuthChange(event, session) {
  if (event === 'PASSWORD_RECOVERY') {
    // Opened a reset link: the log-in button becomes "Set new password".
    user = (session && session.user) ? session.user : user;
    enterRecoveryMode();
    return;
  }
  user = (session && session.user) ? session.user : null;
  viewPriceState = {}; // a fresh session retries the on-demand price fetch (v3.44)
  if (!user) {
    // Signed out on this device (or the session expired): drop the
    // live listener and show the logged-out UI.
    unsubscribeLive();
    applyLoggedOutUI();
    return;
  }
  subscribeLive();
  await refreshSetsFromCloud();
  await refreshBulkListsFromCloud();
  renderAuth();
  renderSets();
  // Keep whatever view is already open. init() restored it (same-day
  // filters + selection, or a new day's Still-needed + all sets), and a
  // sign-in / session-restore fires after init — it must not collapse
  // a combined view to one set. If init hasn't restored yet, it will
  // do so in a moment, so open nothing here either. Only open a set
  // when init is done and nothing is open.
  if (viewRestored) {
    if (!selectedKeys.length) {
      if (activeSetKey) openSet(activeSetKey);
      else if (sets.length) openSet(sets[0].key);
    } else {
      loadSelected(); // re-render with the merged cloud counts
    }
  }
  updateSyncStatus();
}

function renderAuth() {
  var card = $('authCard');
  var toggle = $('authToggleBtn');
  var logout = $('logoutBtn');
  var chip = $('userChip');
  var loginBtn = $('loginBtn');
  var signupBtn = $('signupBtn');
  var forgotBtn = $('forgotBtn');
  var changePwBtn = $('changePwBtn');
  if (pwSetMode) {
    card.hidden = false;
    toggle.hidden = true;
    logout.hidden = true;
    chip.hidden = true;
    changePwBtn.hidden = true;
    loginBtn.textContent = 'Set new password';
    signupBtn.hidden = true;
    forgotBtn.hidden = true;
    return;
  }
  loginBtn.textContent = 'Log in';
  signupBtn.hidden = false;
  forgotBtn.hidden = false;
  if (user) {
    card.hidden = true;
    toggle.hidden = true;
    logout.hidden = false;
    chip.hidden = false;
    changePwBtn.hidden = false;
    chip.textContent = user.email || 'Logged in';
  } else {
    toggle.hidden = false;
    if (sb) { toggle.textContent = 'Log in / Sign up'; toggle.disabled = false; }
    logout.hidden = true;
    chip.hidden = true;
    changePwBtn.hidden = true;
    card.hidden = !!LS.get('bf:guestDismissed', false);
  }
}

/* ---------- Sets: add / open ---------- */
function findSet(key) {
  for (var i = 0; i < sets.length; i++) if (sets[i].key === key) return sets[i];
  return null;
}

async function addSeedSet() {
  if (findSet(SEED_SET.key)) { openSet(SEED_SET.key); return; }
  var meta = {
    key: SEED_SET.key, set_num: SEED_SET.set_num, set_name: SEED_SET.set_name,
    total_parts: SEED_SET.total_parts, total_lots: SEED_SET.total_lots,
    set_img_url: SEED_SET.set_img_url, user_set_id: null
  };
  // Local record first (guest or logged in — device copy always exists).
  var local = localSets();
  local.push(meta);
  saveLocalSets(local);
  sets.push(meta);
  // Start at full qty.
  var inv = getInventory(meta.set_num);
  var map = {};
  inv.items.forEach(function (it) { map[it.id] = it.qty; });
  saveCounts(meta.set_num, map);
  if (user && sb) {
    var id = await createCloudSet(meta);
    if (id) {
      meta.user_set_id = id;
      await uploadAllParts(id, meta.set_num, map);
    }
  }
  renderSets();
  openSet(meta.key);
}

// One-time import of the 8961-1 progress from the old Muse-hosted tracker
// (snapshot above: 340 of 430 found). Merge rule: only ever ADDS found
// pieces — remaining = min(current, imported). Tapping twice is a no-op.
// Requires login: the import writes to the user's Supabase account.
/* One-time import: once the old progress is in, the import buttons go
 * away — Joseph is the only person who will ever import it. Stored on this
 * device; tapping import again is a harmless no-op that also sets the flag,
 * so an import done before this version hides the buttons on the next tap. */
// The seed buttons are Joseph's own migration path (his 8961-1 set +
// the 340 pieces from his old tracker). A brand-new account — a store
// demo, a friend — must never see copy about progress it doesn't
// have, so both buttons only show for his account; everyone else
// gets the generic first run (Add a set + "No sets yet").
var SEED_ACCOUNT_EMAIL = 'josephvand@gmail.com';
function isSeedAccount() {
  return !!(user && user.email && String(user.email).toLowerCase() === SEED_ACCOUNT_EMAIL);
}
function importDoneFlag(setNum) { return LS.get('bf:imported:' + setNum, null) === '1'; }
function markImported(setNum) { LS.set('bf:imported:' + setNum, '1'); }
function refreshImportButtons() {
  var done = importDoneFlag('8961-1');
  var wrap = $('importSeedWrap');
  if (wrap) wrap.style.display = (!isSeedAccount() || findSet('8961-1') || done) ? 'none' : '';
  var btn = $('importBtn');
  if (btn) btn.style.display = done ? 'none' : '';
}

async function importOldProgress() {
  var msg = $('importMsg');
  var side = $('addSetMsg');
  function say(t) {
    if (msg) msg.textContent = t;
    if (side) side.textContent = t;
  }
  if (!sb || !user) { say('Log in first — the import saves to your Supabase account.'); return; }
  var imported = {};
  INVENTORY_8961.items.forEach(function (it) {
    imported[it.id] = (typeof IMPORT_8961_PROGRESS[it.id] === 'number')
      ? Math.max(0, Math.min(it.qty, IMPORT_8961_PROGRESS[it.id])) : it.qty;
  });
  var meta = findSet('8961-1');
  if (!meta) {
    // No set yet: seed it already carrying the imported counts.
    meta = { key: '8961-1', set_num: '8961-1', set_name: 'Crystal Sweeper', total_parts: 430, total_lots: 138, user_set_id: null };
    var local = localSets();
    local.push(meta);
    saveLocalSets(local);
    sets.push(meta);
    saveCounts(meta.set_num, imported);
    markImported('8961-1');
    var id = await createCloudSet(meta);
    if (id) {
      meta.user_set_id = id;
      await uploadAllParts(id, meta.set_num, imported);
    }
    // If the cloud set failed, the local copy stays; it uploads on next open.
    openSet(meta.key);
    var t0 = totals();
    say('Imported your old progress — ' + t0.found + ' of ' + t0.total + ' found.');
    updateSyncStatus();
    return;
  }
  // Set exists: open it (cloud merge settles first), then merge on top.
  openSet('8961-1');
  await ensureCloudSet(meta);
  var map = remainingBySet['8961-1'];
  var added = 0;
  getInventory('8961-1').items.forEach(function (it) {
    var cur = (map[it.id] === undefined) ? it.qty : map[it.id];
    var next = Math.min(cur, imported[it.id]);
    if (next < cur) { map[it.id] = next; added += (cur - next); }
  });
  saveCounts(meta.set_num, map);
  markImported('8961-1');
  renderSetView();
  if (meta.user_set_id) enqueueBulkSync(meta);
  var t = totals();
  say(added > 0
    ? 'Imported ' + added + ' found pieces from your old tracker — now ' + t.found + ' of ' + t.total + ' found.'
    : 'Already up to date — ' + t.found + ' of ' + t.total + ' found.');
  updateSyncStatus();
}


/* ---------- Add a set by number (Rebrickable lookup) ---------- */
// The number the user typed, with "-1" assumed when no variant is given
// (mirrors the import-set function, which does the same).
function normalizeSetNumInput(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  return s.indexOf('-') >= 0 ? s : s + '-1';
}

var pendingImport = null; // { set_num, name, year, num_parts, set_img_url, inventory, lots, pieces, cached }

// The import-set function answers with { ok, cached, set, inventory, ... }
// or { ok:false, error, message }. supabase-js may put the error body in
// data or in error.context depending on the status — check both.
// The real error body from a failed function call. supabase-js puts it
// in error.context — as a plain object in tests, as a Response in the
// browser (v3.37: context.json()). Without reading it, every non-2xx
// shows only "Edge Function returned a non-2xx status code", which is
// how the MOC import's old-function 404 hid as a mystery error (v3.51).
async function readFnError(res) {
  var payload = (res && res.data) || null;
  if (payload && payload.error) return payload;
  var ctx = (res && res.error && res.error.context) || null;
  if (!ctx) return null;
  if (typeof ctx.json === 'function') {
    try { return await ctx.json(); } catch (e) { return null; }
  }
  if (ctx.error || ctx.message) return ctx;
  return null;
}

function importErrorText(res, errBody) {
  var payload = (res && res.data) || null;
  var ctx = (res && res.error && res.error.context) || null;
  var body = errBody || (res && res._fnErr) || payload || ctx;
  if (body && body.message) return body.message;
  var code = body && body.error;
  if (code === 'set_not_found') return 'Rebrickable has no set with that number — check it and try again.';
  if (code === 'bad_csv') return 'That CSV didn\'t look like a Rebrickable parts export — check the file and try again.';
  if (code === 'no_api_key') return 'The Rebrickable key is not set up yet — add it in Supabase and try again.';
  if (code === 'rate_limited') return 'Rebrickable is busy right now — wait a minute and try again.';
  if (code === 'unauthorized') return 'Log in first — adding a set saves it to your account.';
  if (res && res.error && res.error.message) return res.error.message;
  return 'Lookup failed — try again.';
}

// Structured import errors that a retry cannot fix (v3.25): a bad
// number, a set Rebrickable doesn't have, a missing key, no login, or a
// rate limit the function already waited out. Everything else — a
// thrown network error, or a gateway failure with no error body (the
// 75419-1 import died exactly like that once at the edge after ~35s
// and worked on a manual retry) — gets ONE automatic retry.
var IMPORT_NO_RETRY = { set_not_found: 1, bad_set_num: 1, bad_csv: 1, unauthorized: 1, no_api_key: 1, rate_limited: 1, minifig_incomplete: 1 };

/* Full refresh (v135): re-import every tracked set with
 * refresh:true so minifig body parts land. Progress (found/kinda)
 * keys on part+colour and is untouched. */

function idbBackupInventories(nums) {
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error('backup timeout')); }, 20000);
    var open = indexedDB.open('bulk-finder-backup', 1);
    open.onupgradeneeded = function () { open.result.createObjectStore('inv'); };
    open.onerror = function () { clearTimeout(timer); reject(open.error); };
    open.onsuccess = function () {
      var db = open.result;
      var tx = db.transaction('inv', 'readwrite');
      var store = tx.objectStore('inv');
      nums.forEach(function (n) { if (INVENTORIES[n]) store.put(INVENTORIES[n], n); });
      store.put(new Date().toISOString(), '__at');
      tx.oncomplete = function () { clearTimeout(timer); db.close(); resolve(); };
      tx.onerror = function () { clearTimeout(timer); reject(tx.error); };
    };
  });
}
async function refreshAllSets() { try { await refreshAllSetsInner(); } catch (e) { var m = $('refreshSetsMsg'); if (m) m.textContent = 'Refresh error: ' + (e && e.message || e); } }
async function refreshAllSetsInner() {
  var btn = $('refreshSetsBtn'), msg = $('refreshSetsMsg');
  if (msg) msg.textContent = 'Starting refresh…';
  if (!sb) { if (msg) msg.textContent = 'Log in first.'; return; }
  var sess = await sb.auth.getSession();
  if (!sess || !sess.data || !sess.data.session) { if (msg) msg.textContent = 'Log in first.'; return; }
  var nums = sets.map(function (x) { return x.set_num; }).filter(function (n) { return n && !/^MOC-/i.test(n); });
  // Backup snapshot before any overwrite (v140): IndexedDB, not
  // localStorage — full inventories are megabytes and stringifying
  // them into localStorage froze the phone at "Starting refresh".
  if (msg) msg.textContent = 'Backing up current inventories…';
  await new Promise(function (r) { setTimeout(r, 50); });
  try {
    await idbBackupInventories(nums);
  } catch (e) {
    if (msg) msg.textContent = 'Backup failed — refresh aborted, nothing overwritten. Screenshot this.';
    return;
  }
  if (!nums.length) { if (msg) msg.textContent = 'No sets to refresh — log in / add a set first.'; return; }
  if (btn) btn.disabled = true;
  var done = 0, failed = [], minifigLots = 0, partial = [], doneSet = {};
  try { (JSON.parse(localStorage.getItem('bf:refreshed-bl') || '[]')).forEach(function (n) { doneSet[n] = 1; }); } catch (e) {}
  for (var round = 0; round < 1; round++) {
   if (round > 0) {
     var waitUntil = Date.now() + 65000;
     while (Date.now() < waitUntil) {
       if (msg) msg.textContent = 'Rebrickable rate limit — retrying ' + failed.length + ' failed sets in ' + Math.ceil((waitUntil - Date.now()) / 1000) + 's (round ' + (round + 1) + ' of 10)…';
       await new Promise(function (r) { setTimeout(r, 1000); });
     }
     failed = [];
   }
   for (var i = 0; i < nums.length; i++) {
    if (doneSet[nums[i]]) continue;
    var started = Date.now();
    var tick = setInterval(function () {
      if (msg) msg.textContent = 'Refreshing set ' + (i + 1) + ' of ' + nums.length + ': ' + nums[i] + ' (' + Math.round((Date.now() - started) / 1000) + 's)…';
    }, 1000);
    if (msg) msg.textContent = 'Refreshing set ' + (i + 1) + ' of ' + nums.length + ': ' + nums[i] + '…';
    try {
      var res = await Promise.race([
        sb.functions.invoke('import-set', { body: { set_num: nums[i], refresh: true } }),
        new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, 90000); })
      ]);
      var data = res && res.data;
      if (data && data.ok && data.inventory && data.minifig_lots === undefined) {
        // Old import-set still deployed: it ignores refresh:true and
        // returns the cache. Counting that as refreshed would be a
        // silent false success — fail loudly instead.
        failed.push(nums[i] + ' (redeploy import-set first)');
      } else if (data && data.ok && data.inventory) {
        minifigLots += Number(data.minifig_lots || 0);
        if (data.minifig_failed) partial.push(nums[i]);
        INVENTORIES[nums[i]] = data.inventory;
        done++; doneSet[nums[i]] = 1;
        try { localStorage.setItem('bf:refreshed-bl', JSON.stringify(Object.keys(doneSet))); } catch (e) {}
      } else {
        var eb = await readFnError(res);
        failed.push(nums[i] + ' [' + ((eb && (eb.error || eb.message)) || (res && res.error && res.error.message) || 'unknown') + ']');
      }
    } catch (e) { failed.push(nums[i] + ' [' + (e && e.message || e) + ']'); }
    clearInterval(tick);
    if (msg) msg.textContent = 'Set ' + (i + 1) + ' of ' + nums.length + ' done — pausing 15s (Rebrickable limit)…' + (failed.length ? ' Failed so far: ' + failed.join(', ') : '');
    await new Promise(function (r) { setTimeout(r, 15000); });
   }
   if (!failed.length) break;
  }
  if (btn) btn.disabled = false;
  var already = nums.filter(function (n) { return doneSet[n]; }).length - done;
  if (msg) msg.textContent = 'Refreshed ' + done + ' new + ' + already + ' already done = ' + (done + already) + ' of ' + nums.length + ' sets, ' + minifigLots + ' minifig part lots added.' + (partial.length ? ' Minifig fetch failed for: ' + partial.join(', ') + ' — refresh again to retry those.' : '') + (failed.length ? ' Failed: ' + failed.join(', ') : '');
  renderSets(); renderSetView();
}
async function invokeImportSet(body, onRetry) {
  var lastRes = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    var res;
    try {
      res = await sb.functions.invoke('import-set', { body: body });
    } catch (e) {
      if (attempt === 0) { if (onRetry) onRetry(); continue; }
      throw e;
    }
    lastRes = res;
    var payload = (res && res.data) || null;
    if (payload && payload.ok) return res;
    // Read the error body once (a Response in the browser) so the retry
    // decision and the message both see the real code — a plain
    // context.error read sees nothing and the call retries pointlessly.
    var errBody = await readFnError(res);
    if (res) res._fnErr = errBody;
    var code = (payload && payload.error) || (errBody && errBody.error) || null;
    if (code && IMPORT_NO_RETRY[code]) return res;
    if (attempt === 0) { if (onRetry) onRetry(); continue; }
    return res;
  }
  return lastRes;
}

/* ---------- Custom builds: Rebrickable MOC CSV import (v3.50) ----------
 * Rebrickable's API has no MOC support (removed 2020) and their terms
 * ban scraping MOC pages, so a MOC only enters the app as its parts
 * export CSV (Part,Color,Quantity,Is Spare). The file name carries the
 * MOC number and the title slug — rebrickable_parts_moc-264975-ucs-
 * at-te-minifig-scale-w-interior.csv — so the app reads both from the
 * name and the import-set function enriches the rows into a full
 * inventory (part names, pictures, categories). The custom build is
 * stored as an ordinary user_sets row with set_num "MOC-264975", so it
 * syncs, opens and ranks in the optimizer like any other set; only the
 * sidebar section is separate. */
function isCustomBuild(s) {
  return /^MOC-/i.test((s && (s.set_num || s.key)) || '');
}

// "rebrickable_parts_moc-264975-ucs-at-te-minifig-scale-w-interior_0_6yob.csv"
// -> { set_num: "MOC-264975", name: "UCS AT TE Minifig Scale W Interior" }.
// The trailing _0_6yob is the upload suffix the app adds to saved files.
// Short words (3 letters or fewer) stay uppercase — UCS, AT-TE, W —
// which matches how MOC titles read. Null when the name has no MOC number.
function parseMocCsvFilename(filename) {
  var base = String(filename || '').replace(/\.csv$/i, '').replace(/_\d+_[A-Za-z0-9]+$/, '');
  var m = /moc-(\d+)/i.exec(base);
  if (!m) return null;
  var slug = '';
  var sm = /moc-\d+[-_](.+)$/i.exec(base);
  if (sm) slug = sm[1];
  var name = slug ? slug.split(/[-_]+/).map(function (w) {
    return w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1);
  }).join(' ') : 'MOC-' + m[1];
  return { set_num: 'MOC-' + m[1], name: name };
}

function validateMocCsv(text) {
  if (typeof text !== 'string') return false;
  var lines = text.split(/\r?\n/).filter(function (l) { return l.trim().length > 0; });
  if (lines.length < 2) return false;
  var header = lines[0].split(',').map(function (h) { return h.trim().toLowerCase(); });
  return header.indexOf('part') >= 0 && header.indexOf('color') >= 0 && header.indexOf('quantity') >= 0;
}

async function importMocCsvText(fileName, text) {
  var msg = $('addSetMsg');
  function say(t) { if (msg) msg.textContent = t; }
  if (!sb || !user) { say('Log in first — importing a CSV saves it to your account.'); return; }
  var parsed = parseMocCsvFilename(fileName);
  if (!parsed) { say('Couldn\'t find a MOC number in that file name — Rebrickable export files look like rebrickable_parts_moc-264975-....csv.'); return; }
  if (findSet(parsed.set_num)) { say('That MOC is already in your list — open it from Custom builds below.'); return; }
  if (!validateMocCsv(text)) { say('That file doesn\'t look like a Rebrickable parts export — it should start with Part,Color,Quantity,Is Spare.'); return; }
  say('Importing ' + parsed.name + '…');
  var res;
  try {
    res = await invokeImportSet({ csv: text, set_num: parsed.set_num, name: parsed.name }, function () {
      say('Still importing — that one is taking a while, trying once more…');
    });
  } catch (e) {
    say('Import failed — check your connection and try again.');
    return;
  }
  var payload = (res && res.data) || null;
  if (!payload || !payload.ok) {
    var errBody = (res && res._fnErr) || null;
    var code = (payload && payload.error) || (errBody && errBody.error) || null;
    // The old import-set answers bad_set_num or set_not_found to a MOC
    // number because it only knows set numbers — either code with a CSV
    // body means it hasn't been redeployed yet.
    if (code === 'bad_set_num' || code === 'set_not_found') { say('The import needs the updated import-set function — redeploy import-set from the Supabase dashboard, then pick the CSV again.'); return; }
    say(importErrorText(res, errBody));
    return;
  }
  pendingImport = {
    set_num: payload.set.set_num, name: payload.set.name, year: payload.set.year,
    num_parts: payload.set.num_parts, set_img_url: payload.set.set_img_url,
    inventory: payload.inventory, lots: payload.lots, pieces: payload.pieces,
    cached: !!payload.cached
  };
  await addImportedSet(true);
}

function importMocCsvFile(file) {
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function () { importMocCsvText(file.name, String(reader.result || '')); };
  reader.onerror = function () { var msg = $('addSetMsg'); if (msg) msg.textContent = 'Couldn\'t read that file — try picking it again.'; };
  reader.readAsText(file);
}

function showAddSetPreview(p) {
  var wrap = $('addSetPreview');
  if (!wrap) return;
  var img = $('addSetPreviewImg');
  if (img) img.src = p.set_img_url || '';
  var name = $('addSetPreviewName');
  if (name) name.textContent = p.set_num + ' — ' + p.name;
  var meta = $('addSetPreviewMeta');
  if (meta) meta.textContent = (p.year ? p.year + ' · ' : '') + p.lots + ' lots, ' + p.pieces + ' pieces' + (p.cached ? ' · imported before' : '');
  wrap.hidden = false;
}

function hideAddSetPreview() {
  var wrap = $('addSetPreview');
  if (wrap) wrap.hidden = true;
  pendingImport = null;
}

function showAddSetResults(results) {
  var wrap = $('addSetResults');
  if (!wrap) return;
  wrap.innerHTML = '';
  results.forEach(function (r) {
    var row = el('button', 'add-set-result');
    row.type = 'button';
    if (r.set_img_url) {
      var img = document.createElement('img');
      img.className = 'add-set-result-img';
      img.src = r.set_img_url;
      img.alt = '';
      img.addEventListener('error', function () { img.style.display = 'none'; });
      row.appendChild(img);
    }
    var text = el('div', 'add-set-result-text');
    text.appendChild(el('div', 'set-name', r.name));
    text.appendChild(el('div', 'set-num', r.set_num + (r.year ? ' · ' + r.year : '') + (r.num_parts ? ' · ' + r.num_parts + ' pieces' : '')));
    row.appendChild(text);
    row.addEventListener('click', function () {
      hideAddSetResults();
      $('setNumInput').value = r.set_num;
      lookupSet();
    });
    wrap.appendChild(row);
  });
  wrap.hidden = false;
}

function hideAddSetResults() {
  var wrap = $('addSetResults');
  if (wrap) { wrap.hidden = true; wrap.innerHTML = ''; }
}

async function lookupSet() {
  var msg = $('addSetMsg');
  function say(t) { if (msg) msg.textContent = t; }
  var raw = $('setNumInput').value.trim();
  if (!raw) { say('Type a set number or name first — e.g. 10294-1 or Crystal King.'); return; }
  if (!sb || !user) { say('Log in first — adding a set saves it to your account.'); return; }
  hideAddSetPreview();
  hideAddSetResults();
  if (!/^\d+(-\d+)?$/.test(raw)) {
    // Name search: "Crystal Sweeper", "Crystal King", ...
    say('Searching for "' + raw + '"…');
    var res2;
    try {
      res2 = await sb.functions.invoke('import-set', { body: { q: raw } });
    } catch (e) {
      say('Search failed — check your connection and try again.');
      return;
    }
    var payload2 = (res2 && res2.data) || null;
    if (!payload2 || !payload2.ok) {
      say(importErrorText(res2, await readFnError(res2)));
      return;
    }
    var results = payload2.results || [];
    if (!results.length) {
      say('No sets matched "' + raw + '" — check the spelling, or try the set number.');
      return;
    }
    showAddSetResults(results);
    say(results.length + (results.length === 1 ? ' match' : ' matches') + ' — tap one to look it up.');
    return;
  }
  var num = normalizeSetNumInput(raw);
  if (findSet(num)) { say('That set is already in your list — open it from the sidebar.'); return; }
  say('Looking up ' + num + '…');
  var res;
  try {
    // One automatic retry on a transport/gateway failure (see
    // invokeImportSet) — big sets take ~30s to fetch and the edge
    // killed the first 75419-1 attempt; the retry worked.
    res = await invokeImportSet({ set_num: num }, function () {
      say('Still looking — that one is taking a while, trying once more…');
    });
  } catch (e) {
    say('Lookup failed — check your connection and try again.');
    return;
  }
  var payload = (res && res.data) || null;
  if (!payload || !payload.ok) {
    say(importErrorText(res));
    return;
  }
  pendingImport = {
    set_num: payload.set.set_num, name: payload.set.name, year: payload.set.year,
    num_parts: payload.set.num_parts, set_img_url: payload.set.set_img_url,
    inventory: payload.inventory, lots: payload.lots, pieces: payload.pieces,
    cached: !!payload.cached
  };
  showAddSetPreview(pendingImport);
  say('Found it — tap "Add this set" to put it in your list.');
}

async function addImportedSet(open) {
  var p = pendingImport;
  if (!p) return;
  var msg = $('addSetMsg');
  function say(t) { if (msg) msg.textContent = t; }
  // Register the inventory first: loadCounts/openSet need it right away.
  INVENTORIES[p.set_num] = p.inventory;
  var meta = {
    key: p.set_num, set_num: p.set_num, set_name: p.name, year: p.year || null,
    total_parts: p.inventory.pieces, total_lots: p.inventory.lots,
    set_img_url: p.set_img_url, user_set_id: null
  };
  var local = localSets();
  local.push(meta);
  saveLocalSets(local);
  sets.push(meta);
  var map = {};
  p.inventory.items.forEach(function (it) { map[it.id] = it.qty; });
  saveCounts(p.set_num, map);
  var cloudSaved = true;
  if (user && sb) {
    var id = await createCloudSet(meta);
    if (id) {
      meta.user_set_id = id;
      cloudSaved = await uploadAllParts(id, p.set_num, map);
    } else {
      cloudSaved = false;
    }
    // If the cloud save failed, the local copy stays; it uploads on next open.
  }
  hideAddSetPreview();
  $('setNumInput').value = '';
  renderSets();
  // Suggestions import in the background (v3.36): the set joins My
  // sets without yanking the view away from the optimizer. The Add
  // Set button passes the click event, which is not false, so it
  // still opens the set as before.
  if (open !== false) openSet(meta.key);
  say(cloudSaved
    ? 'Added ' + p.set_num + ' — ' + p.inventory.lots + ' lots, ' + p.inventory.pieces + ' pieces. All lots start at full count.'
    : 'Added ' + p.set_num + ' on this device, but the cloud save failed — it is not on your other devices yet. Reopen the set to retry.');
  updateSyncStatus();
}


// The sets the combined view shows. Saved on this device.
function loadSelectedKeys() { return LS.get('bf:selectedSets', null); }
function saveSelectedKeys() { LS.set('bf:selectedSets', selectedKeys); }

// Rebuild the combined view from selectedKeys: per-set counts + items
// tagged with their set (copies — the shared inventory is never mutated).
// ---------- tiers for imported sets (v3.18) ----------
// 8961-1 carries hand-audited tiers (his v2.1 audit). Every set that
// arrives through the import function stores tier 2 on every lot —
// there is no bulk-likelihood data for a new set — so on its own the
// three-tier system vanished for 8960-1/8962-1: one big Tier 2 list,
// no Tier 1, no Tier 3. These rules re-tier those sets at load time,
// fitted against his 8961-1 audit (86% of its 138 lots agree; the
// only tier-3 misses are two one-off parts, 64713 and 2634, that no
// category rule catches). Tier 3 = the parts that are rare by
// identity: the crystal/rock-monster parts, minifig heads, torsos and
// legs, the part numbers he already called tier 3 in the audit (they
// stay tier 3 in any set), stickers, constraction parts, and the
// one-off categories that never show up in bulk. Tier 1 = the plain
// bulk-bin workhorses. Everything else stays Tier 2. A set is only
// re-tiered when it has no real tiers at all (every lot tier 2);
// 8961-1's hand tiers are never touched.
var TIER3_PARTS = {
  '64786': 1, '64881': 1, '64882': 1, '76382': 1, '85107': 1,
  '32018': 1, '64450': 1, '3837': 1, '73587': 1, '30300': 1,
  '48169': 1, '48171': 1, '41669': 1
};
var TIER3_CATS = { 'Stickers': 1, 'Transportation - Land': 1 };
var TIER1_CATS = {
  'Bricks': 1, 'Plates': 1, 'Sloped Bricks': 1, 'Small pieces': 1,
  'Technic Pins / Bushes': 1, 'Technic Axles': 1
};
var TIER1_COLOURS = {
  'Black': 1, 'White': 1, 'Dark Grey': 1, 'Light Grey': 1, 'Red': 1,
  'Blue': 1, 'Yellow': 1, 'Tan': 1, 'Orange': 1, 'Lime Green': 1, '': 1
};
function deriveTier(item) {
  var pn = partNumOf(item);
  if (TIER3_PARTS[pn]) return 3;
  var cat = item.cat || '';
  if (cat.indexOf('Bionicle') === 0) return 3;
  if (TIER3_CATS[cat]) return 3;
  if (TIER1_CATS[cat] && TIER1_COLOURS[item.colour || '']) return 1;
  return 2;
}
function inventoryHasRealTiers(inv) {
  if (!inv || !inv.items || !inv.items.length) return false;
  return inv.items.some(function (it) { return it.tier === 1 || it.tier === 3; });
}

function loadSelected() {
  items = [];
  remainingBySet = {};
  selectedKeys.forEach(function (key) {
    var inv = getInventory(key);
    if (!inv) return;
    remainingBySet[key] = loadCounts(key);
    var reTier = !inventoryHasRealTiers(inv);
    inv.items.forEach(function (it) {
      var copy = {};
      for (var k in it) copy[k] = it[k];
      copy.setKey = key;
      if (reTier) copy.tier = deriveTier(it);
      items.push(copy);
    });
  });
  rebuildCatCounts();
  $('emptyState').hidden = items.length > 0;
  $('progressWrap').hidden = items.length === 0;
  renderSets();
  renderSetView();
  renderSetPicker();
  // A selected set with no inventory yet renders empty below; fetch
  // it on demand and re-render when it lands (v3.38).
  ensureInventories(selectedKeys, function () { loadSelected(); });
}

/* ---------- Mobile drawer: the sidebar slides out from the left ----------
 * Desktop: the hamburger is hidden and the sidebar is always visible.
 * Phone: the hamburger in the header opens it; picking a set, tapping
 * the backdrop, or Escape closes it. */
function setDrawer(open) {
  document.body.classList.toggle('drawer-open', open);
  $('menuBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
}
function toggleDrawer() { setDrawer(!document.body.classList.contains('drawer-open')); }
function closeDrawer() { setDrawer(false); }

/* ---------- Swipe in from the left edge (v3.30): phone ----------
 * On a phone the sidebar is a drawer; a swipe starting within 32px
 * of the left edge and moving right opens it, and a left swipe while
 * it is open closes it. Vertical movement is a scroll, not a swipe,
 * so the set list still scrolls. Skipped while the instructions
 * viewer or the 3D lightbox is open (they sit on top of the drawer),
 * and while a set box is being grip-dragged. Works from the
 * installed home-screen icon; in a browser tab the system back-swipe
 * may claim the gesture first. */
var swipeStartX = null, swipeStartY = null;
function swipeModalOpen() {
  if (typeof document.querySelector !== 'function') return false;
  return !!document.querySelector('.instr-viewer:not([hidden]), #lightbox:not([hidden])');
}
function drawerSwipeStart(x, y) { swipeStartX = x; swipeStartY = y; }
function drawerSwipeMove(x, y) {
  if (swipeStartX === null) return;
  if (dragActive) return; // a set reorder owns the gesture
  var dx = x - swipeStartX, dy = y - swipeStartY;
  if (Math.abs(dy) > Math.abs(dx)) return; // scrolling, not swiping
  var open = document.body.classList.contains('drawer-open');
  if (!open && swipeStartX <= 32 && dx > 48 && !swipeModalOpen()) {
    setDrawer(true);
    swipeStartX = null;
  } else if (open && dx < -48) {
    setDrawer(false);
    swipeStartX = null;
  }
}
function drawerSwipeEnd() { swipeStartX = null; swipeStartY = null; }

/* ---------- Drag-handle reorder for My sets (v3.33) ----------
 * The 400ms long-press (v3.30) is gone: it fired while scrolling and
 * fought the drawer swipe. Each row now has a ⋮⋮ grip at its left
 * edge; a press on the grip lifts the row at once, drag it up or down
 * and release to drop it there. A tap on the grip does nothing (the
 * row's click is swallowed); a tap anywhere else on the row still
 * opens the set. The order is the ranking: it decides which set is
 * "first" at startup and the order in the combined view. The order
 * lives in the local sets list, so it is per-device (cloud rows carry
 * no order). */
var dragKey = null, dragLi = null, dragActive = false;
var suppressNextRowClick = false;
function beginSetDrag(s, li) {
  dragKey = s.key;
  dragLi = li;
  dragActive = true;
  li.classList.add('dragging');
  if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10);
}
function dragMoveTo(clientY) {
  if (!dragActive || !dragKey) return;
  var list = $('setList');
  var rows = list.children;
  // Find the dragged row FIRST. The scan for the drop spot below
  // breaks as soon as it finds a row above the dragged one, so a
  // single loop never reaches the dragged row on an upward move and
  // the `!dragged` guard bails — up never moved, down always did.
  // (v3.52 audit: Joseph — down worked, up didn't.)
  var dragged = null;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].dataset && rows[i].dataset.key === dragKey) { dragged = rows[i]; break; }
  }
  if (!dragged) return;
  var before = null;
  for (var j = 0; j < rows.length; j++) {
    var row = rows[j];
    if (row === dragged) continue;
    var r = row.getBoundingClientRect();
    if (clientY < r.top + r.height / 2) { before = row; break; }
  }
  if (before === dragged.nextSibling) return; // already in that spot
  if (before === null && dragged === rows[rows.length - 1]) return;
  if (before) list.insertBefore(dragged, before);
  else list.appendChild(dragged);
}
function endSetDrag() {
  if (!dragActive) return;
  dragActive = false;
  if (dragLi) dragLi.classList.remove('dragging');
  suppressNextRowClick = true;
  setTimeout(function () { suppressNextRowClick = false; }, 350);
  // Commit: read the row order from the sidebar and reorder `sets`
  // to match, then save. Cloud refresh keeps this order (v3.30).
  // Custom builds live in their own list below My sets (v3.50), so the
  // order is read from both lists — a My-sets-only read is shorter
  // than `sets` once a custom build exists and would never commit.
  var list = $('setList');
  var customList = $('customBuildList');
  var order = [];
  [list, customList].forEach(function (el) {
    if (!el) return;
    for (var i = 0; i < el.children.length; i++) {
      var k = el.children[i].dataset && el.children[i].dataset.key;
      if (k) order.push(k);
    }
  });
  if (order.length === sets.length) {
    sets.sort(function (a, b) { return order.indexOf(a.key) - order.indexOf(b.key); });
    saveLocalSets(sets.map(function (s) {
      return { key: s.set_num, set_num: s.set_num, set_name: s.set_name, year: s.year || null, total_parts: s.total_parts, total_lots: s.total_lots, set_img_url: s.set_img_url || null, user_set_id: s.user_set_id || null };
    }));
    renderSets();
  }
  dragKey = null;
  dragLi = null;
}

// Pick exactly these sets (at least one) and show them together.
function setSelected(keys) {
  var valid = keys.filter(function (k) { return findSet(k); });
  if (!valid.length) return;
  bulkViewId = null; // leaving a bulk list view for the set view
  selectedKeys = valid;
  saveSelectedKeys();
  saveViewState();
  loadSelected();
}

// Picker toggle for one set. The last selected set stays checked —
// the view always shows at least one set.
function toggleSet(key) {
  var i = selectedKeys.indexOf(key);
  if (i >= 0) {
    if (selectedKeys.length === 1) return;
    selectedKeys.splice(i, 1);
  } else {
    selectedKeys.push(key);
  }
  saveSelectedKeys();
  saveViewState();
  loadSelected();
}

// The "Select all" box: check -> every set; uncheck -> just the first set.
function selectAllSets(select) {
  if (select) {
    selectedKeys = sets.map(function (s) { return s.key; });
  } else {
    selectedKeys = [sets.length ? sets[0].key : activeSetKey].filter(Boolean);
  }
  saveSelectedKeys();
  saveViewState();
  loadSelected();
}

// Sidebar click: show just this set. The picker can add more sets on top.
function openSet(key) {
  var meta = findSet(key);
  if (!meta) return;
  closeDrawer();
  activeSetKey = key;
  LS.set('bf:activeSet', key);
  setSelected([key]);
  var im = $('importMsg'); if (im) im.textContent = '';
  if (user && sb) {
    // Cloud merge in the background; re-render if it changed counts.
    ensureCloudSet(meta).then(function () { renderSetView(); updateSyncStatus(); });
  }
  updateSyncStatus();
  start3DPreload(key);
}

function showEmpty() {
  $('progressWrap').hidden = true;
  $('setView').innerHTML = '';
  $('emptyState').hidden = false;
}

/* ---------- Set view: grid, filters, counters ---------- */
function setTitle() {
  if (selectedKeys.length === 1) {
    var meta = findSet(selectedKeys[0]);
    return meta ? meta.set_num + ' — ' + meta.set_name : '';
  }
  return selectedKeys.length + ' sets — ' + selectedKeys.join(', ');
}

function totals() {
  var found = 0, done = 0;
  items.forEach(function (it) {
    var rem = remOf(it);
    found += (it.qty - rem);
    if (rem === 0) done++;
  });
  return { found: found, total: items.reduce(function (a, it) { return a + it.qty; }, 0), done: done, lots: items.length };
}

function statusMatches(item) {
  var rem = remOf(item);
  if (statusFilter === 'needed' && rem === 0) return false;
  if (statusFilter === 'done' && rem !== 0) return false;
  return true;
}

function cardMatches(item) {
  if (!statusMatches(item)) return false;
  if (colourFilter !== 'all' && familyOf(item) !== colourFilter) return false;
  if (typeFilter !== 'all' && sectionsOf(item).indexOf(typeFilter) < 0) return false;
  return true;
}

// v3.71 audit: Find later bypassed EVERY filter, so a done piece
// parked there (green outline) still showed under "Still needed",
// and every set-aside piece showed whatever colour was picked.
// Find later now obeys ALL active filters (status, colour, type)
// exactly like the main list — Joseph: press Lime Green and Find
// later shows only lime green. (There is no card search filter in
// this view.) One visibility predicate for partitioning, taps,
// pending queues, and remote updates.
function cardVisibleInView(item) {
  return cardMatches(item);
}

function rebuildColourSelect() {
  var sel = $('colourSelect');
  if (!sel) return;
  var current = colourFilter || 'all'; // the filter variable is the source of truth
  // Remaining pieces per family (trans variants folded into base colours;
  // lots that used to be "any colour" count under their pictured colour).
  var famLeft = {};
  var famExists = {};
  // The dropdown counts what the cards show: in a multi-set view the
  // merged pieces, so a colour's number matches its one card.
  viewList().forEach(function (it) {
    // v3.67 audit: counts follow the status filter — counting only
    // remaining made every colour vanish (and the filter reset) in
    // the Done view, where remaining is 0 by definition.
    var rem = remOf(it);
    var n = statusFilter === 'done' ? it.qty - rem : statusFilter === 'all' ? it.qty : rem;
    var fam = familyOf(it);
    famLeft[fam] = (famLeft[fam] || 0) + n;
    if (it.qty > 0) famExists[fam] = true;
  });
  // A colour with nothing left to find gets no entry at all.
  var fams = Object.keys(famLeft).filter(function (f) { return famLeft[f] > 0; }).sort(function (a, b) {
    if (famLeft[b] !== famLeft[a]) return famLeft[b] - famLeft[a];
    return a < b ? -1 : 1;
  });
  sel.innerHTML = '';
  var optAll = el('option', null, 'All colours');
  optAll.value = 'all';
  sel.appendChild(optAll);
  fams.forEach(function (fam) {
    var o = el('option', null, fam + ' · ' + famLeft[fam] + (statusFilter === 'done' ? ' done' : ' left'));
    o.value = fam;
    sel.appendChild(o);
  });
  // Keep the previous selection while the colour exists in this
  // view at all — a deliberate filter with 0 matching pieces right
  // now (Done view, or all of that colour found) is not stale.
  // Only a colour absent from the selected sets resets to All.
  if (current !== 'all' && famExists[current] && fams.indexOf(current) < 0) {
    var oKeep = el('option', null, current + ' · 0 ' + (statusFilter === 'done' ? 'done' : 'left'));
    oKeep.value = current;
    sel.appendChild(oKeep);
  }
  sel.value = (current === 'all' || famExists[current]) ? current : 'all';
  colourFilter = sel.value;
}

function rebuildTypeSelect() {
  var sel = $('typeSelect');
  if (!sel) return;
  var current = typeFilter || 'all'; // the filter variable is the source of truth
  rebuildCatCounts(); // the fold follows what is left, so refresh it here too
  // Remaining pieces per displayed category — small raw categories fold
  // into Miscellaneous (see displayCat), from the lots actually here.
  var catLeft = {};
  var catExists = {};
  viewList().forEach(function (it) {
    var rem = remOf(it);
    var n = statusFilter === 'done' ? it.qty - rem : statusFilter === 'all' ? it.qty : rem;
    sectionsOf(it).forEach(function (c) {
      catLeft[c] = (catLeft[c] || 0) + n;
      if (it.qty > 0) catExists[c] = true;
    });
  });
  // A category with nothing left to find gets no entry at all.
  var cats = Object.keys(catLeft).filter(function (c) { return catLeft[c] > 0; }).sort(function (a, b) {
    if (catLeft[b] !== catLeft[a]) return catLeft[b] - catLeft[a];
    return a < b ? -1 : 1;
  });
  sel.innerHTML = '';
  var optAll = el('option', null, 'All types');
  optAll.value = 'all';
  sel.appendChild(optAll);
  cats.forEach(function (c) {
    var o = el('option', null, c + ' \u00b7 ' + catLeft[c] + (statusFilter === 'done' ? ' done' : ' left'));
    o.value = c;
    sel.appendChild(o);
  });
  if (current !== 'all' && catExists[current] && cats.indexOf(current) < 0) {
    var oKeep = el('option', null, current + ' \u00b7 0 ' + (statusFilter === 'done' ? 'done' : 'left'));
    oKeep.value = current;
    sel.appendChild(oKeep);
  }
  sel.value = (current === 'all' || catExists[current]) ? current : 'all';
  typeFilter = sel.value;
}

function renderProgress() {
  var t = totals();
  $('progressFound').textContent = t.found + '/' + t.total + '   ' + (t.total - t.found) + ' left';
  $('progressLots').textContent = t.done + ' of ' + t.lots + ' lots done';
  $('progressFill').style.width = (t.total ? Math.round(100 * t.found / t.total) : 0) + '%';
}

/* ---------- Batched card rendering (v3.30) ----------
 * The All view used to build every card — and every image — up front,
 * which is why it crawled once the sets passed ~36,000 pieces. Cards
 * now render in batches of CARD_CHUNK as the user scrolls: the first
 * batch shows at once, and the next batch loads when the "Show more"
 * marker scrolls into view (or when its button is tapped). Images
 * already carry loading="lazy", so only on-screen cards fetch photos. */
var CARD_CHUNK = 120;
var viewPending = [];    // ordered items not yet rendered in this view
var semiPending = [];    // semi-covered by kinda, own section (v3.67)
var coveredPending = []; // covered by kinda, own section (v3.67)
var bottomPending = [];  // bottomed items not yet rendered, Find later
var minifigPending = []; // minifig parts, very bottom section (v4.04)
var minifigGrid = null;
var viewRenderedKeys = {}; // card keys already in the DOM this view (v3.63 remote updates)
var viewMainGrid = null; // the one card-grid for the main list, this view
var semiGrid = null;     // semi-covered-by-kinda grid (v3.67)
var coveredGrid = null;  // covered-by-kinda grid (v3.67)
var findLaterGrid = null; // the Find later grid, created on first bottom card
var sectionBanners = {}; // section key -> banner element, for insert order
var sectionNotes = {}; // section key -> hint note under its banner
var viewSentinel = null; // the "Show more" footer, kept last in the view
var viewMoreBtn = null;
var viewObserver = null; // IntersectionObserver auto-loading next batches

/* ---------- Sorting + Find later (v3.43) ----------
 * The three-tier sort is gone from the main view: one flat list in
 * the order the Sorting dropdown picks. Volume is a stud-area proxy
 * parsed from the lot's dim string ("2 × 4 studs" -> 8, "12 studs
 * long" -> 12, "5½ studs long" -> 5.5, "1 stud" / "minifig" -> 1).
 * When the dim carries no size — most Technic pins, bars, gears,
 * propellers and turntables — the part NAME is parsed instead
 * ("5 Diameter" -> 5, "56 Tooth" -> 7, "Bar 4L" -> 4,
 * "Technic Pin 1/2" -> 0.5), so a big part with no dim no longer
 * sorts as size 1 ahead of the 1-stud pieces (v3.46: a 5-diameter
 * propeller and the 56-tooth turntables were doing exactly that).
 * A millimetre diameter in the dim ("Ø62 mm" -> 7.75) reads the
 * same way — one stud is 8 mm.
 * Equal-area pieces then order by footprint shape — longest side,
 * then shortest (v3.64): a 3×2 and a 6×1 are both area 6, but the
 * old scalar-only key tied them and fell back to part number, so
 * the 6×1 landed between two 3×2 cards in Joseph's screenshot.
 * The size key is the tuple [area, longest, shortest], so every
 * 2×3/3×2 groups together ahead of the 6×1, and largest-to-
 * smallest is the exact reverse of smallest-to-largest.
 * Price sorts read the BrickOwl price cache (bf:prices) per piece,
 * and a piece with no cached price sorts last in both price
 * directions, so an unpriced piece never outranks a priced one.
 * Need sorts read remOf (pieces still to find, per lot) — "Need most
 * to least" puts the biggest remaining lots first, so the pieces he
 * still needs most of sit at the top of whatever sets are selected;
 * "Need least to most" is the reverse, and a fully found lot sinks
 * to the bottom in needDesc. Ties fall back to volume, then part
 * key, like the price sorts.
 * Find later: holding a card asks "Bottom?" and parks the piece in
 * a Find later section at the bottom of the list. Bottomed pieces
 * obey every active filter (status, colour, type) exactly like
 * the main list (v3.71 — they used to bypass all of them), and
 * the section heading hides when nothing in it matches. Ordered
 * among themselves by the active sort. State is the part key
 * (partNum|colour), so a piece stays bottomed across sets and
 * sessions; synced via public.find_later since v4.02. */
var VIEW_SORTS = ['volAsc', 'volDesc', 'needDesc', 'needAsc', 'groupAsc', 'priceAsc', 'priceDesc'];
function loadViewSort() {
  var v = LS.get('bf:viewSort', 'volAsc');
  return VIEW_SORTS.indexOf(v) >= 0 ? v : 'volAsc';
}
function saveViewSort() { LS.set('bf:viewSort', viewSort); }
function fracNum(s) {
  var f = { '½': 0.5, '¼': 0.25, '¾': 0.75 };
  var m = String(s).match(/^(\d+)([½¼¾])?$/);
  if (!m) return NaN;
  return parseInt(m[1], 10) + (m[2] ? f[m[2]] : 0);
}
// Size key from a dim string or a part name, in the order the
// patterns are tried: stud rectangle ("2 × 4" -> [8, 4, 2]),
// diameter ("5 Diameter" -> [5, 5, 5]), millimetre diameter
// ("Ø62 mm" -> [7.75, 7.75, 7.75] — one stud is 8 mm), gear teeth
// ("56 Tooth" -> [7, 7, 7] — a LEGO gear tooth is about an eighth
// of a stud, so teeth / 8 is its diameter in studs), length
// ("12 studs long" -> [12, 12, 1]), stud-length ("Bar 4L" ->
// [4, 4, 1]), stud count ("with 4 Studs" -> [4, 4, 1]), slash
// fraction ("1/2" -> [0.5, 0.5, 0.5]). The tuple is [area proxy,
// longest side, shortest side]: area first keeps the established
// smallest-to-largest order, and the sides break equal-area ties
// by footprint shape (v3.64) instead of by part number, which put
// a 6×1 between two 3×2 cards. Rectangle sides are normalised, so
// 2×3 and 3×2 are the same footprint and group together. Anything
// with no size pattern is [1, 1, 1] — the right size for a 1-stud
// piece and a minifig bit, and the reason a size stated only in the
// name has to be read from the name: deriveDim only writes "N × M"
// and "Axle N" dims, so the rest arrive with an empty dim.
function sizeKeyFromText(s) {
  var t = String(s || '');
  var m = t.match(/(\d+[½¼¾]?)\s*[×x]\s*(\d+[½¼¾]?)/);
  if (m) { var a = fracNum(m[1]), b = fracNum(m[2]); if (!isNaN(a) && !isNaN(b)) return [a * b, Math.max(a, b), Math.min(a, b)]; }
  var d = t.match(/(\d+[½¼¾]?)\s*Diameter/i);
  if (d) { var dn = fracNum(d[1]); if (!isNaN(dn)) return [dn * dn * 0.785, dn, dn]; } // v4.03 audit: round footprint area, not diameter
  var mm = t.match(/Ø\s*(\d+[½¼¾]?)\s*mm/i);
  if (mm) { var mn = fracNum(mm[1]) / 8; if (!isNaN(mn)) return [mn * mn * 0.785, mn, mn]; }
  var g = t.match(/(\d+)\s*Tooth/i);
  if (g) { var tn = parseInt(g[1], 10) / 8; if (isFinite(tn)) return [tn * tn * 0.785, tn, tn]; }
  var l = t.match(/(\d+[½¼¾]?)\s*studs?\s+long/i);
  if (l) { var n = fracNum(l[1]); if (!isNaN(n)) return [n, n, Math.min(1, n)]; }
  var bl = t.match(/(\d+[½¼¾]?)\s*L\b/);
  if (bl) { var bn = fracNum(bl[1]); if (!isNaN(bn)) return [bn, bn, Math.min(1, bn)]; }
  var sc = t.match(/(\d+[½¼¾]?)\s*Studs\b/i);
  if (sc) { var sn = fracNum(sc[1]); if (!isNaN(sn)) return [sn, sn, Math.min(1, sn)]; }
  var f = t.match(/(\d+)\s*\/\s*(\d+)/);
  if (f) { var fn = parseInt(f[1], 10), fd = parseInt(f[2], 10); if (fd > 0) return [fn / fd, fn / fd, fn / fd]; }
  if (/sticker/i.test(t)) return [48, 8, 6]; // v4.03: sheet is big, was sorting as 1-stud
  if (/^minifig$/i.test(t.trim())) return [4, 2, 2];
  if (/minifig (torso|head|legs)/i.test(t)) return [2, 2, 1];
  return [1, 1, 1];
}
function sizeFromText(s) { return sizeKeyFromText(s)[0]; }
function lotVolume(dim) { return sizeFromText(dim); }
// A stored dim of "" parses to the 1 fallback, which is also a real
// size for 1-stud pieces — so only fall back to the name when the
// dim carries no size pattern at all.
function cardSizeKey(item) {
  if (!item) return [1, 1, 1];
  if (item.dim) return sizeKeyFromText(item.dim);
  return sizeKeyFromText(item.name);
}
function cardVolume(item) { return cardSizeKey(item)[0]; }
// Lexicographic size-tuple comparison: area, then longest side,
// then shortest. Callers add the part-key tie-break, which makes
// the size order a deterministic total order.
function compareCardSize(a, b) {
  var ka = cardSizeKey(a), kb = cardSizeKey(b);
  for (var i = 0; i < 3; i++) { if (ka[i] !== kb[i]) return ka[i] - kb[i]; }
  return 0;
}
// Cheapest cached BrickOwl price for one piece, or undefined when the
// piece has never been priced (a stale cache entry still counts — the
// sort is advisory, and the price modal handles freshness).
function cardUnitPrice(item) {
  var bl = brickLinkColourId(item);
  if (bl === undefined) return undefined;
  var c = loadPriceCache()[priceCacheKey(partNumOf(item), bl, false)];
  return (c && typeof c.usd === 'number' && c.usd > 0) ? c.usd : undefined;
}
var noPhotoIds = {};
try { (JSON.parse(localStorage.getItem('bf:nophoto') || '[]')).forEach(function (k) { noPhotoIds[k] = 1; }); } catch (e) {}
function markNoPhoto(item) {
  var k = partKeyOf(item);
  if (noPhotoIds[k]) return;
  if (typeof item !== 'undefined' && item && photoOverride(item)) return;
  noPhotoIds[k] = 1;
  try { localStorage.setItem('bf:nophoto', JSON.stringify(Object.keys(noPhotoIds))); } catch (e) {}
}
function sortViewList(list) {
  var arr = list.slice();
  var byKey = function (a, b) { var ka = partKeyOf(a), kb = partKeyOf(b); return ka < kb ? -1 : ka > kb ? 1 : 0; };
  // Size tuple first (area, longest side, shortest side — v3.64),
  // part key only as the final deterministic tie-break.
  var bySize = function (a, b) { var d = compareCardSize(a, b); return d !== 0 ? d : byKey(a, b); };
  if (viewSort === 'groupAsc') {
    // Group like parts (v3.44, reworked v3.53): one run per piece type
    // (the display category the type filter uses), smallest to largest
    // inside each run, and the runs themselves smallest to largest by
    // the pieces they hold — the group's AVERAGE piece volume, not its
    // smallest piece. The old smallest-piece key made the order
    // alphabetical in practice: in a merged view nearly every type
    // holds a 1×1 piece, so the runs tied at volume 1 and fell back
    // to the type name, and the small Technic pieces (Small pieces)
    // sat near the bottom instead of the top of the page. Ties on the
    // average fall back to the smallest piece, then the type name.
    var gstat = {};
    arr.forEach(function (it) {
      var c = displayCat(it), v = cardVolume(it);
      var g = gstat[c] || (gstat[c] = { sum: 0, n: 0, min: Infinity });
      g.sum += v; g.n++;
      if (v < g.min) g.min = v;
    });
    arr.sort(function (a, b) {
      var ca = displayCat(a), cb = displayCat(b);
      if (ca !== cb) {
        var ga = gstat[ca], gb = gstat[cb];
        var ad = (ga.sum / ga.n) - (gb.sum / gb.n);
        if (ad !== 0) return ad;
        var gd = ga.min - gb.min;
        if (gd !== 0) return gd;
        return ca < cb ? -1 : 1;
      }
      return bySize(a, b);
    });
    return arr.filter(function (x) { return !(noPhotoIds[partKeyOf(x)] && !photoOverride(x)); }).concat(arr.filter(function (x) { return (noPhotoIds[partKeyOf(x)] && !photoOverride(x)); }));
  }
  if (viewSort === 'needDesc' || viewSort === 'needAsc') {
    // Need sorts (v3.52): order by the pieces still to find — the
    // count the card already shows as "left", summed across sets in
    // a merged view. Ties fall back to smallest first, then the key.
    arr.sort(function (a, b) {
      var na = remOf(a), nb = remOf(b);
      var d = viewSort === 'needDesc' ? nb - na : na - nb;
      if (d !== 0) return d;
      return bySize(a, b);
    });
    return arr.filter(function (x) { return !(noPhotoIds[partKeyOf(x)] && !photoOverride(x)); }).concat(arr.filter(function (x) { return (noPhotoIds[partKeyOf(x)] && !photoOverride(x)); }));
  }
  arr.sort(function (a, b) {
    if (viewSort === 'volDesc') {
      // Exact reverse of smallest-to-largest, tie-break included.
      return -bySize(a, b);
    }
    if (viewSort === 'priceAsc' || viewSort === 'priceDesc') {
      var pa = cardUnitPrice(a), pb = cardUnitPrice(b);
      if (pa === undefined && pb === undefined) return bySize(a, b);
      if (pa === undefined) return 1;
      if (pb === undefined) return -1;
      var pd = viewSort === 'priceAsc' ? pa - pb : pb - pa;
      if (pd !== 0) return pd;
      return bySize(a, b);
    }
    return bySize(a, b);
  });
  return arr.filter(function (x) { return !(noPhotoIds[partKeyOf(x)] && !photoOverride(x)); }).concat(arr.filter(function (x) { return (noPhotoIds[partKeyOf(x)] && !photoOverride(x)); }));
}
/* ---------- Price sorts (v3.44) ----------
 * Audit (Joseph: price sort showed the same order as smallest to
 * largest): the comparator and the cache keys are correct — get-prices
 * echoes the requested key and the app stores and looks it up in the
 * same "design|BrickLink colour" form. The real cause is that nothing
 * in the set view ever loads prices: only the optimizer's price mode
 * fills bf:prices, so with an empty cache every piece is unpriced and
 * the price branch falls through to volume order — exactly the
 * smallest-to-largest order. When a price sort is picked, fetch the
 * selected sets' prices on demand (one Edge Function call per set;
 * the 7-day cache makes repeat views free) and say so while they load
 * — or say why they didn't, instead of silently showing volume order. */
var viewPriceState = {}; // setKey -> 'fetching' | 'done' | 'error:<code>'
function viewPriceNote(list) {
  var priced = list.filter(function (it) { return cardUnitPrice(it) !== undefined; }).length;
  if (priced > 0) return null;
  if (!sb || !user) return 'Log in first — pricing needs an account.';
  var fetching = false, errCode = null;
  selectedKeys.forEach(function (k) {
    var st = viewPriceState[k];
    if (st === 'fetching') fetching = true;
    else if (st && st.indexOf('error:') === 0) errCode = st.slice(6);
    else if (!st) {
      viewPriceState[k] = 'fetching';
      fetchSetPrices(k, false, false).then(function (r) {
        viewPriceState[k] = (r && r.error) ? 'error:' + r.error : 'done';
        if ((viewSort === 'priceAsc' || viewSort === 'priceDesc') && !bulkViewId) renderSetView();
      });
      fetching = true;
    }
  });
  if (fetching) return 'Loading prices…';
  if (errCode) return priceErrorText(errCode);
  return null;
}

/* Find later cloud sync (v4.02): bf:bottom was localStorage-only,
 * so Find later never reached another phone. Now rows live in
 * public.find_later (migration 20261221_find_later.sql). First pull
 * per account unions local+cloud and uploads local-only keys (never
 * deletes local work); after that cloud is authoritative so a
 * removal on one phone propagates, with pending local ops applied
 * on top. Until the migration runs, errors keep local-only mode. */
var findLaterPending = {}; // part_key -> true(add)/false(remove)
var findLaterTableMissing = false;
async function syncFindLater() {
  if (!sb || !user || findLaterTableMissing) return;
  var res;
  try { res = await sb.from('find_later').select('part_key').eq('user_id', user.id); }
  catch (e) { return; }
  if (res.error) { findLaterTableMissing = true; return; }
  var cloud = (res.data || []).map(function (r) { return r.part_key; });
  var local = loadBottom();
  var mergedKey = 'bf:bottomMerged:' + user.id;
  var merged;
  if (!LS.get(mergedKey, false)) {
    merged = cloud.slice();
    var upload = [];
    local.forEach(function (k) { if (merged.indexOf(k) < 0) { merged.push(k); upload.push({ user_id: user.id, part_key: k }); } });
    if (upload.length) {
      var up = await sb.from('find_later').upsert(upload);
      if (up.error) return; // retry next tick, local intact
    }
    LS.set(mergedKey, true);
  } else {
    merged = cloud.slice();
    Object.keys(findLaterPending).forEach(function (k) {
      if (findLaterPending[k] && merged.indexOf(k) < 0) merged.push(k);
      if (!findLaterPending[k]) merged = merged.filter(function (x) { return x !== k; });
    });
  }
  if (JSON.stringify(merged.slice().sort()) !== JSON.stringify(local.slice().sort())) {
    saveBottom(merged);
    if (typeof renderSetView === 'function' && selectedKeys && selectedKeys.length) renderSetView();
  }
}
async function pushFindLater(pk, on) {
  if (!sb || !user || findLaterTableMissing) return;
  findLaterPending[pk] = on;
  try {
    var res = on
      ? await sb.from('find_later').upsert({ user_id: user.id, part_key: pk })
      : await sb.from('find_later').delete().eq('user_id', user.id).eq('part_key', pk);
    if (res.error) { if (/find_later|relation|schema cache/i.test(res.error.message || '')) findLaterTableMissing = true; return; }
    delete findLaterPending[pk];
  } catch (e) { /* pending stays, next sync retries via pull overlay */ }
}
function onRemoteFindLater() { syncFindLater(); }
function loadBottom() {
  var v = LS.get('bf:bottom', []);
  return Array.isArray(v) ? v : [];
}
function saveBottom(list) { LS.set('bf:bottom', list); }
function isBottomed(pk) { return loadBottom().indexOf(pk) >= 0; }
function setBottomed(pk, on) {
  var v = loadBottom().filter(function (k) { return k !== pk; });
  if (on) v.push(pk);
  saveBottom(v);
  pushFindLater(pk, on);
}

/* ---------- Merged cards (v3.32) ----------
 * In a multi-set view, lots with the same part number + colour merge
 * into ONE card with the grand total — like pieces sit together instead
 * of showing once per set. The merge is view-only: `items` stays
 * per-set (the header progress and the cloud sync still count lots),
 * and a single-set view is unchanged — each lot is its own card there.
 * A merged card's tier is the lowest (most likely in bulk) of its lots,
 * its quantity is the summed quantity, and it carries its lots so a tap
 * can still be credited to one set. Cards never name a set. */
// The full lot behind a merged card's { setKey, id } reference.
function lotRecord(setKey, id) {
  var out = null;
  items.forEach(function (it) { if (!out && it.setKey === setKey && it.id === id) out = it; });
  return out;
}

/* The single colour every lot in this merged card pictures, or null —
 * only an any-colour group qualifies, and only when its lots all
 * picture the same colour. */
function groupPicturedColour(m) {
  var seen = {};
  var count = 0;
  for (var i = 0; i < m.lots.length; i++) {
    var lot = lotRecord(m.lots[i].setKey, m.lots[i].id);
    if (!lot || !lot.any) return null;
    var pc = picturedColour(lot);
    if (!seen[pc]) { seen[pc] = true; count++; }
    if (count > 1) return null;
  }
  for (var c in seen) return c;
  return null;
}

function mergeItemsForView() {
  if (selectedKeys.length <= 1) return items;
  var byKey = {};
  var order = [];
  items.forEach(function (it) {
    var pk = partKeyOf(it);
    var m = byKey[pk];
    if (!m) {
      // A merged card carries its first lot's effective colour and any
      // flag, so it displays the colour instead of a blank line, and
      // the name from whichever of its lots has one.
      m = { merged: true, id: it.id, setKey: it.setKey, colour: effectiveColour(it), any: it.any, dim: it.dim, img: it.img, bl: it.bl, name: it.name, cat: it.cat, tier: it.tier, qty: 0, lots: [] };
      byKey[pk] = m;
      order.push(m);
    }
    m.qty += it.qty;
    if (it.tier < m.tier) m.tier = it.tier;
    if (!m.name && it.name) m.name = it.name;
    if (!m.bl && it.bl) m.bl = it.bl;
    m.lots.push({ setKey: it.setKey, id: it.id, qty: it.qty });
  });
  // v3.61 — fold an "any colour" group into the colour group it pictures:
  // 8961-1's any-colour 6141 pictures Black, so it sits on the Black card
  // instead of a card of its own. Only when every lot in the group
  // pictures the same one colour; a mixed group (the two 62462 lots,
  // Black + Orange) stays its own card.
  var out = [];
  order.forEach(function (m) {
    var pc = groupPicturedColour(m);
    if (!pc) { out.push(m); return; }
    var target = byKey[partNumOf(m) + '|' + pc];
    if (!target || target === m) { out.push(m); return; }
    target.qty += m.qty;
    if (m.tier < target.tier) target.tier = m.tier;
    if (!target.name && m.name) target.name = m.name;
    m.lots.forEach(function (lr) { target.lots.push(lr); });
  });
  return out;
}
function viewList() { return mergeItemsForView(); }

// The DOM key of a card: merged cards are keyed by part, single-set
// cards by set + lot id.
function cardKeyFor(item) {
  if (selectedKeys.length > 1) return 'merged|' + partKeyOf(item);
  return item.setKey + '|' + item.id;
}
// The view item a tap or refresh belongs to: in a multi-set view a raw
// lot resolves to its merged card — by membership in the card's lots,
// since a group can span flat keys (an any-colour lot rides on the
// Black card but keys as part|); in a single-set view it is itself.
function viewItemForCard(item) {
  if (selectedKeys.length <= 1) return item;
  var list = viewList();
  for (var i = 0; i < list.length; i++) {
    var lots = list[i].lots || [];
    for (var j = 0; j < lots.length; j++) {
      if (lots[j].setKey === item.setKey && lots[j].id === item.id) return list[i];
    }
  }
  var pk = partKeyOf(item);
  for (var k = 0; k < list.length; k++) {
    if (partKeyOf(list[k]) === pk) return list[k];
  }
  return item;
}

function renderSetView() {
  updateInstrBtn();
  if (bulkViewId) { renderBulkListView(); return; }
  var view = $('setView');
  if (viewObserver) { viewObserver.disconnect(); viewObserver = null; }
  view.innerHTML = '';
  viewPending = [];
  semiPending = [];
  coveredPending = [];
  bottomPending = [];
  minifigPending = [];
  viewRenderedKeys = {};
  viewMainGrid = null;
  semiGrid = null;
  coveredGrid = null;
  findLaterGrid = null;
  minifigGrid = null;
  sectionBanners = {};
  sectionNotes = {};
  viewSentinel = null;
  viewMoreBtn = null;
  if (!selectedKeys.length || !items.length) {
    // A selected set with no inventory yet is still on its way, not
    // empty — say so instead of the empty state, so the tap that
    // opened it doesn't read as dead (v3.38; loadSelected fetches
    // it on demand and re-renders when it lands).
    var missingInv = selectedKeys.filter(function (k) { return !getInventory(k); });
    if (selectedKeys.length && missingInv.length) {
      $('emptyState').hidden = true;
      $('progressWrap').hidden = true;
      view.appendChild(el('p', 'muted', 'Loading ' + missingInv.map(function (k) { var m = findSet(k); return m ? (m.set_name || m.set_num) : k; }).join(', ') + ' — the parts list appears when it arrives.'));
      return;
    }
    showEmpty(); return;
  }
  $('emptyState').hidden = true;
  $('progressWrap').hidden = false;

  var h = el('h2', null, setTitle());
  h.style.margin = '4px 0 12px';
  view.appendChild(h);

  // Order remaining (v3.33): the parts still needed as a BrickLink
  // XML wanted list for Rebrickable's import. Export only.
  var orderBtn = el('button', 'btn btn-small order-btn', 'Order remaining');
  orderBtn.type = 'button';
  orderBtn.title = 'Download the parts still needed as a BrickLink XML wanted list for Rebrickable';
  orderBtn.addEventListener('click', function () { showOrderModal(); });
  view.appendChild(orderBtn);
  updateInstrBtn();
  var singleMeta = singleInstrSet();
  if (singleMeta) {
    var markAllBtn = el('button', 'btn btn-small order-btn', 'Mark all complete');
    markAllBtn.type = 'button';
    markAllBtn.addEventListener('click', function () {
      showConfirm({
        title: 'Mark everything complete?',
        message: 'This marks every piece in ' + (singleMeta.set_name || singleMeta.set_num) + ' as found — any pieces on the need list will be cleared.',
        confirmLabel: 'Mark all complete',
        danger: false,
        onConfirm: function () { markSetComplete(singleMeta.set_num); }
      });
    });
    view.appendChild(markAllBtn);
  }

  // v3.43 — no tiers: one flat list in the chosen sort order. Cards
  // carry no set tag in a combined view; the set a part came from is
  // needless information there. The list is the merged view (v3.32):
  // one card per like piece when several sets are selected. Bottomed
  // pieces render in Find later, filtered by every active filter
  // exactly like the main list (v3.71).
  // v3.67 audit: rebuild the filter dropdowns BEFORE partitioning —
  // a stale colour selection resets to All here, and the cards must
  // be filtered by the reset value, not the stale one (which left
  // an empty list under an "All colours" dropdown).
  rebuildColourSelect();
  rebuildTypeSelect();
  var list = viewList();
  var main = [], semi = [], covered = [], bottom = [], minifigs = [];
  list.forEach(function (it) {
    if (isBottomed(partKeyOf(it))) { if (cardMatches(it)) bottom.push(it); }
    else if (cardMatches(it)) {
      // v3.67: kinda cards sink below the main list into their own
      // sections — semi-covered first, fully covered at the bottom
      // of the kinda area, Find later last of all.
      var sec = viewSectionFor(it);
      if (sec === 'minifig') minifigs.push(it);
      else if (sec === 'semi') semi.push(it);
      else if (sec === 'covered') covered.push(it);
      else main.push(it);
    }
  });
  // The active sort applies inside every section, same as main.
  viewPending = sortViewList(main);
  semiPending = sortViewList(semi);
  coveredPending = sortViewList(covered);
  bottomPending = sortViewList(bottom);
  minifigPending = sortViewList(minifigs);
  // v3.44 — a price sort with no prices loaded is just volume order;
  // fetch them on demand and say so (or say why they didn't load).
  var priceNote = (viewSort === 'priceAsc' || viewSort === 'priceDesc') ? viewPriceNote(main.concat(bottom)) : null;
  if (priceNote) view.appendChild(el('p', 'muted', priceNote));
  if (!viewPending.length && !semiPending.length && !coveredPending.length && !bottomPending.length && !minifigPending.length) {
    view.appendChild(el('p', 'muted', 'No pieces match these filters — try widening the type or colour.'));
  } else {
    renderNextChunk();
    viewSentinel = el('div', 'view-more');
    viewMoreBtn = el('button', 'btn', 'Show more');
    viewMoreBtn.type = 'button';
    viewMoreBtn.addEventListener('click', function () { renderNextChunk(); });
    viewSentinel.appendChild(viewMoreBtn);
    view.appendChild(viewSentinel);
    updateViewMore();
    // Scroll-loading: the next batch arrives when the marker scrolls
    // into view. The button stays as the fallback (and for browsers
    // without IntersectionObserver).
    if (typeof IntersectionObserver !== 'undefined') {
      viewObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) renderNextChunk(); });
      }, { rootMargin: '600px' });
      viewObserver.observe(viewSentinel);
    }
  }

  var impBtn = $('importBtn');
  if (impBtn) impBtn.hidden = selectedKeys.indexOf('8961-1') < 0;
  renderProgress();
  renderSets(); // sidebar progress numbers
}

// The one grid per section, created the first time a card in that
// section renders; kinda sections and Find later get banners.
// Section order is always main, semi-covered, covered, Find later —
// a grid created late (a card moved sections on a tap) inserts
// before any later section's banner instead of appending at the end.
var SECTION_ORDER = ['main', 'semi', 'covered', 'bottom', 'minifig'];
var SECTION_BANNERS = {
  semi: ['SEMI-COVERED BY KINDA', 'Pieces with a semi-correct placeholder for some of what is left — still hunting the rest.'],
  covered: ['COVERED BY KINDA', 'Every piece left has a semi-correct placeholder. Tap \u2248+ on a card to accept them as found (hold \u2248+ to remove one).'],
  bottom: ['FIND LATER', 'Pieces you set aside — filtered like the main list. Hold one again to bring it back.'],
  minifig: ['MINIFIGURES', 'Every minifig part — heads, torsos, legs, accessories — gathered at the very bottom.']
};
function sectionGrid(key) {
  if (key === 'main') return viewMainGrid;
  if (key === 'semi') return semiGrid;
  if (key === 'covered') return coveredGrid;
  if (key === 'minifig') return minifigGrid;
  return findLaterGrid;
}
function ensureSectionGrid(key) {
  var existing = sectionGrid(key);
  if (existing) return existing;
  var view = $('setView');
  var grid = el('div', 'card-grid');
  grid.dataset.section = key;
  var nodes = [];
  if (SECTION_BANNERS[key]) {
    var banner = el('h3', key === 'bottom' ? 'find-later-banner' : 'kinda-section-banner', SECTION_BANNERS[key][0]);
    var note = el('p', 'tier-note', SECTION_BANNERS[key][1]);
    sectionBanners[key] = banner;
    sectionNotes[key] = note;
    nodes = [banner, note, grid];
  } else {
    nodes = [grid];
  }
  // Insert before the first later section already in the DOM, else
  // before the sentinel, else at the end.
  var anchor = null;
  for (var i = SECTION_ORDER.indexOf(key) + 1; i < SECTION_ORDER.length && !anchor; i++) {
    anchor = sectionBanners[SECTION_ORDER[i]] || sectionGrid(SECTION_ORDER[i]);
  }
  if (!anchor) anchor = viewSentinel;
  nodes.forEach(function (n) {
    if (anchor && anchor.parentNode === view) view.insertBefore(n, anchor);
    else view.appendChild(n);
  });
  if (key === 'main') viewMainGrid = grid;
  else if (key === 'semi') semiGrid = grid;
  else if (key === 'covered') coveredGrid = grid;
  else if (key === 'minifig') minifigGrid = grid;
  else findLaterGrid = grid;
  return grid;
}
// v3.71: a section whose last visible card was hidden by a tap
// (and with nothing left pending) loses its heading, hint, and
// grid entirely — no FIND LATER banner over an empty section.
function pruneEmptySection(key) {
  if (!key || key === 'main') return;
  var grid = sectionGrid(key);
  if (!grid || pendingFor(key).length) return;
  var kids = grid.children || [];
  for (var i = 0; i < kids.length; i++) {
    if (kids[i].style.display !== 'none') return;
  }
  [sectionBanners[key], sectionNotes[key], grid].forEach(function (n) {
    if (n && n.parentNode) n.parentNode.removeChild(n);
    else if (n && n.remove) n.remove();
  });
  delete sectionBanners[key];
  delete sectionNotes[key];
  if (key === 'semi') semiGrid = null;
  else if (key === 'covered') coveredGrid = null;
  else findLaterGrid = null;
}
function ensureMainGrid() { return ensureSectionGrid('main'); }
function ensureFindLaterGrid() { return ensureSectionGrid('bottom'); }
function pendingFor(key) {
  if (key === 'main') return viewPending;
  if (key === 'semi') return semiPending;
  if (key === 'covered') return coveredPending;
  if (key === 'minifig') return minifigPending;
  return bottomPending;
}
function totalPending() {
  return viewPending.length + semiPending.length + coveredPending.length + bottomPending.length + minifigPending.length;
}

// Render the next batch of cards. The sentinel stays last in the
// view: sections drain in order — main, semi-covered, covered,
// Find later — in the same batches.

/* Jump to (v130): dropdown under My sets scrolls to a section,
 * draining pending chunks first so the section exists. */
function jumpToSection(key) {
  if (!key) return;
  closeDrawer();
  if (key === 'top') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  // v133: render ONLY the target section, fully — never drain
  // everything above it (all-sets view = thousands of cards).
  var queue = pendingFor(key);
  var grid = ensureSectionGrid(key);
  while (queue.length) grid.appendChild(buildCard(queue.shift()));
  var view = $('setView');
  if (viewSentinel) view.appendChild(viewSentinel);
  updateViewMore();
  var target = sectionBanners[key] || sectionGrid(key);
  if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function renderNextChunk() {
  var view = $('setView');
  var budget = CARD_CHUNK;
  for (var s = 0; s < SECTION_ORDER.length && budget > 0; s++) {
    var queue = pendingFor(SECTION_ORDER[s]);
    var n = Math.min(budget, queue.length);
    for (var i = 0; i < n; i++) {
      ensureSectionGrid(SECTION_ORDER[s]).appendChild(buildCard(queue.shift()));
    }
    budget -= n;
  }
  if (viewSentinel) view.appendChild(viewSentinel);
  updateViewMore();
}

function updateViewMore() {
  if (!viewSentinel || !viewMoreBtn) return;
  if (!totalPending()) {
    if (viewObserver) { viewObserver.disconnect(); viewObserver = null; }
    viewSentinel.hidden = true;
    return;
  }
  viewMoreBtn.textContent = 'Show more (' + totalPending() + ' left)';
}

// BrickLink colour ids for the display colours (from Rebrickable's
// colour table — the BrickLink column). Used for the photo fallback:
// when the primary image is dead, try BrickLink's photo of the same
// part in the same colour. The colour here is the lot's exact colour
// (item.colour), NOT the folded family — Trans-Red is 17, Red is 5.
var BRICKLINK_COLOUR = {
  'White': 1, 'Black': 11, 'Blue': 7, 'Red': 5, 'Dark Grey': 85,
  'Light Grey': 86, 'Tan': 2, 'Orange': 4, 'Yellow': 3, 'Lime Green': 34,
  'Clear': 12, 'Trans-Blue': 14, 'Trans-Brown': 13, 'Trans-Green': 20,
  'Trans-Orange': 98, 'Trans-Red': 17
};

/* Display colour name -> RGB, for scan colour sampling (v3.36).
 * Values are from Rebrickable's colour table (rebrickable.com/colors,
 * read 2026-11-26) — the same table the import path's colour names
 * come from, so the keys match the names the scan picker offers.
 * Two exceptions: White uses LDraw's #F4F4F4, not Rebrickable's pure
 * #FFFFFF — a photographed white brick reads ~244, and with pure
 * white in the table it would tie with Clear (#FCFCFC) and lose.
 * Trans-Blue has no Rebrickable row of its own; it takes
 * Trans-Dark Blue's #0020A0, the BrickLink-14 colour the picker
 * name stands for. Trans/solid twins share an RGB in this table
 * (Red and Trans-Red are both #C91A09) — a photo's average colour
 * genuinely can't tell them apart, so the sampled pick is the solid
 * twin and the top-3 chips are the one-tap correction. Colours with
 * no entry here are never the sampled pick; the manual picker still
 * offers them. */
var LEGO_COLOUR_RGB = {
  'White': [244, 244, 244], 'Black': [5, 19, 29], 'Blue': [0, 85, 191],
  'Red': [201, 26, 9], 'Dark Grey': [108, 110, 104], 'Light Grey': [160, 165, 169],
  'Tan': [228, 205, 158], 'Orange': [254, 138, 24], 'Yellow': [242, 205, 55],
  'Lime Green': [187, 233, 11], 'Clear': [252, 252, 252],
  'Trans-Blue': [0, 32, 160], 'Trans-Brown': [99, 95, 82],
  'Trans-Green': [132, 182, 141], 'Trans-Orange': [240, 143, 28],
  'Trans-Red': [201, 26, 9],
  'Trans-Yellow': [245, 205, 47], 'Trans-Light Blue': [174, 239, 236],
  'Trans-Dark Blue': [0, 32, 160], 'Trans-Purple': [165, 165, 203],
  'Trans-Pink': [228, 173, 200], 'Trans-Dark Pink': [223, 102, 149],
  'Trans-Bright Green': [217, 228, 167], 'Trans-Neon Green': [248, 241, 132],
  'Trans-Neon Yellow': [218, 176, 0], 'Trans-Neon Orange': [255, 128, 13],
  'Magenta': [146, 57, 120], 'Dark Pink': [200, 112, 160],
  'Bright Pink': [228, 173, 200], 'Light Pink': [254, 204, 207],
  'Pink': [252, 151, 172], 'Coral': [255, 105, 143],
  'Lavender': [225, 213, 237], 'Medium Lavender': [172, 120, 186],
  'Purple': [129, 0, 123], 'Dark Purple': [63, 54, 145],
  'Violet': [67, 84, 163], 'Medium Azure': [54, 174, 191],
  'Dark Azure': [7, 139, 201], 'Bright Light Blue': [159, 195, 233],
  'Medium Blue': [90, 147, 219], 'Dark Blue': [10, 52, 99],
  'Light Blue': [180, 210, 227], 'Sky Blue': [125, 191, 221],
  'Maersk Blue': [53, 146, 195], 'Sand Blue': [96, 116, 161],
  'Sand Green': [160, 188, 172], 'Dark Green': [24, 70, 50],
  'Green': [35, 120, 65], 'Bright Green': [75, 159, 74],
  'Medium Green': [115, 220, 161], 'Light Green': [194, 218, 184],
  'Olive Green': [155, 154, 90], 'Yellowish Green': [223, 238, 165],
  'Medium Lime': [199, 210, 60], 'Light Lime': [217, 228, 167],
  'Dark Tan': [149, 138, 115], 'Reddish Brown': [88, 42, 18],
  'Dark Brown': [53, 33, 0], 'Brown': [88, 57, 39],
  'Nougat': [208, 145, 104], 'Medium Nougat': [170, 125, 85],
  'Light Nougat': [246, 215, 179], 'Dark Nougat': [173, 97, 64],
  'Sand Red': [214, 117, 114], 'Dark Red': [114, 14, 15],
  'Dark Orange': [169, 85, 0], 'Reddish Orange': [202, 76, 11],
  'Bright Light Orange': [248, 187, 61], 'Bright Light Yellow': [255, 240, 58],
  'Light Yellow': [251, 230, 150], 'Warm Gold': [170, 127, 46],
  'Chrome Silver': [224, 224, 224], 'Flat Silver': [137, 135, 136],
  'Metallic Silver': [165, 169, 180], 'Pearl Light Grey': [156, 163, 168],
  'Pearl Dark Grey': [87, 88, 87], 'Glow In Dark White': [217, 217, 217],
  'Copper': [174, 122, 89], 'Dark Turquoise': [0, 143, 155],
  'Aqua': [179, 215, 209], 'Light Aqua': [173, 195, 192],
  'Chrome Gold': [187, 165, 61], 'Metallic Gold': [219, 172, 52],
  'Chrome Blue': [108, 150, 191], 'Chrome Green': [60, 179, 113],
  'Chrome Pink': [170, 77, 142], 'Chrome Black': [27, 42, 52],
  'Speckle Black Silver': [5, 19, 29], 'Speckle Black Copper': [5, 19, 29],
  'Speckle Black Gold': [5, 19, 29], 'Speckle Dark Bluish Grey Silver': [108, 110, 104],
  // Pictured colours: the LEGO segment name (underscores -> spaces)
  // for any-colour lots, which the picker offers as-is.
  'Dark Stone Grey': [108, 110, 104], 'Medium Stone Grey': [160, 165, 169],
  'Very Light Bluish Grey': [230, 227, 224], 'Bright Red': [201, 26, 9],
  'Bright Blue': [0, 85, 191], 'Bright Yellow': [242, 205, 55],
  'Bright Orange': [254, 138, 24], 'Brick Yellow': [228, 205, 158],
  'Transparent': [252, 252, 252], 'Transparent Red': [201, 26, 9],
  'Transparent Bright Orange': [240, 143, 28], 'Transparent Yellow': [245, 205, 47],
  'Transparent Green': [132, 182, 141], 'Transparent Blue': [0, 32, 160],
  'Transparent Dark Blue': [0, 32, 160], 'Transparent Light Blue': [174, 239, 236],
  'Transparent Bright Green': [217, 228, 167],
  'Transparent Fluorescent Green': [248, 241, 132],
  'Transparent Pink': [228, 173, 200],
  'Transparent Medium Red Violet': [141, 115, 179],
  'Transparent Black': [99, 95, 82], 'Transparent Brown': [99, 95, 82],
  'Trans-Black': [99, 95, 82],
  'Transparent Fluorescent Red Orange': [255, 128, 13],
  'Transparent Neon Yellow': [218, 176, 0],
  'Bright Light Yellow': [255, 240, 58], 'Bright Yellowish Green': [187, 233, 11],
  'Bright Violet': [129, 0, 123], 'Fabuland Brown': [182, 123, 80]
};

// RGB-table name -> the display colour the app files a piece under
// (v3.42). The table mixes display names ('Red') with aliases that
// share their RGB ('Bright Red', 'Transparent Red') and with names
// the import transform folds ('Reddish Brown' files as 'Brown',
// 'Trans-Dark Blue' samples as 'Trans-Blue' — the two share one
// RGB value, so a photo can't tell them apart, and the old picker
// offered only 'Trans-Blue'). Without the fold, a red piece sampled
// as 'Bright Red' — an alias no tracked set uses, so it never
// matched anything. Names not listed here file as themselves: the
// transform's fallback is the LEGO name with underscores as spaces,
// which is how 'Dark Tan', 'Medium Nougat' and 'Pearl Light Grey'
// become fileable display colours. Authority is the import
// transform's LEGO_TO_DISPLAY (supabase/functions/import-set/).
var SCAN_COLOUR_FOLD = {
  'Bright Red': 'Red', 'Transparent Red': 'Trans-Red',
  'Bright Blue': 'Blue', 'Bright Yellow': 'Yellow', 'Bright Orange': 'Orange',
  'Bright Yellowish Green': 'Lime Green', 'Brick Yellow': 'Tan',
  'Medium Stone Grey': 'Light Grey', 'Dark Stone Grey': 'Dark Grey',
  'Transparent': 'Clear', 'Trans-Dark Blue': 'Trans-Blue',
  'Transparent Blue': 'Trans-Blue', 'Transparent Dark Blue': 'Trans-Dark Blue',
  'Transparent Black': 'Trans-Black', 'Transparent Brown': 'Trans-Brown',
  'Transparent Green': 'Trans-Green', 'Transparent Bright Orange': 'Trans-Orange',
  'Transparent Yellow': 'Trans-Yellow', 'Transparent Light Blue': 'Trans-Light Blue',
  'Transparent Bright Green': 'Trans-Bright Green', 'Light Lime': 'Trans-Bright Green',
  'Transparent Pink': 'Trans-Pink', 'Bright Pink': 'Pink',
  'Transparent Fluorescent Green': 'Trans-Green',
  'Transparent Fluorescent Red Orange': 'Trans-Neon Orange',
  'Transparent Neon Yellow': 'Trans-Neon Yellow',
  'Bright Violet': 'Violet', 'Reddish Brown': 'Brown'
};

/* LEGO colour name (the 3rd segment of a lot id, e.g. Dark_Stone_Grey)
 * -> BrickLink colour id. Verified against Rebrickable's colour table
 * (rebrickable.com/colors — the BrickLink column; read 2026-11-25).
 * This is the exact mapping the wanted-list export uses, because the
 * display colour is ambiguous: 'Trans-Green' covers both LEGO
 * Transparent_Green (BrickLink 20) and Transparent_Fluorescent_Green
 * (BrickLink 16), and 'Dark Grey' covers Dark_Stone_Grey (85) and
 * Dark_Grey (10). Two LEGO names have no verified BrickLink id and
 * are left out on purpose — Bright_Purple and Medium_Turquoise:
 * lots in those colours are skipped by the export and reported, never
 * guessed. 'Reddish_Brown' is also a known collision: the import
 * transform folds both Rebrickable 'Brown' (old brown, BrickLink 8)
 * and 'Reddish Brown' (modern, BrickLink 88) into this one LEGO name;
 * 88 is used because every set this tracker holds is 2003 or newer.
 * 'Trans-Dark Blue' and 'Trans-Blue' both map to 14 — BrickLink uses
 * the one id for that colour. */
var LEGO_TO_BRICKLINK = {
  'Black': 11, 'White': 1, 'Dark_Stone_Grey': 85, 'Medium_Stone_Grey': 86,
  'Dark_Grey': 10, 'Light_Grey': 9, 'Very_Light_Bluish_Grey': 99,
  'Bright_Red': 5, 'Bright_Blue': 7, 'Bright_Yellow': 3, 'Bright_Orange': 4,
  'Bright_Light_Orange': 110, 'Brick_Yellow': 2, 'Reddish_Brown': 88,
  'Dark_Brown': 120, 'Green': 6, 'Dark_Green': 80, 'Bright_Green': 36,
  'Bright_Yellowish_Green': 34, 'Yellowish_Green': 158, 'Olive_Green': 155,
  'Sand_Green': 48, 'Sand_Blue': 55, 'Medium_Azure': 156, 'Dark_Azure': 153,
  'Bright_Light_Blue': 105, 'Medium_Blue': 42, 'Dark_Blue': 63,
  'Bright_Violet': 43, 'Dark_Purple': 89, 'Medium_Lavender': 157,
  'Magenta': 71, 'Bright_Pink': 104, 'Light_Pink': 56, 'Warm_Gold': 115,
  'Chrome_Silver': 22, 'Flat_Silver': 95, 'Metallic_Silver': 67,
  'Pearl_Light_Grey': 66, 'Pearl_Dark_Grey': 77, 'Glow_In_Dark_White': 159,
  'Transparent': 12, 'Transparent_Red': 17, 'Transparent_Bright_Orange': 98,
  'Transparent_Yellow': 19, 'Transparent_Green': 20, 'Transparent_Blue': 14,
  'Transparent_Dark_Blue': 14, 'Transparent_Light_Blue': 15,
  'Transparent_Bright_Green': 108, 'Transparent_Fluorescent_Green': 16,
  'Transparent_Pink': 107, 'Transparent_Medium_Red_Violet': 51,
  'Transparent_Black': 251, 'Transparent_Brown': 13,
  'Transparent_Fluorescent_Red_Orange': 18, 'Transparent_Neon_Yellow': 121,
  'Chrome_Gold': 21, 'Metallic_Gold': 65, 'Copper': 84, 'Dark_Turquoise': 39,
  'Bright_Light_Yellow': 103, 'Light_Yellow': 33, 'Dark_Orange': 68,
  'Reddish_Orange': 167, 'Coral': 220, 'Medium_Nougat': 150, 'Nougat': 28,
  'Light_Nougat': 90, 'Dark_Nougat': 225, 'Light_Aqua': 152, 'Aqua': 41,
  'Dark_Pink': 47, 'Lavender': 154, 'Sand_Red': 58, 'Fabuland_Brown': 106,
  'Maersk_Blue': 72, 'Chrome_Blue': 52, 'Chrome_Green': 64, 'Chrome_Pink': 82,
  'Chrome_Black': 122, 'Speckle_Black_Silver': 111, 'Speckle_Black_Copper': 116,
  'Speckle_Black_Gold': 151, 'Speckle_Dark_Bluish_Grey_Silver': 117
};

/* ---------- Rebrickable → BrickLink part numbers (v3.35) ----------
 * Joseph hit this live 2026-11-25: BrickLink rejected 18 lines from
 * a pasted XML export — "items in the XML file are invalid or do not
 * exist in the BrickLink Catalog." The export used Rebrickable part
 * numbers, and for these 14 parts Rebrickable's number is not
 * BrickLink's. Most Rebrickable numbers ARE BrickLink numbers, so a
 * part not in this map passes through unchanged; an entry here is a
 * plain BrickLink id for a renumber / mold split (3747b, 60470b;
 * 30499 -> 3684a because BrickLink split the 2 x 2 x 3 slope into
 * 3684a hollow studs and 3684c solid studs, so the bare family
 * number 3684 is not a catalog item and the wanted-list upload
 * rejects it. The 30499 mold is the hollow-studs one — element
 * 4537923 in Lime is listed as design 3684a on ToyPro and under
 * Rebrickable 3684 [Hollow Studs]; the solid variant is Rebrickable
 * 98560, never 30499), a
 * per-colour minifig map (the rock monsters: BrickLink sells the
 * whole monster as a minifig, pm002–pm005, keyed by the LEGO colour
 * segment — Trans-Red Meltrox pm003, Trans-Blue Glaciator pm004,
 * Trans-Bright-Orange Firox pm002, Trans-Fluorescent-Green Sulfurix
 * pm005; LEGO elements 4538017 / 4541465 / 4541468 / 4541475), or a
 * quantity multiplier (the chain: Rebrickable 60169 is a 16-long
 * chain of 21 links; BrickLink 3711 is sold per link, so one chain
 * orders 21 — over-ordering links is harmless spares, under-ordering
 * would leave the chain short). A part whose BrickLink id can't be
 * determined (a rock monster in a colour with no known minifig) is
 * skipped and reported, never exported blindly.
 * v3.43 — seven more, from Joseph's Nov 27 upload: BrickLink rejected
 * 30367b, 3062b, 3650c, 4623, 59900, 6126a, 6141. The first four are
 * Rebrickable variant numbers BrickLink folds into one item
 * (30367b -> 553, 3062b -> 3062, 3650c -> 3650b, 6126a -> 6126). The
 * last three do not exist on BrickLink at all (verified live Nov 27,
 * 2026 — their catalog pages 404 while 3001 loads fine): 59900 is
 * BrickLink 4589b (Cone 1 x 1 with Top Groove), 6141 is BrickLink
 * 4073 (Plate, Round 1 x 1 — BrickLink never split the 6141/4073
 * mold), and 4623 is BrickLink 4623a (the 6mm bar arm; the bare 4623
 * "Undetermined Type" entry is gone). */
/* v3.59 — twenty-three more, from Joseph's Nov 30 upload: BrickLink
 * rejected 36 lines (23 unique parts) as "invalid or do not exist".
 * Most are Rebrickable numbers BrickLink folds or renumbers
 * (61332 -> 2780, the new Technic pin into the old slotted one;
 * 3262 -> 553, the vented dome into 553; 15672 -> 92946, the new
 * slope into the original; 6223 -> 3003, the ridgeless 2x2 into
 * 3003; 42135 -> 32039; 54657 -> 44302; 11153 -> 61678; 3484 ->
 * 48729b; 60897 -> 4085d). The variant letters fold into the base
 * (4032a -> 4032, 3069b -> 3069, 3070b -> 3070, 3040b -> 3040).
 * The printed/patterned ones take BrickLink's 'pb' numbering, and
 * the print numbers do NOT align across systems — 973c01h12pr1432
 * is 973pb0536c01 (c01 = the torso+arms+hands assembly), 970c28pr0122
 * is 970c07pb03, 85045c01pr0001 is 85045c01pb01, 61406pat0004 is
 * 61406pb03, 64867pr0003 is 64867pb01, 72206 is 72206pb01 (BrickLink
 * catalogues the rim+tyre assembly; Rebrickable splits rim and
 * tyre), 1927 is 2429c01 (BrickLink's own page lists 1927 as an
 * alternate), 14226c11 is x127c10pb01 (BrickLink counts the string
 * 10L, Rebrickable 11L incl. studs), and 298c02 is 4592c02 (the
 * Antenna Small Base with Black Lever). Verified Nov 30, 2026
 * (BrickLink's own catalog pages for 2429c01/92946/553; Brick
 * Architect, Brick Explorer, LDraw keywords, ToyPro). The colour
 * flags on the same upload needed no change: Transparent_Fluorescent_
 * Green already maps to BrickLink 16 (Trans-Neon Green) — the
 * 'Trans-Green' display name covers both 20 and 16.
 * CORRECTION v3.60: 3626bpr0558 is NOT 3626bpb0367 — that was
 * Bricker/Brickipedia's constructed number and BrickLink's uploader
 * rejected it on Joseph's Nov 30 retry. BrickLink drops the 'b'
 * for printed heads (LDraw 3626bpb1.dat -> BrickLink 3626pb0260,
 * 3626bpsb.dat -> 3626psb) and uses its own print code, not
 * Rebrickable's 0367; the true number for element 4542173 / design
 * 64878 was not found, so the lot is skipped and reported, never
 * exported with a guessed number. */
var REBRICKABLE_TO_BRICKLINK = {
  '30367': '553', '30385': '52', '30499': '3684a', '3747': '3747b',
  '41669': 'x346', '54196': '2654', '60169': { id: '3711', qtyMult: 21 },
  '60470': '60470b', '60779': '2335', '6143': '3941',
  '64786': { minifigByColour: { 'Transparent_Red': 'pm003', 'Transparent_Blue': 'pm004', 'Transparent_Bright_Orange': 'pm002', 'Transparent_Fluorescent_Green': 'pm005' } },
  '73587': '4592c02', '86209': '60601', '88072': '4623a',
  '30367b': '553', '3062b': '3062', '3650c': '3650b', '4623': '4623a',
  '59900': '4589b', '6126a': '6126', '6141': '4073',
  '54657': '44302', '11153': '61678', '14226c11': 'x127c10pb01',
  '4032a': '4032', '1927': '2429c01', '73983': '2429c01', '19954': '2429c01', '85045c01pr0001': '85045c01pb01',
  '3069b': '3069', '973c01h12pr1432': '973pb0536c01',
  '3070b': '3070', '61406pat0004': '61406pb03',
  '6223': '3003', '42135': '32039', '3262': '553', '3484': '48729b',
  '60897': '4085d', '64867pr0003': '64867pb01', '3040b': '3040',
  '15672': '92946', '298c02': '4592c02', '72206': '72206pb01',
  '970c28pr0122': '970c07pb03', '61332': '2780'
};

// The BrickLink identity for one inventory lot, or a skip reason.
// Returns { id, type, colour, qty }: type 'P' for parts, 'M' for
// minifigs (a BrickLink wanted list takes minifigs with colour 0);
// qty is the remaining count, times any per-link multiplier. A
// return of { skip: reason } means the lot can't be represented on
// BrickLink and the caller must report it, not export it.
function brickLinkPartFor(lot, rem) {
  var part = partNumOf(lot);
  var entry = REBRICKABLE_TO_BRICKLINK[part];
  // v3.60 — the Power Miner printed head (element 4542173, design
  // 64878) has NO verified BrickLink number: 3626bpb0367 was
  // Bricker/Brickipedia's construction and BrickLink's uploader
  // rejected it on Joseph's Nov 30 retry, so the lot is skipped and
  // reported rather than exported with a guessed number. He adds
  // the one head by hand on BrickLink.
  if (part === '3626bpr0558') return { skip: 'no verified BrickLink number — BrickLink rejected 3626bpb0367' };
  if (entry && typeof entry === 'object' && entry.minifigByColour) {
    var pm = entry.minifigByColour[legoSegOf(lot)];
    if (!pm) return { skip: 'rock monster in ' + displayColour(lot) + ' — no known BrickLink minifig number' };
    return { id: pm, type: 'M', colour: 0, qty: rem };
  }
  var bl = brickLinkColourId(lot);
  if (bl === undefined) return { skip: 'no BrickLink colour id for this colour' };
  if (entry && typeof entry === 'object' && entry.qtyMult) {
    return { id: entry.id, type: 'P', colour: bl, qty: rem * entry.qtyMult };
  }
  return { id: (typeof entry === 'string') ? entry : part, type: 'P', colour: bl, qty: rem };
}

// The LEGO colour name in the lot id (3rd segment). For "any colour"
// lots this is the colour pictured in the photo.
function legoSegOf(item) {
  var parts = String(item.id || '').split('-');
  return parts.length > 2 ? parts[2] : '';
}

// BrickLink colour id for a lot, from the exact LEGO colour in the
// lot id. Returns undefined when the colour has no verified id —
// there is deliberately NO fallback to the display colour: the
// display colour is derived from the same LEGO name, so it adds no
// information, and for a genuinely unknown colour (the 2634 lot's
// {Not_Specified}, whose display field says White) a fallback would
// order the wrong colour.
function brickLinkColourId(item) {
  return LEGO_TO_BRICKLINK[legoSegOf(item)];
}

// BrickLink's part number for a Rebrickable design number. Most are
// the same; the renumbered ones live in REBRICKABLE_TO_BRICKLINK.
// An object entry with an id is a per-link rule (the 60169 chain is
// sold per link as 3711); an object entry without one is a minifig
// (the rock monsters are sold as minifigs, pm002–pm005), which has no
// part photo — '' there, so the caller falls back to the stored photo.
function brickLinkPartNum(part) {
  var entry = REBRICKABLE_TO_BRICKLINK[part];
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object') return entry.id ? entry.id : '';
  return part;
}

// The alternate photo for a card whose primary image is dead.
// Sticker sheets live on BrickLink under the set's sheet number
// (8960stk01), not the LEGO part number; everything else uses the
// part number in the lot's colour. Returns '' when there is no
// alternate to try (unknown colour, or a minifig with no part photo).
function fallbackImg(item) {
  var ovr = photoOverride(item); if (ovr) return ovr;
  if (item.cat === 'Stickers') {
    return 'https://img.bricklink.com/ItemImage/PN/0/' + String(item.setKey || '').split('-')[0] + 'stk01.png';
  }
  var bl = brickLinkColourId(item);
  if (bl === undefined) return '';
  var blPart = item.bl || brickLinkPartNum(partNumOf(item));
  if (!blPart) return '';
  return 'https://img.bricklink.com/ItemImage/PN/' + bl + '/' + blPart + '.png';
}

// The photo that shows a lot in its own colour (v3.53). A stored
// image is only colour-true when it is LEGO's element photo — the
// element is one part in one colour. Everything else is a generic
// part photo in whatever colour was photographed (the MOC imports
// stored Rebrickable's part photo, so a red slope showed up black),
// a dead link, or empty — so for those lots BrickLink's photo of
// the same part in the same colour is the primary, and the stored
// photo is the fallback if BrickLink has none (unknown colour) or
// the image is dead. Lots already uploaded are fixed by this too:
// the stored photo is never rewritten, just no longer shown first.
function isElementPhoto(url) {
  return String(url || '').indexOf('element.img.lod5photo') >= 0;
}
function primaryImg(item) {
  var stored = item.img || '';
  if (isElementPhoto(stored)) return stored;
  var bl = fallbackImg(item);
  return bl || stored;
}
// The photo candidates for a lot, colour-true first, then the other
// source — so a dead BrickLink image still falls back to the stored
// photo instead of a blank box, and vice versa.
var PHOTO_OVERRIDES = {"10120456|No Color Any Color": "https://img.bricklink.com/ItemImage/PN/0/10356stk01c.png", "10509pr0011|White": "https://cdn.rebrickable.com/media/parts/photos/15/10509pr0011-15-3734e53f-d77e-4a62-bf7a-9033444ef99c.jpg", "118327|Black": "https://www.bricksafe.com/files/TobyMac/ne/temp_image/6650174.jpg", "16421|No Color Any Color": "https://cdn.rebrickable.com/media/parts/photos/9999/16421-9999-b8f054ca-3cc4-4ac1-a106-90309ed1dcef.jpg", "1996pat0003|Flat Silver": "https://img.bricklink.com/ItemImage/PN/77/1996pb03.png", "24593pr0003|Yellow": "https://cdn.rebrickable.com/media/parts/ldraw/14/24593p01.png", "29096pr0001|Clear": "https://img.bricklink.com/ItemImage/PN/12/29096pb01.png", "3004pr0121|White": "https://masterthebricks-public.fsn1.your-objectstorage.com/images/parts/colors/3004pr0121-15.jpg", "3039pr0005|White": "https://static.toytrust.app/brands/img/lego/elements/3039pr0005/15.jpg", "3068bpr0188|Tan": "https://img.bricklink.com/ItemImage/PN/2/3068pb0367.png", "3068bpr0455|White": "https://cdn.rebrickable.com/media/parts/photos/15/3068bpr0455-15-79e6e911-5e4a-4472-973f-4e3bb9b51ab0.jpg", "3069bpr0100|Green": "https://img.bricklink.com/ItemImage/PN/6/3069px7.png", "3233|White": "https://cdn.rebrickable.com/media/parts/elements/6529041.jpg", "3626bpr0495|Yellow": "https://cdn.rebrickable.com/media/parts/photos/14/3626bpr0495-14-83471056-256a-4ef0-aefa-9640ced63d71.jpg", "3626bpr0541|Yellow": "https://static.toytrust.app/brands/img/lego/elements/3626bpr0541/14.jpg", "3626bpr0580|Yellow": "https://static.toytrust.app/brands/img/lego/elements/3626bpr0580/14.jpg", "3626bpr0600|Yellow": "https://static.toytrust.app/brands/img/lego/elements/3626bpr0600/14.jpg", "3626bpr0746|Yellow": "https://img.bricklink.com/ItemImage/PN/3/3626pb0524.png", "3626bpr0747|Yellow": "https://static.toytrust.app/brands/img/lego/elements/3626bpr0747/14.jpg", "3626bpr0757|Yellow": "https://ge.lnwfile.com/_/ge/_raw/7p/4i/mq.jpg", "3626cpr9975|Yellow": "https://img.bobshop.co.za/f_auto,c_fit,w_900,h_900,d_notfound.png/https%3A%2F%2Fimg.brickowl.com%2Ffiles%2Fimage_cache%2Flarge%2Flego-yellow-dual-sided-kai-head-with-scar-and-bandage-strip-3626-33812-1704315.jpg", "4079b|Red": "https://shop-device.ru/upload/iblock/833/6lymfv08gla3aglbpc3w7ay3nin53c02/51642-01.webp", "4162pr0042|White": "https://cdn.rebrickable.com/media/parts/photos/15/4162pr0042-15-2bdc8a3a-fa9f-4c85-bdf7-b3cef1e7d372.jpg", "4162pr0048|White": "https://cdn.rebrickable.com/media/parts/photos/15/4162pr0048-15-901e35f7-76ce-4dbb-90b3-f7d8025ba5d3.jpg", "47326pat0001|Dark Grey": "https://cdn.rebrickable.com/media/parts/ldraw/72/47326p01.png", "50899pr0002|Red": "https://cdn.rebrickable.com/media/parts/photos/4/50899pr0002-4-bef8f470-c78c-4c14-9e94-24946dedef50.jpg", "54662|Light Grey": "https://static.toytrust.app/brands/img/lego/elements/54662/71.jpg", "56823c50|Black": "https://img.bricklink.com/ItemImage/PN/11/x77ac50.png", "57504|Chrome Gold": "https://img.bricklink.com/ItemImage/PN/21/70501b.png", "57505|Chrome Gold": "https://img.bricklink.com/ItemImage/PN/21/70501c.png", "57506|Chrome Gold": "https://img.bricklink.com/ItemImage/PN/21/70501d.png", "57895pr0001|Clear": "https://img.bricklink.com/ItemImage/PN/12/57895pb005.png", "5830|Dark Brown": "https://static.toytrust.app/brands/img/lego/elements/5830/308.jpg", "62723pat0001|Trans-Green": "https://static.toytrust.app/brands/img/lego/elements/62723pat0001/34.jpg", "68805pr0001|Tan": "https://static.toytrust.app/brands/img/lego/elements/68805pr0001/19.jpg", "68861pr0001|Tan": "https://static.toytrust.app/brands/img/lego/elements/68861pr0001/19.jpg", "7212pr0007|White": "https://cdn.rebrickable.com/media/parts/photos/15/7212pr0007-15-d73cbb62-1582-45be-9896-b2ec85c8960b.jpg", "72132|White": "https://cdn.rebrickable.com/media/parts/elements/6430548.jpg", "90462pr0002|Metallic Gold": "https://cdn.toypro.com/media/cache/tp_product_detail/uploads/images/product/5/8825.webp", "93058b|Flat Silver": "https://img.bricklink.com/ItemImage/PN/95/19807a.png", "93058b|Pearl Gold": "https://img.bricklink.com/ItemImage/PN/115/19807a.png", "93070pr0002|Bright Light Orange": "https://img.bricklink.com/ItemImage/PN/110/93070pb02.png", "93568pat0002|Medium Nougat": "https://img.bricklink.com/ItemImage/PN/150/93568pb02.png", "970c03pr0046|Black": "https://static.toytrust.app/brands/img/lego/elements/970c03pr0046/0.jpg", "970c03pr0196|Black": "https://img.bricklink.com/ItemImage/PN/11/970c00pb0082.png", "970c03pr0238|Black": "https://img.bricklink.com/ItemImage/PN/11/970c00pb0121.png", "970c27pr0045|White": "https://static.toytrust.app/brands/img/lego/elements/970c27pr0045/15.jpg", "970c28pr0219|Blue": "https://img.bricklink.com/ItemImage/PN/7/970c00pb0094.png", "973c01h01pr1480|White": "https://static.toytrust.app/brands/img/lego/elements/973c01h01pr1480/15.jpg", "973c11h12pr1726|Dark Tan": "https://img.bricklink.com/ItemImage/PN/69/973pb0796c01.png", "973c27h03pr1748|White": "https://static.toytrust.app/brands/img/lego/elements/973c27h03pr1748/15.jpg", "98560|White": "https://bricksandgo.com/3734-large_default/lego-98560-brick-2x2x3-with-slope-75-white.jpg"};
function photoOverride(item) { return PHOTO_OVERRIDES[item.part + '|' + item.colour] || null; }
function photoCandidates(item) {
  var stored = item.img || '';
  var bl = fallbackImg(item);
  var out = [];
  var pn = partNumOf(item);
  // Rebrickable's element photo is the exact part in the exact colour
  // WITH its print (element id = first lot-id segment, 6-7 digits;
  // MOC lots repeat the part number there, which is not an element).
  // It must come before the LDraw base-part render: v152 showed a
  // plain yellow head for printed head 3626bpr0500, which hides the
  // print he is hunting for. If Rebrickable has no such photo the
  // error handler simply walks to the next candidate.
  var idParts = String((item && item.id) || '').split('-');
  var elementId = (idParts.length > 2 && /^\d{6,7}$/.test(idParts[0]) && idParts[0] !== pn) ? idParts[0] : '';
  var rbElement = elementId ? 'https://cdn.rebrickable.com/media/parts/elements/' + elementId + '.jpg' : '';
  var ldraw = 'https://cdn.rebrickable.com/media/parts/ldraw/0/' + pn + '.png';
  var blGuess = '';
  var blc = brickLinkColourId(item);
  var blp = brickLinkPartNum(pn);
  if (blc !== undefined && blp) blGuess = 'https://img.bricklink.com/ItemImage/PN/' + blc + '/' + blp + '.png';
  [primaryImg(item), rbElement, stored, bl, blGuess, ldraw].forEach(function (u) { if (u && out.indexOf(u) < 0) out.push(u); });
  return out;
}

// LDraw colour codes for the display colours (from the LDraw library's
// own colour table, ldcfgalt.ldr — the file the 3D loader reads, so
// these are the codes the loader accepts). These are NOT the
// Rebrickable ids: Trans-Orange is 57 here, not Rebrickable 182; the
// greys are the bluish greys, 71/72; Trans-Brown is LDraw's
// Trans_Black (40). Unknown colours fall back to dark grey (72) — the
// shape is what matters for an any-colour lot.
var LDRAW_COLOUR = {
  'White': 15, 'Black': 0, 'Blue': 1, 'Red': 4, 'Dark Grey': 72,
  'Light Grey': 71, 'Tan': 19, 'Orange': 25, 'Yellow': 14, 'Lime Green': 27,
  'Clear': 47, 'Trans-Blue': 33, 'Trans-Brown': 40, 'Trans-Green': 34,
  'Trans-Orange': 57, 'Trans-Red': 36
};

// ---------- 3D part viewer (v3.15) ----------
// Tap a card photo and the part pops up as a live 3D model — drag to
// spin it, scroll or pinch to zoom, Top / Front / Side / Underside
// buttons for the flat views. No carousel: the photo on the card is
// the reference, the popup is the model. The model itself lives in
// model3d.js (Three.js + LDrawLoader); this file only asks for it, so
// the harness can stub show3DModel/hide3DModel without WebGL.
var viewerItem = null; // the lot the popup is showing
var viewerPart = null; // the part number the model was asked for
var viewerColourCode = null; // the LDraw code the model was asked for
var viewer3DTimeout = null;

// The phone back button (v3.18): opening the 3D view pushes a
// history entry, so Back closes the view instead of leaving the site.
// Closing with X / tap-outside / Escape pops that entry back off
// (history.back), and a popstate while the view is open closes it.
var viewerHistoryPushed = false;
function openViewer(item) {
  viewerItem = item;
  $('lightboxLabel').textContent = 'Part ' + partNumOf(item) + ' — ' + displayColour(item);
  $('lightbox').hidden = false;
  document.body.style.overflow = 'hidden';
  if (typeof window !== 'undefined' && window.history && window.history.pushState) {
    try { window.history.pushState({ bf3d: true }, ''); viewerHistoryPushed = true; } catch (e) { viewerHistoryPushed = false; }
  }
  show3DModel(item);
}

function show3DModel(item) {
  var part = partNumOf(item);
  var code = LDRAW_COLOUR[item.colour];
  if (code === undefined) code = 72; // any-colour lot: shape matters, not shade
  viewerPart = part;
  viewerColourCode = code;
  var statusEl = $('model3dStatus');
  if (statusEl) statusEl.textContent = 'Loading 3D viewer…';
  // The photo rides along so a part with no 3D model can show its
  // picture big in the popup instead (v3.21) — the colour-true photo
  // first (primaryImg), the other source if that one is dead.
  var photo = primaryImg(item);
  var photoFallback = (photo === (item.img || '')) ? fallbackImg(item) : (item.img || '');
  // The element id (first field of the item id) rides along too: the
  // print belongs to the element, not the design number (v3.23) — the
  // two 76382 torsos wear different prints, 973pau vs 973pas.
  var element = (item.id || '').split('-')[0];
  if (typeof window !== 'undefined' && window.BulkFinder3D) {
    window.BulkFinder3D.show(part, code, photo, photoFallback, element);
    return;
  }
  if (typeof window === 'undefined') return;
  // The 3D module loads in the background; it picks this up when ready.
  window.__bfPending3D = { part: part, colour: code, img: photo, fallback: photoFallback, element: element };
  if (viewer3DTimeout) clearTimeout(viewer3DTimeout);
  viewer3DTimeout = setTimeout(function () {
    if (!window.BulkFinder3D && viewerItem === item && statusEl) {
      statusEl.textContent = '3D viewer still loading — check connection and tap the photo again.';
    }
  }, 8000);
}

function hide3DModel() {
  if (typeof window !== 'undefined') window.__bfPending3D = null;
  if (viewer3DTimeout) { clearTimeout(viewer3DTimeout); viewer3DTimeout = null; }
  if (typeof window !== 'undefined' && window.BulkFinder3D) window.BulkFinder3D.hide();
}

/* ---------- Instructions viewer (v3.22) ---------- */
// The viewer itself lives in instructions.js (pdf.js rendering, lazy
// pages, scroll resume). It loads in the background; if a set is tapped
// before it arrives, the request waits in window.__bfPendingInstr and
// the module picks it up on load.
// Scroll position, per set — the viewer restores it on reopen.
function instrPosKey(setNum) { return 'bf:instrPos:' + setNum; }
// A LEGO instruction PDF, through the get-instructions proxy (LEGO's
// CDN blocks direct browser fetches and framing — see that function).
function instrPdfUrl(legoUrl) {
  return SUPABASE_URL + '/functions/v1/get-instructions?pdf=' + encodeURIComponent(legoUrl);
}
// LEGO's own instructions page for a set — the fallback when the
// in-app viewer can't load the PDFs.
function legoInstructionsUrl(setNum) {
  return 'https://www.lego.com/en-us/service/building-instructions/' + setNum;
}
function openInstructions(setNum, setName) {
  if (typeof window !== 'undefined' && window.BulkFinderInstructions) {
    window.BulkFinderInstructions.open(setNum, setName || setNum);
  } else if (typeof window !== 'undefined') {
    window.__bfPendingInstr = { set: setNum, name: setName || setNum };
  } else {
    return;
  }
  ensureBricksBtn();
}
// v3.84 — 📄 in the header (right of the camera) replaces the
// sidebar Instructions buttons. It shows only when exactly one
// (non-custom) set is selected; tapping it reopens the instructions
// at the saved scroll spot. Inside the viewer, "Bricks" replaces the
// old Build list toggle: it exits to the main brick-selecting view
// with every filter exactly as left.
function singleInstrSet() {
  if (selectedKeys.length !== 1) return null;
  var meta = findSet(selectedKeys[0]);
  if (!meta || isCustomBuild(meta)) return null;
  return meta;
}
function updateInstrBtn() {
  var b = $('instrBtn');
  if (b) b.hidden = !singleInstrSet();
}
function ensureBricksBtn() {
  var viewer = $('instrViewer');
  if (!viewer || buildToggleBtn) { if (buildToggleBtn) buildToggleBtn.textContent = 'Bricks'; return; }
  buildToggleBtn = document.createElement('button');
  buildToggleBtn.type = 'button';
  buildToggleBtn.className = 'instr-build-btn';
  buildToggleBtn.textContent = 'Bricks';
  buildToggleBtn.addEventListener('click', function () {
    if (window.BulkFinderInstructions) window.BulkFinderInstructions.close();
    renderSetView();
  });
  viewer.appendChild(buildToggleBtn);
}

/* ---------- Build list panel (v3.28) ----------
 * The store workflow: a set comes in, they flip through the
 * instructions and tap what the rebuild needs, then go dig bulk with
 * the list. The panel is a mini tracker down the left side of the
 * instructions viewer, grouped by type then colour — no endless
 * scroll, no PDF colour-reading (pixels can't tell a brick from a
 * plate). Every row has a small photo and + / − to add a need.
 * Needs ARE the tracker's remaining counts (changeRemaining), so when
 * they exit the instructions the main view shows exactly what is
 * still needed — no second list to keep in sync. "Mark all complete"
 * resets the set to all-found (asks first) and is the starting point
 * for a rebuild: everything starts as have-it, taps add the needs. */
var buildPanel = null;
var buildToggleBtn = null;
var buildSetNum = null;
var buildSetName = '';
var buildDirty = false;
// v3.29 — the panel's own All colours / All types filters. They are
// the source of truth across re-renders; a different set resets them
// (its colours and types differ), the same set keeps them.
var buildColourFilter = 'all';
var buildTypeFilter = 'all';
var buildColourSelectEl = null;
var buildTypeSelectEl = null;
function openBuildPanel(setNum, setName) {
  if (buildSetNum !== setNum) { buildColourFilter = 'all'; buildTypeFilter = 'all'; clearBuildRankHolds(); }
  buildSetNum = setNum;
  buildSetName = setName || setNum;
  var viewer = $('instrViewer');
  if (!viewer) return;
  if (!buildToggleBtn) {
    buildToggleBtn = document.createElement('button');
    buildToggleBtn.type = 'button';
    buildToggleBtn.className = 'instr-build-btn';
    buildToggleBtn.textContent = 'Build list';
    buildToggleBtn.addEventListener('click', function () { toggleBuildPanel(); });
    viewer.appendChild(buildToggleBtn);
  }
  if (!buildPanel) {
    buildPanel = document.createElement('div');
    buildPanel.className = 'instr-build-panel';
    viewer.appendChild(buildPanel);
  }
  // Wide screen: the list docks open next to the pages. Phone: it
  // starts closed under the Build list button.
  var narrow = (typeof window !== 'undefined' && window.innerWidth && window.innerWidth < 700);
  setBuildPanelOpen(!narrow);
  renderBuildPanel();
}
function setBuildPanelOpen(open) {
  var viewer = $('instrViewer');
  if (!viewer || !buildPanel) return;
  buildPanel.hidden = !open;
  // v3.66: the top button names where it takes you — panel open, it
  // reads Instructions (tap back to the pages); closed, Build list.
  if (buildToggleBtn) buildToggleBtn.textContent = open ? 'Instructions' : 'Build list';
  if (viewer.classList) viewer.classList.toggle('build-open', open);
}
function toggleBuildPanel() {
  if (!buildPanel) return;
  setBuildPanelOpen(buildPanel.hidden);
}
function renderBuildPanel() {
  if (!buildPanel || !buildSetNum) return;
  var inv = getInventory(buildSetNum);
  // v3.68: rows move between order groups on tap; keep the panel's
  // scroll spot instead of jumping back to the top on re-render.
  var keepScroll = buildPanel.scrollTop || 0;
  buildPanel.innerHTML = '';
  buildPanel.appendChild(el('h3', 'build-panel-title', 'Build list — ' + buildSetName));
  if (!inv) {
    buildPanel.appendChild(el('p', 'build-panel-need', 'No parts list for this set yet.'));
    buildPanel.scrollTop = keepScroll;
    return;
  }
  var lots = inv.items.map(function (lot) {
    var copy = {}; for (var k in lot) copy[k] = lot[k];
    copy.setKey = buildSetNum;
    return copy;
  });
  var totalNeed = 0;
  lots.forEach(function (lot) { totalNeed += remOf(lot); });
  buildPanel.appendChild(el('p', 'build-panel-need', totalNeed === 0 ? 'Nothing needed — everything is complete.' : 'Need ' + totalNeed + (totalNeed === 1 ? ' piece' : ' pieces')));
  // v3.29 — the same All colours / All types dropdowns as the main
  // view, but they filter this panel's rows. Raw types and exact
  // colours, matching the group headers below (not the main view's
  // folded display types or colour families). The "Need N pieces"
  // line above stays the whole set's total; the filters only narrow
  // which rows show, and Mark all complete still acts on the set.
  var filters = el('div', 'build-filters');
  buildColourSelectEl = document.createElement('select');
  buildColourSelectEl.setAttribute('aria-label', 'Filter build list by colour');
  buildColourSelectEl.addEventListener('change', function () { buildColourFilter = buildColourSelectEl.value; clearBuildRankHolds(); renderBuildPanel(); });
  buildTypeSelectEl = document.createElement('select');
  buildTypeSelectEl.setAttribute('aria-label', 'Filter build list by type');
  buildTypeSelectEl.addEventListener('change', function () { buildTypeFilter = buildTypeSelectEl.value; clearBuildRankHolds(); renderBuildPanel(); });
  filters.appendChild(buildColourSelectEl);
  filters.appendChild(buildTypeSelectEl);
  buildPanel.appendChild(filters);
  rebuildBuildFilterSelects(lots);
  var shown = lots.filter(function (lot) {
    // v3.90: build-list type filter matches every section the piece
    // belongs to (same multi-membership as the main dropdown).
    if (buildTypeFilter !== 'all' && sectionsOf(lot).indexOf(buildTypeFilter) < 0) return false;
    if (buildColourFilter !== 'all' && effectiveColour(lot) !== buildColourFilter) return false;
    return true;
  });
  if (!shown.length) {
    buildPanel.appendChild(el('p', 'build-no-match', 'No pieces match these filters.'));
  }
  // Group by type, then colour, in first-seen order. Raw types here
  // (itemCat), not the folded display types — a rebuild list must keep
  // its structure even when every lot of a type is already complete.
  // Grouped from `shown`, the filter's cut of the lots.
  var types = [];
  var byType = {};
  shown.forEach(function (lot) {
    var t = itemCat(lot);
    if (!byType[t]) { byType[t] = []; types.push(t); }
    byType[t].push(lot);
  });
  types.forEach(function (t) {
    buildPanel.appendChild(el('div', 'build-type', t));
    var colours = [];
    var byColour = {};
    byType[t].forEach(function (lot) {
      var c = effectiveColour(lot);
      if (!byColour[c]) { byColour[c] = []; colours.push(c); }
      byColour[c].push(lot);
    });
    colours.forEach(function (c) {
      buildPanel.appendChild(el('div', 'build-colour', c));
      // v3.68: stable sort by buildRowRank — original order kept
      // inside each rank, grouping/filters untouched.
      byColour[c].slice().sort(function (a, b) { return effectiveBuildRank(a) - effectiveBuildRank(b); })
        .forEach(function (lot) { buildPanel.appendChild(buildRow(lot)); });
    });
  });
  var closeBtn = el('button', 'btn btn-quiet build-mark-all', 'Close build list');
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', function () { setBuildPanelOpen(false); });
  buildPanel.appendChild(closeBtn);
  buildPanel.scrollTop = keepScroll;
}
function fillBuildFilterSelect(sel, allLabel, values, left, current) {
  sel.innerHTML = '';
  var optAll = el('option', null, allLabel);
  optAll.value = 'all';
  sel.appendChild(optAll);
  values.forEach(function (v) {
    var o = el('option', null, v + ' · ' + (left[v] || 0) + ' left');
    o.value = v;
    sel.appendChild(o);
  });
  // Keep the previous selection if this set still has it; a different
  // set (or a cleared need) falls back to All.
  sel.value = (current === 'all' || (left[current] !== undefined)) ? current : 'all';
}
function rebuildBuildFilterSelects(lots) {
  if (!buildColourSelectEl || !buildTypeSelectEl) return;
  var colourLeft = {};
  var typeLeft = {};
  lots.forEach(function (lot) {
    var c = effectiveColour(lot);
    colourLeft[c] = (colourLeft[c] || 0) + remOf(lot);
    sectionsOf(lot).forEach(function (t) {
      typeLeft[t] = (typeLeft[t] || 0) + remOf(lot);
    });
  });
  // Options in first-seen order, like the groups below. Every value
  // the set has is listed even at 0 left — the panel shows complete
  // lots too, so a filter must be able to pick them.
  fillBuildFilterSelect(buildColourSelectEl, 'All colors', Object.keys(colourLeft), colourLeft, buildColourFilter);
  fillBuildFilterSelect(buildTypeSelectEl, 'All types', Object.keys(typeLeft), typeLeft, buildTypeFilter);
  buildColourFilter = buildColourSelectEl.value;
  buildTypeFilter = buildTypeSelectEl.value;
}
function buildRow(lot) {
  var row = el('div', 'build-row');
  var rem = remOf(lot);
  if (rem === 0) row.className += ' need-none';
  var kst = kindaOn ? kindaStateFor(lot) : null;
  if (kst && kst.covered) row.className += ' kinda-covered';
  if (lot.img) {
    var img = document.createElement('img');
    img.src = lot.img; img.alt = '';
    img.addEventListener('error', function () { img.style.display = 'none'; });
    row.appendChild(img);
  }
  var text = el('div', 'build-row-text');
  text.appendChild(el('div', 'build-row-name', lot.name || ('Part ' + partNumOf(lot))));
  text.appendChild(el('div', 'build-row-meta', (lot.colour || '') + ' · Part ' + partNumOf(lot) + ' · ×' + lot.qty + ' in set'));
  if (kst && kst.badge) {
    var badge = el('button', 'kinda-badge bulk-kinda-badge build-kinda-badge' + (kst.covered ? ' kinda-badge-covered' : ''), kst.badge);
    badge.type = 'button';
    badge.disabled = !kst.covered;
    if (kst.covered) badge.addEventListener('click', function () {
      var beforeRank = effectiveBuildRank(lot);
      confirmAcceptKinda(lot, function () {
        if (buildRowRank(lot) !== beforeRank) holdBuildRank(lot, beforeRank);
        renderBuildPanel();
      });
    });
    text.appendChild(badge);
  }
  row.appendChild(text);
  row.appendChild(el('div', 'build-row-need', 'Need ' + rem));
  var minus = el('button', 'build-step-btn', '−');
  minus.type = 'button';
  minus.setAttribute('aria-label', 'One fewer needed');
  minus.disabled = rem === 0;
  minus.addEventListener('click', function () { buildStep(lot, -1); });
  var plus = el('button', 'build-step-btn', '+');
  plus.type = 'button';
  plus.setAttribute('aria-label', 'Need one more');
  plus.disabled = rem === lot.qty;
  plus.addEventListener('click', function () { buildStep(lot, +1); });
  row.appendChild(minus);
  if (kindaOn) {
    // v3.66: kinda in the build list, same as set cards — amber ≈+
    // above +, tap adds a placeholder, long-press removes one.
    var stack = el('div', 'build-plus-stack');
    var kbtn = el('button', 'build-kinda-btn', '≈+');
    kbtn.type = 'button';
    kbtn.setAttribute('aria-label', 'Add a semi-correct placeholder (hold to remove)');
    kbtn.disabled = rem === 0 || (kst && kst.covered);
    attachKindaPress(kbtn,
      function () { buildKindaTap(lot, +1); },
      function () { buildKindaTap(lot, -1); });
    stack.appendChild(kbtn);
    stack.appendChild(plus);
    row.appendChild(stack);
  } else {
    row.appendChild(plus);
  }
  return row;
}
function buildStep(lot, delta) {
  var beforeRank = effectiveBuildRank(lot);
  changeRemaining(lot, delta);
  buildDirty = true;
  // v3.72: counts update now, the row sinks/rises after ~2s.
  if (buildRowRank(lot) !== beforeRank) holdBuildRank(lot, beforeRank);
  renderBuildPanel();
}
function buildKindaTap(lot, delta) {
  var beforeRank = effectiveBuildRank(lot);
  changeKinda(lot, delta, function () {});
  if (buildRowRank(lot) !== beforeRank) holdBuildRank(lot, beforeRank);
  renderBuildPanel();
}
function markSetComplete(setNum) {
  var inv = getInventory(setNum);
  if (!inv) return;
  var map = {};
  inv.items.forEach(function (it) { map[it.id] = 0; });
  remainingBySet[setNum] = map;
  saveCounts(setNum, map);
  var meta = findSet(setNum);
  if (meta && meta.user_set_id) enqueueBulkSync(meta);
  buildDirty = true;
  renderSets();
  renderProgress();
  renderBuildPanel();
  renderSetView();
}
// The instructions viewer lives in its own module; it calls this hook
// when it closes, so the main view behind it shows the build edits.
window.__bfOnInstrClose = function () {
  if (!buildDirty) return;
  buildDirty = false;
  renderSetView();
};

function closeViewer() {
  viewerItem = null;
  viewerPart = null;
  viewerColourCode = null;
  hide3DModel();
  $('lightbox').hidden = true;
  document.body.style.overflow = '';
  if (viewerHistoryPushed) {
    viewerHistoryPushed = false;
    if (typeof window !== 'undefined' && window.history && window.history.back) {
      try { window.history.back(); } catch (e) {}
    }
  }
}

// ---------- background 3D preload (v3.16) ----------
// After a set is added, its parts' geometry downloads in the
// background so tapping a photo is instant later — the parts list
// shows at once and the 3D catches up behind it. The geometry is the
// public LDraw library (the same file for everyone), so it is cached
// in this browser, not uploaded to the account; the account holds the
// set and the counts. Progress is kept per device in bf:3dready so a
// refresh resumes where it left off instead of starting over.
var pendingPreloadSets = []; // set keys waiting on the 3D module to load

function ready3DKeys(setKey) {
  var all = LS.get('bf:3dready', {}) || {};
  return all[setKey] || [];
}

function mark3DReady(setKey, key) {
  var all = LS.get('bf:3dready', {}) || {};
  var list = all[setKey] || [];
  if (list.indexOf(key) === -1) {
    list.push(key);
    all[setKey] = list;
    LS.set('bf:3dready', all);
  }
}

function start3DPreload(setKey) {
  var inv = INVENTORIES[setKey];
  if (!inv || !inv.items) return;
  var ready = {};
  ready3DKeys(setKey).forEach(function (k) { ready[k] = true; });
  var items = [];
  var seen = {};
  inv.items.forEach(function (it) {
    var part = partNumOf(it);
    var code = LDRAW_COLOUR[it.colour];
    if (code === undefined) code = 72; // any-colour lot: shape matters, not shade
    var key = part + ':' + code;
    if (seen[key] || ready[key]) return;
    seen[key] = true;
    // The element rides along so the background download fetches the
    // printed file (973pau/973pas) for the torsos, not the plain one.
    items.push({ part: part, colour: code, key: key, setKey: setKey, element: (it.id || '').split('-')[0] });
  });
  if (!items.length) { updatePreloadStatus(); return; }
  if (typeof window === 'undefined' || !window.BulkFinder3D || !window.BulkFinder3D.queuePreload) {
    // The 3D module loads after this file; it fires bf3dready when it
    // arrives, and the listener below flushes these.
    if (pendingPreloadSets.indexOf(setKey) === -1) pendingPreloadSets.push(setKey);
    updatePreloadStatus();
    return;
  }
  window.BulkFinder3D.queuePreload(items, on3DProgress);
  updatePreloadStatus();
}

function flushPendingPreloads() {
  var keys = pendingPreloadSets.slice();
  pendingPreloadSets = [];
  keys.forEach(function (k) { start3DPreload(k); });
}

function on3DProgress(done, total, running, key, setKey) {
  if (key && setKey) mark3DReady(setKey, key);
  updatePreloadStatus();
}

function updatePreloadStatus() {
  var el = $('preloadStatus');
  if (!el) return;
  var st = (typeof window !== 'undefined' && window.BulkFinder3D && window.BulkFinder3D.preloadState)
    ? window.BulkFinder3D.preloadState() : null;
  if (!st || !st.total) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = st.running
    ? '3D models downloading: ' + st.done + '/' + st.total
    : '3D models ready: ' + st.done + '/' + st.total;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('bf3dready', flushPendingPreloads);
}

function buildCard(item) {
  var rem = remOf(item);
  var card = el('article', 'card' + (rem === 0 ? ' done' : ''));
  card.dataset.key = cardKeyFor(item);
  card.dataset.section = viewSectionFor(item);
  card._item = item;
  viewRenderedKeys[card.dataset.key] = true;
  if (kindaOn) {
    var kst = kindaStateFor(item);
    if (kst.covered) card.classList.add('kinda-covered');
    // v3.70: covered cards show the orange outline only — no bubble
    // (the section heading says it, in multi-set views too — v3.94
    // restored the sections there). Semi-covered keeps its fraction.
    if (kst.kinda > 0 && !kst.covered) {
      var badge = el('button', 'kinda-badge', kst.badge);
      badge.type = 'button';
      badge.disabled = true;
      badge.setAttribute('aria-label', kst.badge);
      card.appendChild(badge);
    }
  }

  // v3.43 — hold a card to Bottom it into Find later (or take it back
  // out). The hold must cancel on real movement (scroll stays
  // scroll), and a hold on a counter button never starts one.
  // v3.72 audit: Joseph's hold stopped working on the phone. The
  // timer was 500ms — exactly Android's long-press threshold — so
  // the OS context menu / text selection / image callout could
  // pointercancel the gesture before (or as) the timer fired, and
  // pointerleave cancelled spuriously when the finger drifted over
  // a child element. Now: 450ms, contextmenu during a hold fires
  // the confirm as a deduped fallback, no pointerleave cancel,
  // 14px movement threshold, and the card shows an arming outline
  // while the hold registers (CSS also kills selection/callout).
  var lpTimer = null, lpX = 0, lpY = 0, lpPointerId = null;
  function lpCancel() {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    lpPointerId = null;
    card.classList.remove('lp-arming');
  }
  function lpMine(e) {
    return lpPointerId === null || lpPointerId === undefined ||
      e.pointerId === undefined || e.pointerId === lpPointerId;
  }
  function lpFire() {
    if (!lpTimer) return;
    clearTimeout(lpTimer); lpTimer = null; lpPointerId = null;
    card.classList.remove('lp-arming');
    card._lpSuppress = true;
    setTimeout(function () { card._lpSuppress = false; }, 1000);
    // The confirm opens under the finger: the click that follows
    // pointerup would land on the overlay and dismiss it at once,
    // so overlay clicks are ignored for a beat after a hold.
    confirmGuardUntil = Date.now() + 400;
    var pk = partKeyOf(item);
    var bottomed = isBottomed(pk);
    showConfirm({
      title: 'Bottom?',
      message: bottomed ? 'Take this piece out of Find later and back into the main list?' : 'Move this piece to Find later at the bottom of the list?',
      confirmLabel: bottomed ? 'Take out of Find later' : 'Move to Find later',
      danger: false,
      onConfirm: function () { setBottomed(pk, !bottomed); renderSetView(); }
    });
  }
  card.addEventListener('pointerdown', function (e) {
    if (lpTimer) return; // second finger never restarts the hold
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('button')) return;
    if (e.button !== undefined && e.button !== 0) return;
    lpX = e.clientX || 0; lpY = e.clientY || 0;
    lpPointerId = e.pointerId;
    card.classList.add('lp-arming');
    lpTimer = setTimeout(lpFire, LONG_PRESS_MS);
  });
  card.addEventListener('pointermove', function (e) {
    if (!lpTimer || !lpMine(e)) return;
    var dx = (e.clientX || 0) - lpX, dy = (e.clientY || 0) - lpY;
    if (dx * dx + dy * dy > 196) lpCancel();
  });
  card.addEventListener('pointerup', function (e) { if (lpMine(e)) lpCancel(); });
  card.addEventListener('pointercancel', function (e) { if (lpMine(e)) lpCancel(); });
  // Android fires contextmenu on a long hold — that IS the hold
  // signal there, so it opens the confirm (deduped with the timer)
  // instead of the browser menu ever showing on a card.
  card.addEventListener('contextmenu', function (e) { e.preventDefault(); lpFire(); });

  var photo = el('div', 'photo');
  var img = document.createElement('img');
  // v3.53 — the photo is the colour-true one (primaryImg): a MOC lot
  // whose stored image is Rebrickable's generic part photo shows
  // BrickLink's photo of the same part in the same colour instead.
  // A dead image walks the candidates in order — the other source
  // next — and only when every candidate is dead shows the part
  // number in its place (LEGO has no 192x192 photo for some elements
  // — parts 2456, 43093, 6587, 3749, 48183 — and part 85418's Peeron
  // photo is a plain-http link the browser blocks as mixed content).
  var photoUrls = photoCandidates(item);
  var photoIdx = 0;
  img.src = photoUrls[0] || '';
  img.alt = ''; // no part names anywhere, photos speak for themselves
  img.loading = 'lazy';
  img.className = photoClassFor(effectiveColour(item)).trim();
  img.draggable = false; // v3.72: a hold must not become an image drag
  img.addEventListener('error', function () {
    photoIdx++;
    if (photoIdx < photoUrls.length && img.src !== photoUrls[photoIdx]) { img.src = photoUrls[photoIdx]; return; }
    img.style.display = 'none';
    markNoPhoto(item);
    photo.appendChild(el('div', 'photo-fallback', 'Part ' + partNumOf(item)));
  });
  // Tap the photo (not the counter) to open the carousel of reference
  // photos for this part. A tap right after a long-press hold is the
  // same finger lifting — swallow it, the confirm is the response.
  photo.style.cursor = 'pointer';
  photo.addEventListener('click', function () { if (card._lpSuppress) { card._lpSuppress = false; return; } openViewer(item); });
  photo.appendChild(img);
  card.appendChild(photo);

  card.appendChild(el('div', 'qty', '×' + item.qty));
  card.appendChild(el('div', 'dim', item.dim));
  card.appendChild(el('div', 'colour', displayColour(item)));
  card.appendChild(el('div', 'partnum', 'Part ' + partNumOf(item)));
  // Imported sets carry the Rebrickable part name — handy for a set he
  // hasn't hunted before. The 8961-1 list has no names, so it stays photo-only.
  if (item.name) {
    var nm = el('div', 'partname', item.name);
    nm.title = item.name;
    card.appendChild(nm);
  }

  var counter = el('div', 'counter' + (kindaOn ? ' counter-kinda' : ''));
  var minus = el('button', 'counter-minus', '−');
  minus.type = 'button';
  minus.setAttribute('aria-label', 'One fewer still needed');
  minus.disabled = rem === 0;
  minus.addEventListener('click', function () { onFoundTap(item); });
  var plus = el('button', 'counter-plus', '+');
  plus.type = 'button';
  plus.setAttribute('aria-label', 'Undo one found piece');
  plus.disabled = rem === item.qty;
  plus.addEventListener('click', function () { changeRemaining(item, +1); });
  var left = el('span', 'left', leftText(item));
  counter.appendChild(minus);
  counter.appendChild(left);
  if (kindaOn) {
    var stack = el('div', 'counter-plus-stack');
    var kindaBtn = el('button', 'kinda-btn', '≈+');
    kindaBtn.type = 'button';
    var kst2 = kindaStateFor(item);
    kindaBtn.setAttribute('aria-label', kst2.covered
      ? 'Covered by kinda — tap to accept placeholders (hold to remove one)'
      : 'Found a semi-correct placeholder piece (hold to remove one)');
    kindaBtn.title = kst2.covered
      ? 'Covered by kinda — tap to accept placeholders, hold to remove one'
      : 'Kinda: semi-correct piece found — hold to remove one';
    kindaBtn.disabled = kst2.left === 0;
    attachKindaPress(kindaBtn,
      function () {
        // v3.70: no covered bubble to tap, so tapping \u2248+ on a
        // fully covered card is the accept action.
        if (kindaStateFor(item).covered) confirmAcceptKinda(item);
        else changeKinda(item, +1);
      },
      function () { changeKinda(item, -1); });
    stack.appendChild(kindaBtn);
    stack.appendChild(plus);
    counter.appendChild(stack);
  } else {
    counter.appendChild(plus);
  }
  card.appendChild(counter);
  return card;
}

// v3.29/v3.32 — a card in the All view shows the piece's grand total
// across every selected set, not just its own set's numbers: one physical
// piece can be needed by several sets, and the number on the card is
// the whole hunt for that piece. Since v3.32 the card IS the merged
// piece, so this sum is the card's own total. A part in a single set
// is unchanged (the sum is just that lot). The buttons stay per-set —
// minus routes through the hunting preference / chooser, plus undoes
// the most recent find for the piece.
function combinedLeft(item) {
  // A merged card's grand total is its own lots — a group can span flat
  // keys, so summing by one key would miss the lots riding along.
  if (item.merged) return { rem: remOf(item), qty: item.qty };
  var pk = partKeyOf(item);
  var rem = 0, qty = 0;
  items.forEach(function (it) {
    if (partKeyOf(it) !== pk) return;
    rem += remOf(it);
    qty += it.qty;
  });
  return { rem: rem, qty: qty };
}
function leftText(item) {
  var c = combinedLeft(item);
  return c.rem === 0 ? '✓ 0 of ' + c.qty + ' — done' : c.rem + ' of ' + c.qty + ' left';
}

// The set a merged card's most recent find went to, per piece — the
// plus button undoes that find, not the first set's lot.
var lastMinusSet = {};

// The first lot of this merged card in a set that still has room to undo
// (a find was taken from it), or null.
function lotWithRoom(setKey, mergedItem) {
  var out = null;
  (mergedItem.lots || []).forEach(function (lr) {
    if (out || lr.setKey !== setKey) return;
    var lot = lotRecord(lr.setKey, lr.id);
    if (lot && remOf(lot) < lot.qty) out = lot;
  });
  return out;
}

// Which lot a merged card's plus undoes: the set of the last find
// first, then the hunting preference's set, then the first lot with
// room — so the undo always lands where a find came from.
function undoTargetFor(mergedItem) {
  var pk = partKeyOf(mergedItem);
  var tryKeys = [];
  if (lastMinusSet[pk]) tryKeys.push(lastMinusSet[pk]);
  var pref = loadHuntPrefs()[pk];
  if (pref && tryKeys.indexOf(pref) < 0) tryKeys.push(pref);
  mergedItem.lots.forEach(function (lot) {
    if (tryKeys.indexOf(lot.setKey) < 0) tryKeys.push(lot.setKey);
  });
  for (var i = 0; i < tryKeys.length; i++) {
    var lot = lotWithRoom(tryKeys[i], mergedItem);
    if (lot) return lot;
  }
  return null;
}

// Pieces of this piece still to find in one set — every lot of the
// merged group in that set, not just the lots sharing one flat key
// (an any-colour lot sits in the Black group but keys as part|).
function setRemForPart(setKey, lot) {
  var total = 0;
  var inv = getInventory(setKey);
  if (!inv) return 0;
  var card = selectedKeys.length > 1 ? viewItemForCard(lot) : null;
  var groupIds = null;
  if (card && card.merged) {
    groupIds = {};
    card.lots.forEach(function (lr) { if (lr.setKey === setKey) groupIds[lr.id] = true; });
  }
  inv.items.forEach(function (l) {
    var inGroup = groupIds ? !!groupIds[l.id] : (partKeyOf(l) === partKeyOf(lot));
    if (!inGroup) return;
    var copy = {};
    for (var k in l) copy[k] = l[k];
    copy.setKey = setKey;
    total += remOf(copy);
  });
  return total;
}

// One tap: device first, cloud second. Never wipes local on sync failure.

/* Undo (v4.03): ↩️ top-right undoes the last add/subtract move
 * (found-count change or kinda change), plays the LEGO breaking
 * sound Joseph picked, re-renders, and centers the undone card.
 * Stack is session-only; undo itself is not recorded. */
var undoStack = [];
var undoing = false;
function recordUndo(entry) {
  if (undoing) return;
  undoStack.push(entry);
  if (undoStack.length > 50) undoStack.shift();
  updateUndoBtn();
}
function updateUndoBtn() {
  var b = (typeof document !== 'undefined') && document.getElementById('undoBtn');
  if (b) { b.disabled = !undoStack.length; b.style.opacity = undoStack.length ? '1' : '0.35'; }
}
function doUndo() {
  var e = undoStack.pop();
  updateUndoBtn();
  if (!e) return;
  undoing = true;
  try {
    if (e.kind === 'remaining') {
      var lot = lotRecord(e.setKey, e.id);
      if (lot) { lot.setKey = e.setKey; changeRemaining(lot, -e.delta, { silent: true }); }
    } else if (e.kind === 'kinda') {
      var lot2 = lotRecord(e.setKey, e.id);
      if (lot2) { lot2.setKey = e.setKey; setRawKinda(lot2, e.before); }
    }
  } finally { undoing = false; }
  playUndoSound();
  if (bulkViewId) renderBulkViewPreservingScroll();
  else if (selectedKeys.length) renderSetView();
  setTimeout(function () {
    var card = document.querySelector('.card[data-key="' + CSS.escape(e.cardKey || '') + '"]');
    if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.style.outline = '3px solid #f5c518'; setTimeout(function(){ card.style.outline=''; }, 1600); }
  }, 80);
}
function changeRemaining(item, delta, opts) {
  if (item.merged) {
    // A merged card has no lot of its own: minus routes through the
    // hunting preference / chooser, plus undoes the most recent find.
    if (delta < 0) { onFoundTap(item); return; }
    var target = undoTargetFor(item);
    if (target) changeRemaining(target, +1);
    return;
  }
  var rem = remOf(item);
  var next = Math.max(0, Math.min(item.qty, rem + delta));
  if (next === rem) return;
  // A find plays the stud tick — except the tap that finishes the lot,
  // which plays the minikit jingle instead, so the two never overlap.
  // Completion is per lot in its own set: the same part does not need
  // to be finished in the other sets.
  if (delta < 0 && !(opts && opts.silent)) { if (next === 0) playMinikitSound(); else playStudSound(); }
  if (!remainingBySet[item.setKey]) remainingBySet[item.setKey] = {};
  remainingBySet[item.setKey][item.id] = next;
  saveCounts(item.setKey, remainingBySet[item.setKey]);
  updateCardUI(item);
  renderProgress();
  renderSets(); // sidebar "X of 430 found" must move on the same tap
  var meta = findSet(item.setKey);
  // Queue the effective delta (after clamping), not the requested
  // one: the cloud applies it to its own current value (v3.63).
  if (meta) enqueuePartSync(meta, item, next - rem);
  recordUndo({ kind: 'remaining', setKey: item.setKey, id: item.id, delta: next - rem, cardKey: cardKeyFor(viewItemForCard(item)) });
}

/* ---------- Hunting preference (v3.28) ----------
 * In the All view one physical piece can be needed by several sets.
 * Tapping minus on a card asks which set it goes to — unless the
 * answer is already known:
 * - one set still needs it: no popup, it just goes down there;
 * - two or more: a chooser pops up with a Hunting preference at the
 *   top. Pick a set and finds of that piece keep going there until
 *   that set's need for the piece is complete; then the preference
 *   clears and the next find asks again (or goes straight down if
 *   only one set is left needing it). The preference is per piece
 *   (part number + colour), saved on this device. */
function loadHuntPrefs() { return LS.get('bf:huntPrefs', {}); }
function saveHuntPrefs(prefs) { LS.set('bf:huntPrefs', prefs); }
function partKeyOf(item) { return partNumOf(item) + '|' + (item.colour || ''); }

// Lots in the selected sets that still need this exact piece — one
// entry per set, with the set's total need for the piece (a set can
// hold the same part in two lots; the chooser must not list it twice).
// The piece is the merged card's whole group, so an any-colour lot
// riding on the Black card is found through the card's lots, not a
// flat part|colour key.
function setsNeedingPart(item) {
  var target = item.merged ? item : viewItemForCard(item);
  var refs = target.merged ? target.lots : [{ setKey: item.setKey, id: item.id }];
  var out = [];
  var bySet = {};
  refs.forEach(function (lr) {
    var lot = lotRecord(lr.setKey, lr.id);
    if (!lot) return;
    var copy = {};
    for (var k in lot) copy[k] = lot[k];
    copy.setKey = lr.setKey;
    var rem = remOf(copy);
    if (rem <= 0) return;
    var entry = bySet[lr.setKey];
    if (!entry) {
      var meta = findSet(lr.setKey);
      entry = { setKey: lr.setKey, setName: (meta && meta.set_name) || lr.setKey, lot: copy, rem: 0 };
      bySet[lr.setKey] = entry;
      out.push(entry);
    }
    entry.rem += rem;
  });
  return out;
}

var huntChooser = null;
var huntChoiceList = null;
var huntChooserItem = null;
function hideHuntChooser() {
  if (huntChooser) huntChooser.hidden = true;
  huntChooserItem = null;
}
function applyFoundTo(candidate) {
  // One find credited to this set's lot of the piece.
  changeRemaining(candidate.lot, -1);
  // The hunting preference and the undo target are keyed by the merged
  // card, not the raw lot: an any-colour lot keys as part| but rides on
  // the Black card, so the raw key would never match again.
  var mk = selectedKeys.length > 1 ? partKeyOf(viewItemForCard(candidate.lot)) : partKeyOf(candidate.lot);
  lastMinusSet[mk] = candidate.setKey;
  // Preference spent once that SET's need for the piece is complete
  // (all its lots of the piece), not just the one lot.
  if (setRemForPart(candidate.setKey, candidate.lot) === 0) {
    var prefs = loadHuntPrefs();
    if (prefs[mk]) { delete prefs[mk]; saveHuntPrefs(prefs); }
  }
}
function showHuntChooser(item, candidates) {
  huntChooserItem = item;
  if (!huntChooser) {
    var overlay = document.createElement('div');
    overlay.className = 'confirm-modal hunt-chooser';
    overlay.hidden = true;
    var box = document.createElement('div');
    box.className = 'confirm-box';
    var title = document.createElement('h3');
    title.textContent = 'Which set is this piece for?';
    box.appendChild(title);
    var sub = document.createElement('p');
    sub.textContent = 'This piece is still needed by more than one set.';
    box.appendChild(sub);
    var prefLabel = document.createElement('div');
    prefLabel.className = 'hunt-pref-label';
    prefLabel.textContent = 'Hunting preference';
    box.appendChild(prefLabel);
    huntChoiceList = document.createElement('div');
    box.appendChild(huntChoiceList);
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'btn'; cancel.textContent = 'Cancel';
    cancel.addEventListener('click', hideHuntChooser);
    box.appendChild(cancel);
    overlay.appendChild(box);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) hideHuntChooser(); });
    document.body.appendChild(overlay);
    huntChooser = overlay;
  }
  huntChoiceList.innerHTML = '';
  candidates.forEach(function (c) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'hunt-choice';
    btn.textContent = c.setName;
    var need = document.createElement('span');
    need.className = 'hunt-need';
    need.textContent = 'needs ' + c.rem;
    btn.appendChild(need);
    btn.addEventListener('click', function () {
      var prefs = loadHuntPrefs();
      prefs[partKeyOf(item)] = c.setKey;
      saveHuntPrefs(prefs);
      hideHuntChooser();
      applyFoundTo(c);
    });
    huntChoiceList.appendChild(btn);
  });
  huntChooser.hidden = false;
}

// Minus tap: the piece may be needed by several sets in the All view.
function onFoundTap(item) {
  if (selectedKeys.length <= 1) { changeRemaining(item, -1); return; }
  var candidates = setsNeedingPart(item);
  if (!candidates.length) return; // nothing left to find (button is disabled)
  if (candidates.length === 1) { applyFoundTo(candidates[0]); return; }
  var pk = partKeyOf(item);
  var pref = loadHuntPrefs()[pk];
  if (pref) {
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i].setKey === pref) { applyFoundTo(candidates[i]); return; }
    }
  }
  showHuntChooser(item, candidates);
}

function updateCardUI(item) {
  rebuildCatCounts(); // the tap may have opened or closed a folded section
  // One card per like piece in a multi-set view (v3.32), so one refresh
  // moves its grand total — no sibling cards to chase anymore.
  updateOneCard(item);
  var colourBefore = colourFilter, typeBefore = typeFilter;
  rebuildColourSelect();
  rebuildTypeSelect();
  // v3.67 audit: if the tap emptied the selected colour/type, the
  // dropdowns reset to All — re-render so the list matches them
  // instead of staying filtered by a value no longer selected.
  if ((colourFilter !== colourBefore || typeFilter !== typeBefore) && !bulkViewId) renderSetView();
}
function updateOneCard(item) {
  // The card this tap belongs to: in a multi-set view a raw lot
  // resolves to its merged card, whose numbers are the grand totals.
  var view = viewItemForCard(item);
  var rem = remOf(view);
  var card = document.querySelector('.card[data-key="' + CSS.escape(cardKeyFor(view)) + '"]');
  if (!card) {
    // Not rendered yet: if it sits in a pending queue, move it to
    // the queue its kinda state now belongs in, in sort order.
    var targetSec = viewSectionFor(view);
    SECTION_ORDER.forEach(function (sec) {
      var q = pendingFor(sec);
      for (var i = q.length - 1; i >= 0; i--) {
        if (cardKeyFor(q[i]) === cardKeyFor(view)) {
          var moved = q.splice(i, 1)[0];
          // v3.71: a tap that moves an unrendered card out of the
          // status filter drops it from its queue entirely — it
          // must not render later under Still needed/Done.
          if (!cardVisibleInView(view)) { /* dropped */ }
          else if (sec !== targetSec) {
            var tq = pendingFor(targetSec);
            tq.push(moved);
            var sorted = sortViewList(tq);
            tq.length = 0;
            sorted.forEach(function (x) { tq.push(x); });
          } else {
            q.splice(i, 0, moved);
          }
        }
      }
    });
    return; // card hidden by the current filter; progress still updated
  }
  card.classList.toggle('done', rem === 0);
  var left = card.querySelector('.left');
  if (left) left.textContent = leftText(view);
  var minusBtn = card.querySelector('.counter-minus');
  var plusBtn = card.querySelector('.counter-plus');
  if (minusBtn) minusBtn.disabled = rem === 0;
  if (plusBtn) plusBtn.disabled = rem === view.qty;
  if (kindaOn) {
    var kst = kindaStateFor(view);
    card.classList.toggle('kinda-covered', kst.covered);
    var kindaBtn = card.querySelector('.kinda-btn');
    if (kindaBtn) kindaBtn.disabled = kst.left === 0;
    if (kindaBtn) {
      kindaBtn.setAttribute('aria-label', kst.covered
        ? 'Covered by kinda — tap to accept placeholders (hold to remove one)'
        : 'Found a semi-correct placeholder piece (hold to remove one)');
      kindaBtn.title = kst.covered
        ? 'Covered by kinda — tap to accept placeholders, hold to remove one'
        : 'Kinda: semi-correct piece found — hold to remove one';
    }
    var badge = card.querySelector('.kinda-badge');
    // v3.70: fraction bubble only while semi-covered; covered is
    // outline-only (section heading says it, multi-set too — v3.94),
    // so the bubble comes off when coverage completes.
    if (kst.kinda > 0 && !kst.covered) {
      if (!badge) {
        badge = el('button', 'kinda-badge', kst.badge);
        badge.type = 'button';
        card.appendChild(badge);
      }
      badge.textContent = kst.badge;
      badge.disabled = true;
      badge.classList.remove('kinda-badge-covered');
      badge.setAttribute('aria-label', kst.badge);
    } else if (badge && badge.parentNode) {
      badge.parentNode.removeChild(badge);
    } else if (badge && badge.remove) badge.remove();
  }
  // v3.72: relocation (section change, or hiding when the tap moved
  // the card out of the active filters — done under Still needed)
  // waits ~2s so another tap can land first; each tap resets the
  // timer. Counts/badge/outline above already updated. A card
  // coming back into view shows at once.
  var newSec = viewSectionFor(view);
  var visible = cardVisibleInView(view);
  var hiddenNow = card.style.display === 'none';
  var needsMove = !bulkViewId &&
    ((card.dataset.section && card.dataset.section !== newSec) || (!visible && !hiddenNow));
  var moveKey = cardKeyFor(view);
  if (needsMove) {
    if (pendingSectionMoves[moveKey]) clearTimeout(pendingSectionMoves[moveKey]);
    pendingSectionMoves[moveKey] = setTimeout(function () {
      delete pendingSectionMoves[moveKey];
      var c = document.querySelector('.card[data-key="' + CSS.escape(moveKey) + '"]');
      if (c) applyCardPlacement(c, viewItemForCard(c._item || view));
    }, SECTION_MOVE_DELAY_MS);
  } else {
    if (pendingSectionMoves[moveKey]) {
      clearTimeout(pendingSectionMoves[moveKey]);
      delete pendingSectionMoves[moveKey];
    }
    applyCardPlacement(card, view);
  }
}

// Put a rendered card where its current state belongs: hide it if
// the filters exclude it (Find later included, v3.71; dropping its
// section heading if it was the last visible card), else move it to
// its section's grid at its sorted spot among rendered cards.
function applyCardPlacement(card, view) {
  if (!cardVisibleInView(view)) {
    card.style.display = 'none';
    pruneEmptySection(card.dataset.section);
  } else if (card.style.display === 'none') card.style.display = '';
  var newSec = viewSectionFor(view);
  if (card.dataset.section && card.dataset.section !== newSec && !bulkViewId) {
    var oldSec = card.dataset.section;
    card.dataset.section = newSec;
    var grid = ensureSectionGrid(newSec);
    var before = null;
    var kids = grid.children || [];
    for (var i = 0; i < kids.length; i++) {
      var other = kids[i]._item;
      if (!other || kids[i] === card) continue;
      if (sortViewList([view, other])[0] === other) { before = kids[i]; break; }
    }
    if (before) grid.insertBefore(card, before);
    else grid.appendChild(card);
    pruneEmptySection(oldSec);
    if (card.style.display === 'none') pruneEmptySection(newSec);
    if (viewSentinel) $('setView').appendChild(viewSentinel);
  }
}
/* ---------- Sidebar ---------- */
function setImageUrl(setMeta) {
  if (setMeta.set_img_url) return setMeta.set_img_url;
  var inv = getInventory(setMeta.set_num);
  return (inv && inv.set_img_url) || null;
}

// Percent complete for one set, by pieces found.
function setPercent(setMeta) {
  var counts = LS.get(countsKey(setMeta.set_num), null);
  var inv = getInventory(setMeta.set_num);
  if (!inv || !setMeta.total_parts) return '0%';
  var found = 0, kinda = 0;
  var kmap = kindaOn ? loadKinda(setMeta.set_num) : {};
  inv.items.forEach(function (it) {
    var rem = (counts && typeof counts[it.id] === 'number') ? counts[it.id] : it.qty;
    found += (it.qty - rem);
    kinda += Math.min(kmap[it.id] || 0, rem);
  });
  // Floored, not rounded (v3.29): 100% means truly complete — one
  // piece back on the need list must drop the number to 99%. Rounded,
  // 429 of 430 still read 100% and the sidebar never moved.
  var real = Math.floor((found / setMeta.total_parts) * 100);
  // v3.66: with placeholders in play, show real / with-kinda, e.g.
  // "75% / 95%". No kinda (or toggle off) keeps the single number.
  if (!kinda) return real + '%';
  var withKinda = Math.min(100, Math.floor(((found + kinda) / setMeta.total_parts) * 100));
  return real + '% / ' + withKinda + '%';
}

/* ---------- Delete a set (v3.28) ----------
 * The X on a My sets row asks once, then wipes the set everywhere:
 * local list + counts + instructions position + cloud ids + hunting
 * prefs + queued sync ops, and the cloud user_sets + set_parts rows.
 * The shared set_inventories cache stays — re-adding the set later is
 * instant. If the cloud wipe can't run (offline, or the delete fails),
 * a tombstone is saved and the wipe is retried on the next sync; the
 * pull skips tombstoned sets so a deleted set can never come back. */
function deletedSets() { return LS.get('bf:deletedSets', {}); }
function saveDeletedSets(map) { LS.set('bf:deletedSets', map); }

async function deleteCloudSet(userSetId) {
  if (!sb || !user || !userSetId) return false;
  try {
    var parts = await sb.from('set_parts').delete().eq('user_set_id', userSetId);
    if (parts.error) return false;
    var row = await sb.from('user_sets').delete().eq('id', userSetId).eq('user_id', user.id);
    if (row.error) return false;
    return true;
  } catch (e) { return false; }
}

async function retryDeletedSets() {
  if (!sb || !user) return;
  var tombs = deletedSets();
  var ids = Object.keys(tombs);
  if (!ids.length) return;
  var left = {};
  for (var i = 0; i < ids.length; i++) {
    var ok = await deleteCloudSet(ids[i]);
    if (!ok) left[ids[i]] = tombs[ids[i]];
  }
  saveDeletedSets(left);
}

async function deleteSet(meta) {
  var key = meta.key || meta.set_num;
  var setNum = meta.set_num || meta.key;
  var userSetId = meta.user_set_id || (cloudIds()[setNum] || null);
  // Local wipe first: the set is gone from this device either way.
  sets = sets.filter(function (s) { return (s.key || s.set_num) !== key; });
  saveLocalSets(sets);
  LS.remove(countsKey(setNum));
  LS.remove(kindaKey(setNum));
  LS.remove('bf:kindaCloudSeen:' + setNum);
  delete kindaBySet[setNum];
  LS.remove(instrPosKey(setNum));
  var ids = cloudIds();
  if (ids[setNum]) { delete ids[setNum]; saveCloudIds(ids); }
  var prefs = loadHuntPrefs();
  var prefsChanged = false;
  Object.keys(prefs).forEach(function (pk) { if (prefs[pk] === key) { delete prefs[pk]; prefsChanged = true; } });
  if (prefsChanged) saveHuntPrefs(prefs);
  if (userSetId) {
    saveOutbox(outbox().filter(function (op) { return op.user_set_id !== userSetId; }));
  }
  // Cloud wipe, best effort; a tombstone retries it later.
  if (userSetId) {
    var wiped = await deleteCloudSet(userSetId);
    if (!wiped) {
      var tombs = deletedSets();
      tombs[userSetId] = { set_num: setNum };
      saveDeletedSets(tombs);
    }
  }
  // Selection fallback: another selected set takes over, or the first
  // set in the list; nothing left means the empty state.
  selectedKeys = selectedKeys.filter(function (k) { return k !== key; });
  saveSelectedKeys();
  if (activeSetKey === key) {
    activeSetKey = selectedKeys.length ? selectedKeys[0] : (sets.length ? sets[0].key : null);
    if (activeSetKey) LS.set('bf:activeSet', activeSetKey);
    else LS.remove('bf:activeSet');
  }
  if (selectedKeys.length) loadSelected();
  else { items = []; remainingBySet = {}; }
  renderSets();
  renderSetView();
  updateSyncStatus();
}

/* ---------- Custom builds: tap the title to rename it in place ----------
 * The title swaps for an input; Enter or leaving the field saves it to
 * the account (the user_sets upsert keys on the MOC number) and to this
 * device. Escape, or an empty name, keeps the old title. */
function startRenameCustomTitle(nameDiv, s) {
  if (!nameDiv) return;
  var input = document.createElement('input');
  input.type = 'text';
  input.className = 'custom-title-input';
  input.value = s.set_name || '';
  input.setAttribute('aria-label', 'Rename custom build');
  var done = false;
  function commit(save) {
    if (done) return;
    done = true;
    var next = save ? input.value.trim() : (s.set_name || '');
    nameDiv.innerHTML = '';
    nameDiv.textContent = next || s.set_name || s.set_num;
    if (save && next && next !== s.set_name) renameCustomBuild(s, next);
  }
  input.addEventListener('click', function (e) { e.stopPropagation(); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') commit(true);
    else if (e.key === 'Escape') commit(false);
  });
  input.addEventListener('blur', function () { commit(true); });
  nameDiv.innerHTML = '';
  nameDiv.appendChild(input);
  if (input.focus) input.focus();
  if (input.select) input.select();
}

async function renameCustomBuild(s, next) {
  s.set_name = next;
  var local = localSets();
  local.forEach(function (m) { if (m.key === s.key || m.set_num === s.set_num) m.set_name = next; });
  saveLocalSets(local);
  if (user && sb) {
    await createCloudSet({ set_num: s.set_num, set_name: next, total_parts: s.total_parts, total_lots: s.total_lots });
  }
  renderSets();
  if (activeSetKey === s.key) renderSetView();
}

/* ---------- Custom builds: MOC photos (v3.55) ----------
 * A MOC has no set photo: the CSV import carries no image, and the
 * app can't ask Rebrickable for one (no MOC API, no scraping). The
 * lookup-moc-photo function fills it in — by default from
 * Rebrickable's own public image CDN (cdn.rebrickable.com/media/mocs/
 * moc-<number>.jpg, the same server the app already hotlinks for
 * regular set photos; the function only HEAD-checks that the photo
 * exists). No key, no search engine. Switching to Google's official
 * image-search API is one env var on the function (PHOTO_PROVIDER=
 * google + GOOGLE_API_KEY + GOOGLE_CX secrets) — the app never
 * changes, and Google also returns the set name from the page title.
 *
 * Two calls per photo, both through the function: a lookup (nothing
 * saved, so a wrong result costs nothing) and then a save, which
 * writes set_inventories.set_img_url. The photo is deterministic —
 * it is that MOC number's own main photo — so there is no preview
 * step: the app saves it straight away and the thumbnail appears.
 *
 * The backfill runs itself: every time the sidebar renders, any
 * custom build still missing a photo gets one, once per session.
 * A MOC imported later is picked up the same way (its import ends in
 * renderSets). The per-row Find photo button is the manual retry for
 * one that came back empty. */
var mocPhotoAttempted = {}; // set_num -> tried this session, found or not
var mocPhotoBackfillRunning = false;

var MOC_PHOTO_NO_RETRY = { bad_set_num: 1, moc_not_found: 1, google_not_configured: 1, bad_provider: 1, not_cached: 1, bad_image_url: 1, unauthorized: 1 };
async function invokeMocPhoto(body, onRetry) {
  var lastRes = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    var res;
    try {
      res = await sb.functions.invoke('lookup-moc-photo', { body: body });
    } catch (e) {
      if (attempt === 0) { if (onRetry) onRetry(); continue; }
      throw e;
    }
    lastRes = res;
    var payload = (res && res.data) || null;
    if (payload && payload.ok) return res;
    var errBody = await readFnError(res);
    if (res) res._fnErr = errBody;
    var code = (payload && payload.error) || (errBody && errBody.error) || null;
    if (code && MOC_PHOTO_NO_RETRY[code]) return res;
    if (attempt === 0) { if (onRetry) onRetry(); continue; }
    return res;
  }
  return lastRes;
}

function mocPhotoErrorText(res, errBody) {
  var payload = (res && res.data) || null;
  var ctx = (res && res.error && res.error.context) || null;
  var body = errBody || (res && res._fnErr) || payload || ctx;
  if (body && body.message) return body.message;
  var code = body && body.error;
  if (code === 'moc_not_found') return 'No photo found for that MOC — Rebrickable has no main photo for it yet.';
  if (code === 'google_not_configured') return 'Google photo lookup isn\'t set up yet — add GOOGLE_API_KEY and GOOGLE_CX in Supabase secrets, then redeploy the function.';
  if (code === 'not_cached') return 'That MOC isn\'t in the shared cache yet — re-import its CSV, then try again.';
  if (code === 'bad_set_num') return 'That isn\'t a MOC number — it looks like MOC-264975.';
  if (res && res.error && res.error.message) return res.error.message;
  return 'Photo lookup failed — try again.';
}

// Look a MOC's photo up and save it as the set image. Returns true
// when a photo was saved. One attempt per set per session — the
// backfill must not spin on a MOC with no photo.
async function fetchMocPhoto(setNum) {
  if (!sb || !user) return false;
  if (mocPhotoAttempted[setNum]) return false;
  mocPhotoAttempted[setNum] = true;
  var res;
  try {
    res = await invokeMocPhoto({ set_num: setNum });
  } catch (e) {
    return false;
  }
  var payload = (res && res.data) || null;
  if (!payload || !payload.ok || !payload.imageUrl) return false;
  var saveRes;
  try {
    saveRes = await invokeMocPhoto({ set_num: setNum, image_url: payload.imageUrl, save: true });
  } catch (e) {
    return false;
  }
  var saved = (saveRes && saveRes.data) || null;
  if (!saved || !saved.ok) return false;
  var inv = getInventory(setNum);
  if (inv) inv.set_img_url = payload.imageUrl;
  renderSets();
  return true;
}

// Auto-backfill: every custom build still missing a photo gets one,
// in order, one attempt each. Runs from renderSets (guarded, so the
// many renders per session cost nothing once every build is tried).
async function backfillMocPhotos() {
  if (!sb || !user || mocPhotoBackfillRunning) return;
  var missing = sets.filter(function (s) {
    return isCustomBuild(s) && !setImageUrl(s) && !mocPhotoAttempted[s.set_num];
  });
  if (!missing.length) return;
  mocPhotoBackfillRunning = true;
  var msg = $('customPhotoMsg');
  function say(t) { if (msg) { msg.hidden = false; msg.textContent = t; } }
  say('Adding photos to ' + missing.length + ' custom build' + (missing.length === 1 ? '' : 's') + '…');
  var done = 0, failed = [];
  for (var i = 0; i < missing.length; i++) {
    var ok = false;
    try { ok = await fetchMocPhoto(missing[i].set_num); } catch (e) { ok = false; }
    if (ok) done++; else failed.push(missing[i].set_num);
  }
  mocPhotoBackfillRunning = false;
  if (failed.length === 0) say('Photos added to ' + done + ' custom build' + (done === 1 ? '' : 's') + '.');
  else say('Photos added to ' + done + ' of ' + missing.length + ' — no photo found for ' + failed.join(', ') + '.');
  renderSets();
}

// One sidebar row, shared by My sets and Custom builds. Custom rows
// have no drag grip (the reorder code only knows the My sets list) and
// no Instructions button (MOCs have no in-app booklets); their title is
// tap-to-rename instead.
function buildSetRow(s, isCustom) {
  var li = el('li', selectedKeys.indexOf(s.key) >= 0 ? 'active' : '');
  li.dataset.key = s.key;
  if (!isCustom) {
    // ⋮⋮ grip at the row's left edge: press it and the row lifts at
    // once for a reorder drag (v3.33). A tap on the grip does nothing.
    var grip = el('button', 'set-drag-handle', '⋮⋮');
    grip.type = 'button';
    grip.setAttribute('aria-label', 'Drag to reorder ' + (s.set_name || s.set_num));
    grip.addEventListener('pointerdown', function (e) {
      if (e && e.preventDefault) e.preventDefault();
      beginSetDrag(s, li);
    });
    grip.addEventListener('click', function (e) { e.stopPropagation(); });
    li.appendChild(grip);
  }
  var text = el('div', 'set-text');
  var nameDiv = el('div', 'set-name', s.set_name);
  if (isCustom) {
    nameDiv.classList.add('custom-title');
    nameDiv.setAttribute('title', 'Tap to rename');
    nameDiv.addEventListener('click', function (e) {
      e.stopPropagation();
      startRenameCustomTitle(nameDiv, s);
    });
  }
  text.appendChild(nameDiv);
  text.appendChild(el('div', 'set-num', s.set_num));
  text.appendChild(el('div', 'set-progress', setPercent(s)));
  if (isCustom && !setImageUrl(s)) {
    // v3.55: manual retry for a custom build the auto-backfill
    // couldn't photograph (its first attempt already ran and found
    // nothing, so clear it — a tap retries). Builds with a photo
    // show the thumbnail instead; there is nothing to retry.
    var photoBtn = el('button', 'instr-btn', 'Find photo');
    photoBtn.type = 'button';
    photoBtn.setAttribute('aria-label', 'Find a photo for ' + (s.set_name || s.set_num));
    photoBtn.addEventListener('click', function (e) {
      e.stopPropagation(); // don't also open the set
      delete mocPhotoAttempted[s.set_num];
      fetchMocPhoto(s.set_num);
    });
    text.appendChild(photoBtn);
  }
  li.appendChild(text);
  var imgUrl = setImageUrl(s);
  if (imgUrl) {
    var img = document.createElement('img');
    img.className = 'set-thumb';
    img.src = imgUrl;
    img.alt = '';
    img.addEventListener('error', function () { img.style.display = 'none'; });
    // v3.52: tap the picture itself and it pops up large (the set
    // picture lightbox) — the rest of the row still opens the set.
    img.style.cursor = 'pointer';
    img.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      openSuggLightbox({ set_img_url: imgUrl, name: s.set_name || s.set_num });
    });
    li.appendChild(img);
  }
  // X on the row, right of the picture: delete the set (asks first).
  var delBtn = el('button', 'set-del-btn', '×');
  delBtn.type = 'button';
  delBtn.setAttribute('aria-label', 'Delete ' + (s.set_name || s.set_num));
  delBtn.addEventListener('click', function (e) {
    e.stopPropagation(); // don't also open the set
    showConfirm({
      title: 'Delete this set?',
      message: 'This removes ' + (s.set_name || s.set_num) + ' (' + s.set_num + ') and all its saved counts from this device and your account. You can add it again later.',
      confirmLabel: 'Delete',
      onConfirm: function () { deleteSet(s); }
    });
  });
  li.appendChild(delBtn);
  li.addEventListener('click', function () {
    // A tap right after a grip drag ends is the drag's own
    // release, not an open — swallow it (v3.33).
    if (suppressNextRowClick) { suppressNextRowClick = false; return; }
    openSet(s.key);
  });
  return li;
}

function renderSets() {
  var list = $('setList');
  var customList = $('customBuildList');
  list.innerHTML = '';
  if (customList) customList.innerHTML = '';
  var regular = sets.filter(function (s) { return !isCustomBuild(s); });
  var customs = sets.filter(isCustomBuild);
  $('noSetsMsg').hidden = regular.length > 0;
  var noCustom = $('noCustomMsg');
  if (noCustom) noCustom.hidden = customs.length > 0;
  $('seedBtn').style.display = (!isSeedAccount() || findSet('8961-1')) ? 'none' : '';
  refreshImportButtons();
  regular.forEach(function (s) { list.appendChild(buildSetRow(s, false)); });
  customs.forEach(function (s) { if (customList) customList.appendChild(buildSetRow(s, true)); });
  renderSetPicker();
  renderBulkLists();
  // v3.55: the photo backfill runs itself from here — any custom
  // build still missing a photo gets one, once per session.
  backfillMocPhotos().catch(function () {});
}

/* ---------- Set picker: checkboxes + Select all in the filters row ---------- */
function renderSetPicker() {
  var btn = $('setPickerBtn');
  var list = $('setPickerList');
  var allBox = $('setPickerAll');
  if (!btn || !list) return;
  if (!sets.length) btn.textContent = 'Sets';
  else if (selectedKeys.length === sets.length) btn.textContent = 'Sets: All';
  else if (selectedKeys.length === 1) {
    var only = findSet(selectedKeys[0]);
    btn.textContent = 'Sets: ' + (only && only.set_name ? only.set_name : selectedKeys[0]);
  }
  else btn.textContent = 'Sets: ' + selectedKeys.length + ' of ' + sets.length;
  if (allBox) allBox.checked = sets.length > 0 && selectedKeys.length === sets.length;
  list.innerHTML = '';
  sets.forEach(function (s) {
    var label = el('label', 'set-picker-row');
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = selectedKeys.indexOf(s.key) >= 0;
    box.addEventListener('change', function () { toggleSet(s.key); });
    label.appendChild(box);
    // Titles only — the set number lives in the My sets list below.
    label.appendChild(el('span', null, s.set_name || s.set_num));
    list.appendChild(label);
  });
}

/* ---------- Bulk lists + camera scan + optimizer + order remaining (v3.33) ----------
 * Bulk lists are local-only (bf:bulkLists): a named pile of scanned
 * pieces, one row per part + colour. The camera names the part with
 * Brickognize (POST api.brickognize.com/predict/parts/, keyless, ~1
 * req/sec, response { items: [{ id, name, score }] } — no colour, so
 * the confirm card has a colour picker). The piece is added the
 * moment it is identified; Cancel on the confirm card takes it back
 * out. The optimizer ranks the tracked sets against a bulk list by
 * pieces covered or by newest year; price ranking is a disabled
 * "not connected yet" state until a price source is wired. "Order
 * remaining" exports the parts still needed as BrickLink XML for
 * Rebrickable's wanted-list import. */
var bulkLists = [];
var bulkViewId = null; // id of the bulk list open in the main view, or null
var bulkOptWrap = null;
var bulkOptPriceBtn = null;
var bulkOptSort = 'pieces';
// Price ranking for the optimizer runs through the get-prices Edge
// Function, which prices the remaining parts through BrickOwl and
// returns USD totals (v3.36: the key lives in the function, never in
// the browser). The spend-budget toggle is still omitted: ranking by
// cheapest to complete is the price mode.
var OPTIMIZER_PRICE_MODE = 'brickowl';

function loadBulkLists() {
  var v = LS.get('bf:bulkLists', []);
  if (!Array.isArray(v)) return [];
  return v.filter(function (l) { return l && typeof l.id === 'string' && Array.isArray(l.parts); });
}
function saveBulkLists() { LS.set('bf:bulkLists', bulkLists); }
function findBulkList(id) {
  for (var i = 0; i < bulkLists.length; i++) if (bulkLists[i].id === id) return bulkLists[i];
  return null;
}
function bulkListPieces(l) {
  return (l.parts || []).reduce(function (a, p) { return a + p.qty; }, 0);
}
function createBulkList(name) {
  var l = { id: 'bl-' + Date.now() + '-' + Math.floor(Math.random() * 1000), name: name, created: Date.now(), parts: [] };
  bulkLists.push(l);
  saveBulkLists();
  if (user && sb) ensureCloudBulkList(l);
  renderBulkLists();
  return l;
}
function deleteBulkList(id) {
  var cloudId = bulkCloudIds()[id];
  bulkLists = bulkLists.filter(function (l) { return l.id !== id; });
  saveBulkLists();
  LS.remove('bf:kindaBulkCloudSeen:' + id);
  if (cloudId) {
    var ids = bulkCloudIds();
    delete ids[id];
    saveBulkCloudIds(ids);
    saveOutbox(outbox().filter(function (op) { return op.list_id !== cloudId; }));
    // Cloud wipe, best effort; a tombstone retries it later, and the
    // pull skips tombstoned lists so it can never come back.
    var tombs = deletedBulkLists();
    tombs[cloudId] = { name: '' };
    saveDeletedBulkLists(tombs);
    deleteCloudBulkList(cloudId).then(function (wiped) {
      if (wiped) {
        var t2 = deletedBulkLists();
        delete t2[cloudId];
        saveDeletedBulkLists(t2);
      }
    });
  }
  if (optViewId === id) { optViewId = null; optViewHistoryPushed = false; }
  if (bulkViewId === id) { bulkViewId = null; loadSelected(); }
  else renderBulkLists();
}
// Display colour -> LEGO colour segment, for the display names the
// straight space-to-underscore read gets wrong (the same collisions
// the suggest-sets colour chain handles: Violet is Bright_Violet,
// Brown is Reddish_Brown, Pearl Gold is Warm_Gold, and the Trans-
// Neon / Trans-Purple names map to their Transparent_ forms).
var DISPLAY_TO_LEGO_SEG = {
  'Violet': 'Bright_Violet', 'Pink': 'Bright_Pink', 'Brown': 'Reddish_Brown',
  'Pearl Gold': 'Warm_Gold',
  'Trans-Purple': 'Transparent_Medium_Red_Violet',
  'Trans-Neon Orange': 'Transparent_Fluorescent_Red_Orange',
  'Trans-Neon Yellow': 'Transparent_Neon_Yellow',
  'Trans-Neon Green': 'Transparent_Fluorescent_Green'
};
// BrickLink colour id for a display colour, through the full chain:
// the 16 base colours map directly; everything else reads as the
// LEGO colour segment (spaces to underscores, Trans- to
// Transparent_), then the LEGO -> BrickLink table. Undefined when
// the colour has no verified BrickLink id (Medium Turquoise, Dark
// Red, Medium Lime, Trans-Dark Pink) — the row shows without a
// photo, never a guessed colour.
function brickLinkIdForDisplayColour(colour) {
  if (!colour) return undefined;
  var bl = BRICKLINK_COLOUR[colour];
  if (bl !== undefined) return bl;
  var seg = DISPLAY_TO_LEGO_SEG[colour];
  if (!seg) {
    if (String(colour).indexOf('Trans-') === 0) seg = 'Transparent_' + String(colour).slice(6).replace(/ /g, '_');
    else seg = String(colour).replace(/ /g, '_');
  }
  return LEGO_TO_BRICKLINK[seg];
}
// BrickLink photo for a scanned part in a display colour, when the
// colour maps; '' otherwise (the row shows without a photo).
function bulkPartImg(part, colour) {
  var bl = brickLinkIdForDisplayColour(colour);
  if (bl === undefined) return '';
  return 'https://img.bricklink.com/ItemImage/PN/' + bl + '/' + part + '.png';
}
function bulkListQty(list, part, colour) {
  if (!list) return 0;
  var n = 0;
  (list.parts || []).forEach(function (p) { if (p.part === part && p.colour === colour) n += p.qty; });
  return n;
}
// Bulk-row kinda (v3.65): placeholders sit beside the exact scanned
// qty on the same row. A bulk list has no "left" target, so the
// badge reads "N kinda" and tapping it accepts them into qty; an
// exact scan/+ replaces one placeholder, like a real find on a set.
function changeBulkKinda(list, p, delta) {
  if (!kindaOn || !list || !p || !delta) return false;
  var before = p.kinda || 0;
  var next = Math.max(0, before + delta);
  if (next === before) return false;
  p.kinda = next;
  saveBulkLists();
  enqueueBulkKindaSync(list, p.part, p.colour, next - before, p.qty);
  renderBulkLists();
  if (bulkViewId === list.id) renderBulkViewPreservingScroll();
  return true;
}
function acceptBulkKinda(list, p) {
  var n = p.kinda || 0;
  if (!n) return false;
  p.kinda = 0;
  p.qty += n;
  saveBulkLists();
  enqueueBulkPartSync(list, p.part, p.colour, n);
  enqueueBulkKindaSync(list, p.part, p.colour, -n, p.qty);
  renderBulkLists();
  if (bulkViewId === list.id) renderBulkViewPreservingScroll();
  return true;
}
function confirmAcceptBulkKinda(list, p) {
  var n = p.kinda || 0;
  if (!n) return;
  showConfirm({
    title: 'Accept placeholders?',
    message: 'Count ' + n + ' semi-correct piece' + (n === 1 ? '' : 's') + ' as exact ' + p.part + ' ' + p.colour + '?',
    confirmLabel: 'Accept placeholders',
    danger: false,
    onConfirm: function () { acceptBulkKinda(list, p); }
  });
}
function addScannedPart(listId, part, name, colour) {
  var list = findBulkList(listId);
  if (!list) return null;
  var ex = null;
  list.parts.forEach(function (p) { if (p.part === part && p.colour === colour) ex = p; });
  var replacedKinda = 0;
  if (ex) {
    ex.qty++;
    if ((ex.kinda || 0) > 0) { ex.kinda--; replacedKinda = 1; }
  } else list.parts.push({ part: part, name: name || '', colour: colour, qty: 1, kinda: 0, img: bulkPartImg(part, colour) });
  saveBulkLists();
  enqueueBulkPartSync(list, part, colour, 1);
  if (replacedKinda) enqueueBulkKindaSync(list, part, colour, -1, ex.qty);
  renderBulkLists();
  return list;
}
function removeScannedPart(listId, part, colour, n, skipView) {
  var list = findBulkList(listId);
  if (!list) return;
  n = (n === undefined) ? 1 : n;
  for (var i = 0; i < list.parts.length; i++) {
    var p = list.parts[i];
    if (p.part === part && p.colour === colour) {
      p.qty -= n;
      if (p.qty <= 0 && (p.kinda || 0) > 0) p.qty = 0; // placeholder-only row stays
      else if (p.qty <= 0) list.parts.splice(i, 1);
      break;
    }
  }
  saveBulkLists();
  enqueueBulkPartSync(list, part, colour, -n);
  renderBulkLists();
  // The optimizer apply popup (v3.40) removes bulk pieces while the
  // optimizer view is open: re-rendering the bulk list view would
  // rebuild the optimizer and reset its sort mode, so it skips the
  // view re-render — closing the optimizer re-renders the list.
  if (bulkViewId === listId && !skipView) renderBulkListView();
}
function setScannedQty(listId, part, colour, qty, forceDelete) {
  var list = findBulkList(listId);
  if (!list) return;
  for (var i = 0; i < list.parts.length; i++) {
    var p = list.parts[i];
    if (p.part === part && p.colour === colour) {
      if (qty <= 0 && (p.kinda || 0) > 0 && !forceDelete) p.qty = 0;
      else if (qty <= 0) list.parts.splice(i, 1);
      else {
        // Exact pieces arriving replace placeholders one-for-one.
        // The absolute sync row carries the new kinda_qty, so no
        // separate kinda delta is queued here (it would double-count).
        if (qty > p.qty && (p.kinda || 0) > 0) p.kinda = Math.max(0, p.kinda - (qty - p.qty));
        p.qty = qty;
      }
      break;
    }
  }
  saveBulkLists();
  enqueueBulkPartSync(list, part, colour);
  renderBulkLists();
  if (bulkViewId === listId) renderBulkListView();
}
// Fix a wrong colour on a bulk row after the fact (tweak B): the
// scan guessed the colour wrong, and re-scanning is the slow fix —
// change it here instead. If the list already holds this part in
// the new colour, the two rows merge into one (the quantities add);
// the photo follows the new colour, since it is resolved per
// part+colour at render time. The suggestion cache key is built
// from the parts, so the next ranking re-checks with the corrected
// colours — and the rare-first order (tweak A) then puts the
// identifying lots in the first batch.
function setScannedColour(listId, part, oldColour, newColour) {
  var list = findBulkList(listId);
  if (!list || !newColour || newColour === oldColour) return;
  var row = null, other = null;
  (list.parts || []).forEach(function (p) {
    if (p.part !== part) return;
    if (p.colour === oldColour) row = p;
    if (p.colour === newColour) other = p;
  });
  if (!row) return;
  var movedQty = row.qty;
  var movedKinda = row.kinda || 0;
  if (other) {
    other.qty += row.qty;
    other.kinda = (other.kinda || 0) + movedKinda;
    list.parts.splice(list.parts.indexOf(row), 1);
  } else {
    row.colour = newColour;
    row.img = bulkPartImg(part, newColour);
  }
  saveBulkLists();
  enqueueBulkPartSync(list, part, oldColour);
  // A merge adds the moved pieces as a delta (v3.63) so a scan of the
  // new colour landing at the same moment isn't overwritten; a plain
  // rename stays absolute.
  if (other) {
    enqueueBulkPartSync(list, part, newColour, movedQty);
    if (movedKinda) {
      enqueueBulkKindaSync(list, part, oldColour, -movedKinda, 0);
      enqueueBulkKindaSync(list, part, newColour, movedKinda, other.qty);
    }
  } else enqueueBulkPartSync(list, part, newColour);
  renderBulkLists();
  if (bulkViewId === listId) renderBulkListView();
}

// Colours the picker offers: every colour the sampler knows
// (LEGO_COLOUR_RGB), folded to display names (SCAN_COLOUR_FOLD)
// and deduped, plus every colour that appears in the tracked sets'
// inventories — the exact vocabulary the optimizer can match
// against. It used to be only the 16 base colours plus inventory
// colours, which meant the sampler could never return a colour
// outside that list: a correct Dark Tan sample still landed on
// Dark Grey, and the row picker (v3.42) couldn't offer the true
// colour either. The list is long (~90) but a <select> jumps on
// first-letter typing, and the sampled colour is pre-selected.
function scanColourOptions() {
  var seen = {};
  var out = [];
  function add(c) {
    var d = SCAN_COLOUR_FOLD[c] || c;
    if (!seen[d]) { seen[d] = 1; out.push(d); }
  }
  Object.keys(BRICKLINK_COLOUR).forEach(add);
  Object.keys(LEGO_COLOUR_RGB).forEach(add);
  sets.forEach(function (s) {
    var inv = getInventory(s.set_num);
    if (!inv) return;
    inv.items.forEach(function (it) {
      var c = it.colour || '';
      if (c) add(c);
      if (it.any) {
        var pc = picturedColour(it);
        if (pc) add(pc);
      }
    });
  });
  out.sort();
  return out;
}

function renderBulkLists() {
  var list = $('bulkList');
  if (!list) return;
  list.innerHTML = '';
  var noMsg = $('noBulkMsg');
  if (noMsg) noMsg.hidden = bulkLists.length > 0;
  bulkLists.forEach(function (l) {
    var li = el('li', bulkViewId === l.id ? 'active' : '');
    var text = el('div', 'set-text');
    text.appendChild(el('div', 'set-name', l.name));
    text.appendChild(el('div', 'set-num', bulkListPieces(l) + ' pieces · ' + l.parts.length + ' lots'));
    li.appendChild(text);
    li.addEventListener('click', function () { openBulkList(l.id); });
    list.appendChild(li);
  });
}

function openBulkList(id) {
  var list = findBulkList(id);
  if (!list) return;
  closeDrawer();
  if (optViewId) closeOptimizerView();
  bulkViewId = id;
  renderBulkListView();
}
function closeBulkView() {
  bulkViewId = null;
  if (optViewId) { optViewId = null; optViewHistoryPushed = false; }
  loadSelected();
}

function buildBulkRow(list, p) {
  var row = el('div', 'bulk-row' + (kindaOn && (p.kinda || 0) > 0 ? ' kinda-covered' : ''));
  // Rows stored before the colour map grew (v3.37) may carry no img
  // — resolve it at render time instead of showing no photo.
  var imgUrl = p.img || bulkPartImg(p.part, p.colour);
  if (imgUrl) {
    var img = document.createElement('img');
    img.className = 'bulk-row-img' + photoClassFor(p.colour);
    img.src = imgUrl;
    img.alt = '';
    img.addEventListener('error', function () { img.style.display = 'none'; });
    row.appendChild(img);
  }
  var text = el('div', 'set-text');
  text.appendChild(el('div', 'set-name', (p.name || 'Part ' + p.part)));
  var sub = el('div', 'set-num', p.part + ' · ');
  var colourSel = document.createElement('select');
  colourSel.className = 'bulk-row-colour';
  colourSel.setAttribute('aria-label', 'Colour of ' + p.part);
  var options = scanColourOptions();
  if (options.indexOf(p.colour) === -1) options.unshift(p.colour);
  options.forEach(function (c) {
    var opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    if (c === p.colour) opt.selected = true;
    colourSel.appendChild(opt);
  });
  colourSel.value = p.colour;
  colourSel.addEventListener('change', function () { setScannedColour(list.id, p.part, p.colour, colourSel.value); });
  sub.appendChild(colourSel);
  text.appendChild(sub);
  if (kindaOn && (p.kinda || 0) > 0) {
    var kbadge = el('button', 'kinda-badge bulk-kinda-badge', (p.kinda || 0) + ' kinda');
    kbadge.type = 'button';
    kbadge.setAttribute('aria-label', (p.kinda || 0) + ' kinda placeholders — tap to accept');
    kbadge.addEventListener('click', function () { confirmAcceptBulkKinda(list, p); });
    text.appendChild(kbadge);
  }
  row.appendChild(text);
  var minus = el('button', 'build-step-btn', '−');
  minus.type = 'button';
  minus.setAttribute('aria-label', 'One fewer ' + p.part + ' ' + p.colour);
  minus.addEventListener('click', function () { setScannedQty(list.id, p.part, p.colour, p.qty - 1); });
  row.appendChild(minus);
  row.appendChild(el('span', 'bulk-row-qty', String(p.qty)));
  var plus = el('button', 'build-step-btn', '+');
  plus.type = 'button';
  plus.setAttribute('aria-label', 'One more ' + p.part + ' ' + p.colour);
  plus.addEventListener('click', function () { setScannedQty(list.id, p.part, p.colour, p.qty + 1); });
  if (kindaOn) {
    var stack = el('div', 'bulk-plus-stack');
    var kindaBtn = el('button', 'kinda-btn bulk-kinda-btn', '≈+');
    kindaBtn.type = 'button';
    kindaBtn.setAttribute('aria-label', 'Found a semi-correct placeholder ' + p.part + ' ' + p.colour + ' (hold to remove one)');
    kindaBtn.title = 'Kinda: semi-correct piece found — hold to remove one';
    attachKindaPress(kindaBtn,
      function () { changeBulkKinda(list, p, +1); },
      function () { changeBulkKinda(list, p, -1); });
    stack.appendChild(kindaBtn);
    stack.appendChild(plus);
    row.appendChild(stack);
  } else {
    row.appendChild(plus);
  }
  var del = el('button', 'set-del-btn', '×');
  del.type = 'button';
  del.setAttribute('aria-label', 'Remove ' + p.part + ' ' + p.colour);
  del.addEventListener('click', function () { setScannedQty(list.id, p.part, p.colour, 0, true); });
  row.appendChild(del);
  return row;
}

/* ---------- Bulk list export (v3.41) ----------
 * One plain-text file per bulk list — part, colour and quantity per
 * lot, in the order shown on screen — so the list can be shared or
 * checked elsewhere (the bulk lists themselves never leave the
 * phone: they are local-only, no Supabase table holds them). */
var bulkExportStatusEl = null;
function bulkListExportText(list) {
  var lines = [];
  lines.push('Bulk list: ' + list.name);
  lines.push(bulkListPieces(list) + ' pieces · ' + (list.parts || []).length + ' lots · exported ' + todayStr());
  (list.parts || []).forEach(function (p) {
    lines.push(p.part + ' · ' + p.colour + ' ×' + p.qty + (p.name ? ' — ' + p.name : ''));
  });
  return lines.join('\n') + '\n';
}
function exportBulkList(list) {
  try {
    var slug = String(list.name || 'bulk').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'bulk';
    var name = 'bulk-finder-' + slug + '.txt';
    var blob = new Blob([bulkListExportText(list)], { type: 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    if (bulkExportStatusEl) bulkExportStatusEl.textContent = 'Exported ' + name + ' — share it from your downloads.';
  } catch (e) {
    if (bulkExportStatusEl) bulkExportStatusEl.textContent = 'Export didn\'t work here — take a screenshot of the list instead.';
  }
}

function renderBulkListView() {
  // A stray re-render while the optimizer view is open re-renders
  // that view, so the optimizer never drops back to the parts list
  // underneath it.
  if (optViewId) { renderOptimizerView(); return; }
  var list = findBulkList(bulkViewId);
  var view = $('setView');
  if (viewObserver) { viewObserver.disconnect(); viewObserver = null; }
  view.innerHTML = '';
  viewPending = [];
  semiPending = [];
  coveredPending = [];
  bottomPending = [];
  viewRenderedKeys = {};
  viewMainGrid = null;
  semiGrid = null;
  coveredGrid = null;
  findLaterGrid = null;
  sectionBanners = {};
  sectionNotes = {};
  viewSentinel = null;
  viewMoreBtn = null;
  if (!list) { bulkViewId = null; showEmpty(); return; }
  $('emptyState').hidden = true;
  $('progressWrap').hidden = true;
  var h = el('h2', null, list.name);
  h.style.margin = '4px 0 4px';
  view.appendChild(h);
  view.appendChild(el('p', 'muted', bulkListPieces(list) + ' pieces · ' + list.parts.length + ' lots · saved on this phone only'));
  var row = el('div', 'bulk-actions');
  var addBtn = el('button', 'btn btn-small', '📷 Add more');
  addBtn.type = 'button';
  addBtn.addEventListener('click', function () { startScan(list.id); });
  row.appendChild(addBtn);
  var optBtn = el('button', 'btn btn-small', 'Find optimal sets');
  optBtn.type = 'button';
  optBtn.addEventListener('click', function () { openOptimizerView(list.id); });
  row.appendChild(optBtn);
  var exportBtn = el('button', 'btn btn-small', 'Export list');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', function () { exportBulkList(list); });
  row.appendChild(exportBtn);
  var delBtn = el('button', 'btn btn-small btn-quiet', 'Delete list');
  delBtn.type = 'button';
  delBtn.addEventListener('click', function () {
    showConfirm({
      title: 'Delete this bulk list?',
      message: 'This removes "' + list.name + '" and its ' + bulkListPieces(list) + ' scanned pieces from this phone.',
      confirmLabel: 'Delete',
      onConfirm: function () { deleteBulkList(list.id); }
    });
  });
  row.appendChild(delBtn);
  var backBtn = el('button', 'btn btn-small btn-quiet', '← Back to sets');
  backBtn.type = 'button';
  backBtn.addEventListener('click', function () { closeBulkView(); });
  row.appendChild(backBtn);
  view.appendChild(row);
  bulkExportStatusEl = el('p', 'muted small', '');
  view.appendChild(bulkExportStatusEl);
  var partsWrap = el('div', 'bulk-parts');
  if (!list.parts.length) {
    partsWrap.appendChild(el('p', 'muted', 'Nothing scanned yet — tap "Add more" and point the camera at a piece.'));
  }
  list.parts.forEach(function (p) { partsWrap.appendChild(buildBulkRow(list, p)); });
  view.appendChild(partsWrap);
  bulkOptWrap = el('div', 'bulk-opt');
  view.appendChild(bulkOptWrap);
  renderBulkLists();
}

/* ---------- Optimizer: what sets come out of a bulk list (v3.36) ----------
 * Four sort modes over the tracked sets: Most pieces (pieces of the
 * bulk list a set uses), Newest (by year), Fewest missing (fewest
 * pieces left to find — closest to complete), and Cheapest to
 * complete (the remaining parts priced through BrickOwl, cheapest
 * first). The "Colour doesn't matter" toggle matches by part number
 * only, ignoring colour, for every mode — the set's real inventory
 * still records colour; only the evaluation ignores it. Below the
 * tracked results, "Sets you don't track yet" suggests sets from the
 * full Rebrickable catalog that share parts with the bulk list, with
 * an Add to My sets action that imports through the existing path. */
var bulkOptSort = 'pieces';
var bulkOptBlind = false;
var bulkOptExcludeMinifig = false;
// Max extra spend in USD for price mode (v3.38), or null for no
// limit. Saved on this device like the other optimizer settings, so
// a re-rank or a sort change never wipes it.
var bulkOptBudget = (function () {
  var v = LS.get('bf:optBudget', null);
  return (typeof v === 'number' && isFinite(v) && v >= 0) ? v : null;
})();
var bulkOptBudgetInput = null;
var bulkOptRun = 0;
var bulkOptPriceBtn = null;
var bulkOptBlindBtn = null;
var bulkOptMinifigBtn = null;
var bulkSuggWrap = null;
var bulkSuggState = { listId: null, status: 'idle', candidates: [], queried: [], partial: false, unmapped: [], error: '', remaining: [], cacheKey: null, page: 1 };
// Suggestion sort (v3.39): the section has its own ranking now —
// it used to follow the tracked-set sort, so in price mode the
// suggestions sorted by fewest-missing even though they carry no
// prices. 'bulk' (most of the bulk used, by lots shared) is the
// default: the section exists to show what the bulk pile can build.
// Saved on this device like the other optimizer settings.
var bulkSuggSort = (function () {
  var v = LS.get('bf:suggSort', null);
  return (v === 'fewest' || v === 'newest' || v === 'bulk') ? v : 'bulk';
})();

// A minifigure lot, for the optimizer's Exclude minifigures toggle
// (v3.36): any lot in a Minifig* category — heads, torsos, legs,
// accessories, whole figures — or a lot that exports as a BrickLink
// minifig (type M, the rock monsters), whatever its stored category
// says. When the toggle is on, these lots count on neither side of
// the match: they never cover a bulk piece and never add to missing.
function isMinifigLot(lot) {
  if (!lot) return false;
  if (String(lot.cat || '').indexOf('Minifig') === 0) return true;
  var blp = brickLinkPartFor(lot, 1);
  return !!(blp && blp.type === 'M');
}

function rankBulkListSets(list, sortMode, blind, excludeMinifig) {
  function freshPool() {
    var pool = {};
    (list.parts || []).forEach(function (p) {
      var b = pool[p.part] || (pool[p.part] = { total: 0, byColour: {} });
      b.total += p.qty;
      b.byColour[p.colour] = (b.byColour[p.colour] || 0) + p.qty;
    });
    return pool;
  }
  // Take qty pieces of part pn from the pool: a specific-colour lot
  // takes only its colour; an "any colour" lot takes whatever is
  // there, spending the fullest colour buckets first so later
  // specific lots see what is really left. Colour-doesn't-matter
  // mode takes any colour for every lot.
  function takeFrom(pool, pn, colour, qty) {
    var b = pool[pn];
    if (!b || b.total <= 0) return 0;
    var n = 0;
    if (colour) {
      n = Math.min(b.byColour[colour] || 0, qty);
      if (n > 0) b.byColour[colour] -= n;
    } else {
      n = Math.min(b.total, qty);
      var left = n;
      var cols = Object.keys(b.byColour).sort(function (a, c) { return b.byColour[c] - b.byColour[a]; });
      cols.forEach(function (c) {
        if (left <= 0) return;
        var d = Math.min(b.byColour[c], left);
        b.byColour[c] -= d;
        left -= d;
      });
    }
    b.total -= n;
    return n;
  }
  var results = [];
  sets.forEach(function (s) {
    var inv = getInventory(s.set_num);
    if (!inv) return;
    var pool = freshPool();
    var pieces = 0, lots = 0;
    var totalPieces = 0, totalLots = 0;
    inv.items.forEach(function (lot) {
      // Exclude minifigures: the lot counts on neither side — it
      // never covers a bulk piece, and it adds nothing to the total
      // the set is measured against.
      if (excludeMinifig && isMinifigLot(lot)) return;
      totalPieces += lot.qty;
      totalLots++;
      var n = (blind || lot.any)
        ? takeFrom(pool, partNumOf(lot), null, lot.qty)
        : takeFrom(pool, partNumOf(lot), lot.colour, lot.qty);
      if (n > 0) { pieces += n; lots++; }
    });
    var prog = setFoundTotal(s.key, excludeMinifig);
    results.push({
      setKey: s.key, setName: s.set_name || s.set_num,
      year: (typeof s.year === 'number') ? s.year : null,
      piecesCovered: pieces, lotsCovered: lots,
      totalPieces: excludeMinifig ? totalPieces : inv.pieces,
      totalLots: excludeMinifig ? totalLots : inv.lots,
      foundPieces: prog.found, remainingPieces: Math.max(0, prog.total - prog.found),
      costUsd: null, unpricedLots: 0
    });
  });
  if (sortMode === 'newest') {
    results.sort(function (a, b) {
      var ya = (a.year === null ? -1 : a.year), yb = (b.year === null ? -1 : b.year);
      if (yb !== ya) return yb - ya;
      if (b.piecesCovered !== a.piecesCovered) return b.piecesCovered - a.piecesCovered;
      return a.setName < b.setName ? -1 : 1;
    });
  } else if (sortMode === 'fewest') {
    results.sort(function (a, b) {
      if (a.remainingPieces !== b.remainingPieces) return a.remainingPieces - b.remainingPieces;
      if (b.piecesCovered !== a.piecesCovered) return b.piecesCovered - a.piecesCovered;
      return a.setName < b.setName ? -1 : 1;
    });
  } else if (sortMode === 'price') {
    results.sort(priceSort);
  } else {
    results.sort(function (a, b) {
      if (b.piecesCovered !== a.piecesCovered) return b.piecesCovered - a.piecesCovered;
      if (b.lotsCovered !== a.lotsCovered) return b.lotsCovered - a.lotsCovered;
      return a.setName < b.setName ? -1 : 1;
    });
  }
  return results;
}
// Cheapest to complete first; a set with no price at all sorts last,
// then fewest pieces left, then name.
function priceSort(a, b) {
  var ca = (a.costUsd === null || a.costUsd === undefined) ? Infinity : a.costUsd;
  var cb = (b.costUsd === null || b.costUsd === undefined) ? Infinity : b.costUsd;
  if (ca !== cb) return ca - cb;
  if (a.remainingPieces !== b.remainingPieces) return a.remainingPieces - b.remainingPieces;
  return a.setName < b.setName ? -1 : 1;
}

// Bulk pieces that fit one set (v3.40, optimizer apply popup): one
// row per inventory lot. cover is how many the bulk can give that
// lot (capped at what the set still needs), need is what the set
// still needs, and spent is the exact bulk pieces consumed
// (part+colour+qty) so an Add removes the right colours. The pool
// is spent in inventory order, mirroring rankBulkListSets, so a
// bulk piece is never counted twice. Lots the set no longer needs
// (remaining 0) never appear.
function bulkAppliesToSet(list, setKey, blind, excludeMinifig) {
  var inv = getInventory(setKey);
  if (!inv) return [];
  var pool = {};
  (list.parts || []).forEach(function (p) {
    var b = pool[p.part] || (pool[p.part] = { total: 0, byColour: {} });
    b.total += p.qty;
    b.byColour[p.colour] = (b.byColour[p.colour] || 0) + p.qty;
  });
  // Same spending rule as rankBulkListSets' takeFrom, but the spent
  // colours come back too: an any-colour lot (or blind mode) spends
  // the fullest colour buckets first.
  function takeSpent(pn, colour, qty) {
    var b = pool[pn];
    if (!b || b.total <= 0) return { n: 0, spent: [] };
    var spent = [], n = 0;
    if (colour) {
      n = Math.min(b.byColour[colour] || 0, qty);
      if (n > 0) { b.byColour[colour] -= n; spent.push({ colour: colour, qty: n }); }
    } else {
      n = Math.min(b.total, qty);
      var left = n;
      var cols = Object.keys(b.byColour).sort(function (a, c) { return b.byColour[c] - b.byColour[a]; });
      cols.forEach(function (c) {
        if (left <= 0) return;
        var d = Math.min(b.byColour[c], left);
        b.byColour[c] -= d;
        left -= d;
        if (d > 0) spent.push({ colour: c, qty: d });
      });
    }
    b.total -= n;
    return { n: n, spent: spent };
  }
  function bulkName(part) {
    for (var i = 0; i < (list.parts || []).length; i++) {
      if (list.parts[i].part === part && list.parts[i].name) return list.parts[i].name;
    }
    return null;
  }
  var rows = [];
  inv.items.forEach(function (lot) {
    if (excludeMinifig && isMinifigLot(lot)) return;
    var rem = remOfLot(setKey, lot);
    if (rem <= 0) return;
    var t = (blind || lot.any)
      ? takeSpent(partNumOf(lot), null, rem)
      : takeSpent(partNumOf(lot), lot.colour, rem);
    if (t.n <= 0) return;
    var copy = {};
    for (var k in lot) copy[k] = lot[k];
    copy.setKey = setKey;
    rows.push({
      lot: copy, part: partNumOf(lot),
      name: bulkName(partNumOf(lot)) || lot.name || partNumOf(lot),
      colour: lot.colour || 'Any colour',
      cover: t.n, need: rem, spent: t.spent
    });
  });
  return rows;
}

var OPT_HEADING = { pieces: 'Sets this bulk can build', newest: 'Sets this bulk can build', fewest: 'Closest to complete', price: 'Cheapest to complete' };

function buildOptSortRow(listId) {
  var sortRow = el('div', 'bulk-actions');
  function sortBtn(mode, label) {
    var b = el('button', 'btn btn-small' + (bulkOptSort === mode ? '' : ' btn-quiet'), label);
    b.type = 'button';
    b.addEventListener('click', function () { runOptimizer(listId, mode); });
    sortRow.appendChild(b);
    return b;
  }
  sortBtn('pieces', 'Most pieces');
  sortBtn('newest', 'Newest');
  sortBtn('fewest', 'Fewest missing');
  bulkOptPriceBtn = sortBtn('price', 'Cheapest to complete');
  bulkOptPriceBtn.title = 'Rank by the cost of the parts still needed, priced through BrickOwl.';
  if (bulkOptSort === 'price') {
    // Max extra spend (v3.38): only price mode has a cost to
    // complete, so the input lives here. 'change' (not 'input') so
    // typing doesn't rebuild the row — and the row — under the
    // keystrokes; the saved value is restored on every re-render.
    var budgetWrap = el('span', 'opt-budget');
    budgetWrap.appendChild(el('span', 'opt-budget-label', 'Max extra spend $'));
    var budgetInput = document.createElement('input');
    budgetInput.type = 'number';
    budgetInput.min = '0';
    budgetInput.step = '1';
    budgetInput.inputMode = 'decimal';
    budgetInput.className = 'opt-budget-input';
    budgetInput.setAttribute('aria-label', 'Maximum extra spend in dollars');
    budgetInput.value = (bulkOptBudget === null || bulkOptBudget === undefined) ? '' : String(bulkOptBudget);
    budgetInput.addEventListener('change', function () {
      var v = parseFloat(budgetInput.value);
      bulkOptBudget = (isFinite(v) && v >= 0) ? v : null;
      LS.set('bf:optBudget', bulkOptBudget);
      runOptimizer(listId, 'price');
    });
    budgetWrap.appendChild(budgetInput);
    sortRow.appendChild(budgetWrap);
    bulkOptBudgetInput = budgetInput;
  }
  bulkOptBlindBtn = el('button', 'btn btn-small bulk-opt-toggle' + (bulkOptBlind ? ' on' : ' btn-quiet'), 'Colour doesn\'t matter');
  bulkOptBlindBtn.type = 'button';
  bulkOptBlindBtn.setAttribute('aria-pressed', bulkOptBlind ? 'true' : 'false');
  bulkOptBlindBtn.title = 'Match parts by number and check each part in its most common other colours too, so a set holding the part only in another colour is found. Slower — a few seconds per part.';
  bulkOptBlindBtn.addEventListener('click', function () {
    bulkOptBlind = !bulkOptBlind;
    // Suggestions were fetched for the other matching rule.
    bulkSuggState = { listId: null, status: 'idle', candidates: [], queried: [], partial: false, unmapped: [], error: '', remaining: [], cacheKey: null, page: 1 };
    runOptimizer(listId, bulkOptSort);
  });
  sortRow.appendChild(bulkOptBlindBtn);
  bulkOptMinifigBtn = el('button', 'btn btn-small bulk-opt-toggle' + (bulkOptExcludeMinifig ? ' on' : ' btn-quiet'), 'Exclude minifigures');
  bulkOptMinifigBtn.type = 'button';
  bulkOptMinifigBtn.setAttribute('aria-pressed', bulkOptExcludeMinifig ? 'true' : 'false');
  bulkOptMinifigBtn.title = 'Ignore minifigure lots when matching — a set is not penalised for minifigures the bulk pile lacks.';
  bulkOptMinifigBtn.addEventListener('click', function () {
    bulkOptExcludeMinifig = !bulkOptExcludeMinifig;
    // Suggestions were fetched for the other matching rule.
    bulkSuggState = { listId: null, status: 'idle', candidates: [], queried: [], partial: false, unmapped: [], error: '', remaining: [], cacheKey: null, page: 1 };
    runOptimizer(listId, bulkOptSort);
  });
  sortRow.appendChild(bulkOptMinifigBtn);
  return sortRow;
}

function buildOptFooter(list) {
  var p = el('p', 'muted small');
  var blindNote = bulkOptBlind ? ' Colour doesn\'t matter is on — parts match by number, and each part is also checked in its most common other colours.' : '';
  var minifigNote = bulkOptExcludeMinifig ? ' Minifigures excluded from the match.' : '';
  if (bulkOptSort === 'price') {
    // innerHTML, not createTextNode: the harness stub document has
    // no createTextNode, and the link is a static string either way.
    p.innerHTML = 'Prices via <a href="https://www.brickowl.com" target="_blank">BrickOwl</a> — US stores, new condition, cheapest lot found per part. Lots BrickOwl can\'t price are left out and counted.' + (bulkOptBlind ? ' Colour doesn\'t matter is on — each part is priced in its cheapest colour.' : '') + minifigNote;
  } else if (bulkOptSort === 'fewest') {
    p.textContent = 'Ranked by fewest pieces left to find. Candidates are the sets in My sets.' + blindNote + minifigNote;
  } else {
    p.textContent = 'Candidates are the sets in My sets. Sets added before v3.33 have no year, so they sort last under Newest.' + blindNote + minifigNote;
  }
  return p;
}

function optRowText(r) {
  if (bulkOptSort === 'fewest') {
    return r.remainingPieces + ' pieces left · ' + r.foundPieces + ' of ' + r.totalPieces + ' found';
  }
  if (bulkOptSort === 'price') {
    var t = (r.costUsd === null || r.costUsd === undefined)
      ? 'Cost to complete — no prices yet'
      : 'Cost to complete ' + fmtUsd(r.costUsd) + ' · ' + r.remainingPieces + ' pieces left';
    if (r.unpricedLots > 0) t += ' · ' + r.unpricedLots + ' lot' + (r.unpricedLots === 1 ? '' : 's') + ' unpriced';
    return t;
  }
  var pct = r.totalPieces ? Math.round(100 * r.piecesCovered / r.totalPieces) : 0;
  return r.piecesCovered + ' of ' + r.totalPieces + ' pieces (' + pct + '%) · ' + r.lotsCovered + ' lots';
}

// Split price-mode results against a max-extra-spend budget
// (v3.38, pure for the harness). A set with no price at all is
// never a fit — it goes in `unknown`, never in `fits`.
function budgetSplit(results, budget) {
  var fits = [], over = [], unknown = [];
  (results || []).forEach(function (r) {
    if (r.costUsd === null || r.costUsd === undefined) unknown.push(r);
    else if (r.costUsd <= budget) fits.push(r);
    else over.push(r);
  });
  return { fits: fits, over: over, unknown: unknown };
}

function renderOptRows(wrap, results, list) {
  var show = (bulkOptSort === 'fewest' || bulkOptSort === 'price')
    ? results
    : results.filter(function (r) { return r.piecesCovered > 0; });
  if (!list.parts.length) {
    wrap.appendChild(el('p', 'muted', 'Scan some pieces first — the optimizer ranks your tracked sets against this list.'));
  } else if (!show.length) {
    wrap.appendChild(el('p', 'muted', (bulkOptSort === 'fewest' || bulkOptSort === 'price')
      ? 'No tracked sets yet — add a set to rank it here.'
      : 'No tracked set uses any piece from this list yet.'));
  } else if (bulkOptSort === 'price' && bulkOptBudget !== null && bulkOptBudget !== undefined) {
    // Budget on: the fits are the rows; over-budget and unpriced
    // sets are named in one muted line below, never presented as
    // fitting (v3.38).
    var split = budgetSplit(show, bulkOptBudget);
    if (!split.fits.length) {
      var cheapest = null;
      split.over.forEach(function (r) { if (!cheapest || r.costUsd < cheapest.costUsd) cheapest = r; });
      wrap.appendChild(el('p', 'muted', cheapest
        ? 'No tracked set fits ' + fmtUsd(bulkOptBudget) + ' — the cheapest is ' + cheapest.setName + ' at ' + fmtUsd(cheapest.costUsd) + '.'
        : 'No tracked set fits ' + fmtUsd(bulkOptBudget) + ' — no prices yet.'));
    } else {
      split.fits.forEach(function (r) { wrap.appendChild(optRow(r, list.id)); });
    }
    var bits = [];
    if (split.over.length) bits.push('Over ' + fmtUsd(bulkOptBudget) + ': ' + split.over.map(function (r) { return r.setName + ' (' + fmtUsd(r.costUsd) + ')'; }).join(', '));
    if (split.unknown.length) bits.push('No price yet: ' + split.unknown.map(function (r) { return r.setName; }).join(', '));
    if (bits.length) wrap.appendChild(el('p', 'muted small', bits.join(' · ')));
  } else {
    show.forEach(function (r) { wrap.appendChild(optRow(r, list.id)); });
  }
}

function optRow(r, listId) {
  var row = el('div', 'bulk-opt-row');
  // v3.45: the tracked rows show the set's picture when one is
  // known, like the suggestion rows below them — the set meta
  // carries it, else the inventory does (setImageUrl).
  var meta = findSet(r.setKey);
  var imgUrl = meta ? setImageUrl(meta) : null;
  if (imgUrl) {
    var thumb = document.createElement('img');
    thumb.className = 'sugg-thumb';
    thumb.src = imgUrl;
    thumb.alt = '';
    thumb.addEventListener('error', function () { thumb.style.display = 'none'; });
    // v3.52: the tracked rows' pictures pop up like the suggestion
    // rows' do below them — v3.45 added the picture but not the tap.
    thumb.style.cursor = 'pointer';
    thumb.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      openSuggLightbox({ set_img_url: imgUrl, name: (meta && meta.set_name) || r.setName });
    });
    row.appendChild(thumb);
  }
  var text = el('div', 'set-text');
  text.appendChild(el('div', 'set-name', r.setName + (r.year ? ' (' + r.year + ')' : '')));
  text.appendChild(el('div', 'set-num', optRowText(r)));
  row.appendChild(text);
  // v3.40: a tap opens the apply popup (only the bulk pieces that
  // fit this set), not the set's full inventory view.
  row.addEventListener('click', function () { openOptApply(listId, r.setKey); });
  return row;
}

function runOptimizer(listId, sortMode) {
  var list = findBulkList(listId);
  if (!list || !bulkOptWrap) return;
  if (sortMode) bulkOptSort = sortMode;
  bulkOptRun++;
  var runId = bulkOptRun;
  var wrap = bulkOptWrap;
  wrap.innerHTML = '';
  wrap.appendChild(el('h3', null, OPT_HEADING[bulkOptSort] || OPT_HEADING.pieces));
  wrap.appendChild(buildOptSortRow(listId));
  var resultsEl = el('div', 'bulk-opt-results');
  wrap.appendChild(resultsEl);
  var suggEl = el('div', 'bulk-opt-sugg');
  wrap.appendChild(suggEl);
  bulkSuggWrap = suggEl;
  wrap.appendChild(buildOptFooter(list));
  if (bulkOptSort === 'price') {
    resultsEl.appendChild(el('p', 'muted', 'Getting prices from BrickOwl…'));
    renderPriceResults(list, resultsEl, runId);
  } else {
    renderOptRows(resultsEl, rankBulkListSets(list, bulkOptSort, bulkOptBlind, bulkOptExcludeMinifig), list);
  }
  renderSuggestionsInto(suggEl, list);
  // A tracked set whose inventory hasn't arrived yet is missing
  // from this ranking — fetch it and re-rank when it lands, instead
  // of silently leaving the set out (v3.38).
  var missingSets = sets.filter(function (s) { return !getInventory(s.set_num); });
  if (missingSets.length) {
    wrap.appendChild(el('p', 'muted small', 'Still loading parts for ' + missingSets.map(function (s) { return s.set_name || s.set_num; }).join(', ') + ' — the ranking updates when they arrive.'));
    ensureInventories(missingSets.map(function (s) { return s.set_num; }), function () {
      if (runId === bulkOptRun && optViewId === listId) runOptimizer(listId, bulkOptSort);
    });
  }
}

/* ---------- Optimizer as its own view (v3.37) ----------
 * "Find optimal sets" opens the optimizer on its own page inside
 * the app — the bulk list behind it, the ranked sets at the top —
 * instead of rendering inline under the parts. The phone back
 * button goes back to the bulk list (opening pushes a history
 * entry, closing pops it back off, same pattern as the 3D viewer),
 * and an X top right closes it the same way. Tapping a result row
 * still opens that set, and leaves the optimizer view behind. */
var optViewId = null;
var optViewHistoryPushed = false;
function openOptimizerView(listId) {
  var list = findBulkList(listId);
  if (!list) return;
  optViewId = listId;
  if (typeof window !== 'undefined' && window.history && window.history.pushState) {
    try { window.history.pushState({ bfopt: true }, ''); optViewHistoryPushed = true; } catch (e) { optViewHistoryPushed = false; }
  }
  renderOptimizerView();
}
function renderOptimizerView() {
  var list = findBulkList(optViewId);
  var view = $('setView');
  if (viewObserver) { viewObserver.disconnect(); viewObserver = null; }
  view.innerHTML = '';
  viewPending = [];
  semiPending = [];
  coveredPending = [];
  bottomPending = [];
  viewRenderedKeys = {};
  viewMainGrid = null;
  semiGrid = null;
  coveredGrid = null;
  findLaterGrid = null;
  sectionBanners = {};
  sectionNotes = {};
  viewSentinel = null;
  viewMoreBtn = null;
  if (!list) { optViewId = null; bulkViewId = null; showEmpty(); return; }
  $('emptyState').hidden = true;
  $('progressWrap').hidden = true;
  var head = el('div', 'opt-view-head');
  var backBtn = el('button', 'btn btn-small btn-quiet', '← Back');
  backBtn.type = 'button';
  backBtn.addEventListener('click', function () { closeOptimizerView(); });
  head.appendChild(backBtn);
  head.appendChild(el('h2', 'opt-view-title', list.name));
  var xBtn = el('button', 'opt-view-x', '×');
  xBtn.type = 'button';
  xBtn.setAttribute('aria-label', 'Close optimizer');
  xBtn.addEventListener('click', function () { closeOptimizerView(); });
  head.appendChild(xBtn);
  view.appendChild(head);
  view.appendChild(el('p', 'muted', bulkListPieces(list) + ' pieces · ' + list.parts.length + ' lots · saved on this phone only'));
  bulkOptWrap = el('div', 'bulk-opt');
  view.appendChild(bulkOptWrap);
  runOptimizer(list.id, 'pieces');
  renderBulkLists();
}
function closeOptimizerView(fromPop) {
  if (!optViewId) return;
  optViewId = null;
  // The apply popup lives above the optimizer view; never leave it
  // stranded over the bulk list when the view goes away.
  if (optApplyModal && !optApplyModal.hidden) { optApplyHistoryPushed = false; optApplyModal.hidden = true; optApplyCtx = null; }
  if (optViewHistoryPushed && !fromPop) {
    optViewHistoryPushed = false;
    if (typeof window !== 'undefined' && window.history && window.history.back) {
      try { window.history.back(); } catch (e) {}
    }
  } else {
    optViewHistoryPushed = false;
  }
  if (bulkViewId) renderBulkListView();
  else loadSelected();
}

/* ---------- Optimizer apply popup (v3.40) ----------
 * Tapping a tracked set in the optimizer opens this popup — a
 * simplified set view listing ONLY the bulk pieces that fit that
 * set, each with an Add button. Adding credits the pieces to the
 * set (found counts up, via the scan-assignment path) and takes
 * them out of the bulk list. The popup stays open, its rows
 * refresh, and the optimizer results behind it re-rank. Closing
 * (X / tap-outside / Escape / phone back) returns to the optimizer
 * view — the same hide-then-back history shape as the suggestion
 * lightbox (v3.38), so the popstate handler sees the popup still
 * open and does not close the optimizer underneath. */
var optApplyModal = null, optApplyTitle = null, optApplySub = null,
    optApplyList = null, optApplyNote = null;
var optApplyCtx = null; // { listId, setKey, setName }
var optApplyHistoryPushed = false;

function ensureOptApplyModal() {
  if (optApplyModal) return optApplyModal;
  var overlay = document.createElement('div');
  overlay.className = 'confirm-modal opt-apply';
  overlay.hidden = true;
  var box = document.createElement('div');
  box.className = 'confirm-box';
  var head = document.createElement('div');
  head.className = 'opt-apply-head';
  optApplyTitle = document.createElement('h3');
  head.appendChild(optApplyTitle);
  var x = document.createElement('button');
  x.type = 'button'; x.className = 'opt-view-x'; x.textContent = '×';
  x.setAttribute('aria-label', 'Close');
  x.addEventListener('click', function () { closeOptApply(); });
  head.appendChild(x);
  box.appendChild(head);
  optApplySub = document.createElement('p');
  optApplySub.className = 'muted small';
  box.appendChild(optApplySub);
  optApplyList = document.createElement('div');
  optApplyList.className = 'opt-apply-list';
  box.appendChild(optApplyList);
  optApplyNote = document.createElement('p');
  optApplyNote.className = 'muted small';
  optApplyNote.hidden = true;
  box.appendChild(optApplyNote);
  var closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 'btn btn-quiet'; closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', function () { closeOptApply(); });
  box.appendChild(closeBtn);
  overlay.appendChild(box);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeOptApply(); });
  document.body.appendChild(overlay);
  optApplyModal = overlay;
  return overlay;
}

function renderOptApplyRows() {
  var ctx = optApplyCtx;
  if (!ctx || !optApplyModal) return;
  var list = findBulkList(ctx.listId);
  optApplyTitle.textContent = ctx.setName;
  optApplySub.textContent = 'Pieces from ' + (list ? list.name : 'this bulk list') + ' that fit this set.';
  optApplyList.innerHTML = '';
  var rows = list ? bulkAppliesToSet(list, ctx.setKey, bulkOptBlind, bulkOptExcludeMinifig) : [];
  if (!rows.length) {
    optApplyNote.textContent = 'No pieces from this bulk list fit ' + ctx.setName + ' right now.';
    optApplyNote.hidden = false;
    return;
  }
  optApplyNote.hidden = true;
  rows.forEach(function (r) {
    var row = el('div', 'opt-apply-row');
    // Piece photo (v3.49, Joseph: "so I know what I'm adding and
    // where") — the colour-true photo (primaryImg), not the lot's
    // stored image: a MOC lot's stored image is Rebrickable's generic
    // part photo in the wrong colour. A dead candidate tries the other
    // source before the thumbnail hides itself, like the set thumbnails.
    if (r.lot) {
      var applyUrls = photoCandidates(r.lot);
      if (applyUrls.length) {
        var thumb = document.createElement('img');
        thumb.className = 'opt-apply-thumb' + photoClassFor(effectiveColour(r.lot));
        var applyIdx = 0;
        thumb.src = applyUrls[0];
        thumb.alt = '';
        thumb.addEventListener('error', function () {
          applyIdx++;
          if (applyIdx < applyUrls.length && thumb.src !== applyUrls[applyIdx]) { thumb.src = applyUrls[applyIdx]; return; }
          thumb.style.display = 'none';
        });
        row.appendChild(thumb);
      }
    }
    var text = el('div', 'set-text');
    text.appendChild(el('div', 'set-name', r.name + ' · ' + r.colour));
    text.appendChild(el('div', 'set-num', r.cover + ' of ' + r.need + ' from bulk'));
    row.appendChild(text);
    var add = el('button', 'btn btn-small opt-apply-add', '+ Add');
    add.type = 'button';
    add.addEventListener('click', function () { optApplyAdd(r); });
    row.appendChild(add);
    optApplyList.appendChild(row);
  });
}

function openOptApply(listId, setKey) {
  var list = findBulkList(listId);
  var meta = findSet(setKey);
  if (!list || !meta) return;
  var m = ensureOptApplyModal();
  optApplyCtx = { listId: listId, setKey: setKey, setName: meta.set_name || setKey };
  renderOptApplyRows();
  m.hidden = false;
  if (typeof window !== 'undefined' && window.history && window.history.pushState) {
    try { window.history.pushState({ bfoptapply: true }, ''); optApplyHistoryPushed = true; } catch (e) { optApplyHistoryPushed = false; }
  }
}

function closeOptApply(fromPop) {
  if (!optApplyModal || optApplyModal.hidden) return;
  // Strict === true: the X listener wraps this in a closure, so a
  // click Event can never arrive here as fromPop — but keep the
  // lightbox's guard anyway. Don't hide yet when there is a history
  // entry to pop: the popstate that follows is what hides the
  // popup, and hiding here would blind the popstate handler into
  // closing the optimizer view underneath (v3.38).
  if (optApplyHistoryPushed && fromPop !== true) {
    try { window.history.back(); } catch (e) {}
    return;
  }
  optApplyHistoryPushed = false;
  optApplyModal.hidden = true;
  optApplyCtx = null;
}

function optApplyAdd(row) {
  var ctx = optApplyCtx;
  if (!ctx || !row) return;
  // The set may not be selected, so its counts map may not be in
  // memory: load it first, or changeRemaining would start that lot
  // from full qty and save a partial map, wiping the set's counts
  // (same guard as the scan-assignment flow).
  if (!remainingBySet[ctx.setKey]) remainingBySet[ctx.setKey] = loadCounts(ctx.setKey);
  applyFoundToN({ setKey: ctx.setKey, lot: row.lot }, row.cover);
  // Remove exactly the bulk colours the pool spent — in blind mode
  // or for an any-colour lot that can be several colours. Skip the
  // bulk-list view re-render: it would rebuild the optimizer view
  // underneath and reset its sort mode.
  row.spent.forEach(function (s) { removeScannedPart(ctx.listId, row.part, s.colour, s.qty, true); });
  renderOptApplyRows();
  if (optViewId === ctx.listId) runOptimizer(ctx.listId, bulkOptSort);
}

// Price mode: fetch every tracked set's cost to complete, then rank.
// A mode switch while fetching abandons the stale render (runId).
async function renderPriceResults(list, resultsEl, runId) {
  var results = rankBulkListSets(list, 'price', bulkOptBlind, bulkOptExcludeMinifig);
  var firstErr = null;
  for (var i = 0; i < results.length; i++) {
    var f = await fetchSetPrices(results[i].setKey, bulkOptBlind, bulkOptExcludeMinifig);
    if (f.error && !firstErr) firstErr = f.error;
    results[i].costUsd = (typeof f.totalUsd === 'number') ? f.totalUsd : null;
    results[i].unpricedLots = f.unpricedLots || 0;
  }
  if (runId !== bulkOptRun) return;
  results.sort(priceSort);
  resultsEl.innerHTML = '';
  if (firstErr) {
    resultsEl.appendChild(el('p', 'muted', priceErrorText(firstErr)));
  }
  renderOptRows(resultsEl, results, list);
}

/* ---------- Price mode: BrickOwl through get-prices (v3.36) ----------
 * The app never calls BrickOwl directly — the key lives in the
 * get-prices Edge Function. Prices are cached on this device for 7
 * days (keyed by part+colour, or by part alone when Colour doesn't
 * matter is on), so a repeat ranking costs no BrickOwl calls. Only
 * part lots are priced: sticker sheets and minifig lots (the rock
 * monsters) have no BrickOwl part price, so they are counted as
 * unpriced and left out of the total, never guessed. */
var PRICE_TTL_MS = 7 * 24 * 3600 * 1000;
var PRICE_CHUNK = 200; // the get-prices function takes at most 200 items per call
function loadPriceCache() {
  var v = LS.get('bf:prices', {});
  return (v && typeof v === 'object') ? v : {};
}
function savePriceCache(c) { LS.set('bf:prices', c); }
function priceCacheKey(design, blColour, blind) {
  return blind ? String(design) + '|any' : String(design) + '|' + String(blColour);
}
function fmtUsd(n) { return '$' + Number(n).toFixed(2); }
// Pieces still to find for one lot of one set, read straight from
// the saved counts (works for sets that aren't selected, whose
// counts map isn't in memory).
function remOfLot(setKey, lot) {
  var counts = LS.get(countsKey(setKey), null);
  if (!counts || typeof counts[lot.id] !== 'number') return lot.qty;
  return Math.max(0, Math.min(lot.qty, counts[lot.id]));
}
function remainingPriceLines(setKey, blind, excludeMinifig) {
  var inv = getInventory(setKey);
  var lines = [], unpriced = 0;
  if (!inv) return { lines: lines, unpriced: unpriced };
  var byKey = {};
  inv.items.forEach(function (lot) {
    var rem = remOfLot(setKey, lot);
    if (rem <= 0) return;
    // Exclude minifigures: the lot is left out of the price and out
    // of the unpriced count — ignored entirely, on neither side.
    if (excludeMinifig && isMinifigLot(lot)) return;
    if (lot.cat === 'Stickers') { unpriced++; return; }
    var blp = brickLinkPartFor(lot, rem);
    if (blp.skip || blp.type !== 'P') { unpriced++; return; }
    var bl = brickLinkColourId(lot);
    if (bl === undefined) { unpriced++; return; }
    var key = priceCacheKey(partNumOf(lot), bl, blind);
    var ln = byKey[key];
    if (!ln) {
      ln = { key: key, design_id: partNumOf(lot), bl_colour: bl, qty: 0, lots: 0, blind: blind };
      byKey[key] = ln;
      lines.push(ln);
    }
    ln.qty += rem;
    ln.lots++;
  });
  return { lines: lines, unpriced: unpriced };
}
var GETPRICES_NO_RETRY = { no_api_key: 1, bad_request: 1, unauthorized: 1 };
// The error code from a failed Edge Function invoke. supabase-js
// puts the function's JSON body on res.error.context in the test
// double; in the browser the context is the Response, whose body
// has to be read. Either way the code (no_api_key, bad_request…)
// comes back instead of the generic "not deployed".
async function fnErrorCode(res) {
  var ctx = res && res.error && res.error.context;
  if (!ctx) return null;
  if (typeof ctx.error === 'string') return ctx.error;
  if (ctx && typeof ctx.json === 'function') {
    try {
      var b = await ctx.json();
      if (b && typeof b.error === 'string') return b.error;
    } catch (e) {}
  }
  return null;
}
async function invokeGetPrices(body) {
  var lastRes = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    var res;
    try {
      res = await sb.functions.invoke('get-prices', { body: body });
    } catch (e) {
      if (attempt === 0) continue;
      throw e;
    }
    lastRes = res;
    var payload = (res && res.data) || null;
    if (payload && payload.ok) return res;
    var code = (payload && payload.error) || null;
    if (!code) code = await fnErrorCode(res);
    if (code && GETPRICES_NO_RETRY[code]) return res;
    if (attempt === 0) continue;
    return res;
  }
  return lastRes;
}
function priceErrorText(code) {
  if (code === 'no_api_key') return 'Price mode isn\'t set up yet — add API4BRICKS_API_KEY (free, api4bricks.com) and/or APISH_API_KEY (free, api.sh), in the Supabase dashboard (Edge Functions > Secrets), then deploy the get-prices function.';
  if (code === 'unauthorized') return 'Log in first — pricing needs an account.';
  if (code === 'bad_request') return 'Something odd was sent for pricing — try again.';
  if (code === 'network') return 'Couldn\'t reach the price service — check your connection and try again.';
  if (code === 'not_deployed') return 'The get-prices function isn\'t deployed yet — deploy it from the Supabase dashboard (Edge Functions > Deploy get-prices).';
  if (code === 'brickowl_key') return 'BrickOwl rejected the key — the BRICKOWL_API_KEY secret in Supabase doesn\'t match a current key from your BrickOwl account. Check it in the dashboard (Edge Functions > Secrets) and try again.';
  if (code === 'ebay_no_listing') return 'eBay has no listing for these parts right now (its search matches the part number in the listing title).';
  if (code === 'ebay_key') return 'eBay rejected the App ID — check EBAY_APP_ID and EBAY_CERT_ID in the Supabase dashboard (Edge Functions > Secrets).';
  if (code === 'ebay_no_cert') return 'The eBay App ID is set but the Cert ID is missing — add EBAY_CERT_ID in the Supabase dashboard (Edge Functions > Secrets).';
  if (code === 'ebay_busy') return 'eBay is busy right now — wait a minute and try again.';
  if (code === 'no_colour') return 'BrickOwl has no colour match for these parts, so nothing could be priced.';
  if (code === 'no_listing') return 'BrickOwl has no listing for these parts, so nothing could be priced.';
  if (code === 'no_usd') return 'No US store lists these parts new in dollars right now.';
  if (code === 'rate_limited') return 'BrickOwl is busy right now — wait a minute and try again.';
  return 'Pricing isn\'t available right now — try again.';
}
// The get-prices function returns ok:true with a per-item reason
// when a lot can't be priced — the app used to throw those reasons
// away and show a silent $0.00. When nothing prices at all, the
// most common reason becomes the error the row shows.
function priceReasonCode(reasons) {
  var best = null, bestN = 0;
  Object.keys(reasons || {}).forEach(function (reason) {
    if (reasons[reason] > bestN) { bestN = reasons[reason]; best = reason; }
  });
  if (!best) return 'unknown';
  // eBay reasons first: "eBay rejected the App ID" carries a 403 in
  // some wordings, and the BrickOwl 40x test below would mislabel it.
  if (/eBay has no listing/.test(best)) return 'ebay_no_listing';
  if (/eBay rejected/.test(best)) return 'ebay_key';
  if (/cert is missing/.test(best)) return 'ebay_no_cert';
  if (/eBay is busy/.test(best)) return 'ebay_busy';
  if (/40[13]/.test(best)) return 'brickowl_key';
  if (/no BrickOwl colour/.test(best)) return 'no_colour';
  if (/no listing/.test(best)) return 'no_listing';
  if (/no US store/.test(best)) return 'no_usd';
  if (/busy/.test(best)) return 'rate_limited';
  return 'unknown';
}
async function fetchSetPrices(setKey, blind, excludeMinifig) {
  if (!sb || !user) return { error: 'unauthorized', totalUsd: null, unpricedLots: 0 };
  var r = remainingPriceLines(setKey, blind, excludeMinifig);
  var cache = loadPriceCache();
  var now = Date.now();
  var total = 0, unpriced = r.unpriced, missing = [];
  var seen = {};
  var gotPrice = false;
  r.lines.forEach(function (ln) {
    var c = cache[ln.key];
    if (c && typeof c.usd === 'number' && c.usd > 0 && (now - c.at) < PRICE_TTL_MS) {
      total += ln.qty * c.usd;
      gotPrice = true;
    } else if (!seen[ln.key]) {
      seen[ln.key] = 1;
      missing.push(ln);
    }
  });
  // The function takes at most 200 items per call — a big set (the
  // Death Star has over a thousand lots) is sent in chunks, so the
  // whole set no longer fails with one bad_request.
  var firstErr = null;
  var reasons = {};
  var pricedKeys = {};
  if (missing.length) {
    for (var ci = 0; ci < missing.length; ci += PRICE_CHUNK) {
      var chunk = missing.slice(ci, ci + PRICE_CHUNK);
      var res;
      try {
        res = await invokeGetPrices({ items: chunk, country: 'US' });
      } catch (e) {
        if (!firstErr) firstErr = 'network';
        break;
      }
      var payload = (res && res.data) || null;
      if (!payload || !payload.ok) {
        if (!firstErr) {
          var code = (payload && payload.error) || null;
          if (!code) code = await fnErrorCode(res);
          firstErr = code || ((res && res.error) ? 'not_deployed' : 'unknown');
        }
        break;
      }
      var fresh = {};
      (payload.prices || []).forEach(function (p) {
        fresh[p.key] = p.usd;
        pricedKeys[p.key] = 1;
        cache[p.key] = { usd: p.usd, at: now };
      });
      savePriceCache(cache);
      (payload.unpriced || []).forEach(function (u) {
        var reason = u.reason || 'unpriced';
        reasons[reason] = (reasons[reason] || 0) + 1;
      });
      chunk.forEach(function (ln) {
        if (typeof fresh[ln.key] === 'number') { total += ln.qty * fresh[ln.key]; gotPrice = true; }
      });
    }
    missing.forEach(function (ln) { if (!pricedKeys[ln.key]) unpriced += ln.lots; });
  }
  if (missing.length && !gotPrice) {
    // Nothing priced at all — say why instead of a silent $0.00.
    return { error: firstErr || priceReasonCode(reasons), totalUsd: null, unpricedLots: unpriced };
  }
  return { totalUsd: total, unpricedLots: unpriced };
}

/* ---------- All-sets suggestions: the full catalog (v3.36) ----------
 * The tracked optimizer only ranks sets already downloaded. This
 * section asks Rebrickable, through the suggest-sets Edge Function,
 * which sets in the whole catalog share parts with the bulk list.
 * The function returns candidates with lotsCovered (distinct bulk
 * lots the set contains) and num_parts; "missing" is the upper
 * bound num_parts - lotsCovered, because Rebrickable's parts-in-sets
 * answers carry no per-set quantity for the part. Exact piece counts
 * appear once the set is imported — one tap on Add to My sets, which
 * runs the existing import path. Tracked sets never appear here:
 * they stay in the section above. Results are cached on this device
 * for 30 days under a key built from the bulk list's parts, so a
 * repeat ranking costs no Rebrickable calls. */
var SUGGEST_TTL_MS = 30 * 24 * 3600 * 1000;
var SUGGEST_MAX_PARTS = 12;
// Blind mode checks each part in its most common other colours too
// (tweak E) — 1 colours call + up to 3 sets calls per part — so a
// blind batch is capped at 4 parts to stay near 20 seconds.
var SUGGEST_MAX_PARTS_BLIND = 4;
function suggestBatchSize() { return bulkOptBlind ? SUGGEST_MAX_PARTS_BLIND : SUGGEST_MAX_PARTS; }
var SUGGEST_SHOW = 10;
function suggestCacheKeyFor(parts, blind, excludeMinifig) {
  var keys = (parts || []).map(function (p) { return p.part + '|' + p.colour + '|' + p.qty; }).sort();
  // v2 (v3.47): candidates now carry shared keys for the piece
  // count — entries cached before v3.42 have none, so they must
  // not be served; the new key forces one fresh fetch.
  return keys.join(';') + (blind ? '|blind' : '|exact') + (excludeMinifig ? '|nominifig' : '|minifig') + '|v2';
}
function loadSuggestCache() {
  var v = LS.get('bf:suggest', {});
  return (v && typeof v === 'object') ? v : {};
}
function saveSuggestCache(c) { LS.set('bf:suggest', c); }
function saveSuggestState() {
  var key = bulkSuggState.cacheKey;
  if (!key) return;
  var c = loadSuggestCache();
  c[key] = { at: Date.now(), candidates: bulkSuggState.candidates, remaining: bulkSuggState.remaining };
  saveSuggestCache(c);
}
// Distinct bulk lots, biggest first (the function checks twelve per
// call, so the bulkiest parts go first). bl_colour is the BrickLink
// id when the display colour has one, else null — the function
// resolves the rest by name. With Exclude minifigures on, bulk parts
// that are minifigure lots in a tracked set are left out of the
// query, so minifigures never drive a suggestion match. The
// candidate sets themselves can't be filtered the same way —
// Rebrickable's parts-in-sets answers carry no per-set minifig
// breakdown — so a candidate's missing count still includes its
// minifigures until the set is imported; the results note says so.
function isMinifigBulkPart(part, colour, blind) {
  for (var i = 0; i < sets.length; i++) {
    var inv = getInventory(sets[i].set_num);
    if (!inv) continue;
    for (var j = 0; j < inv.items.length; j++) {
      var lot = inv.items[j];
      if (partNumOf(lot) !== part) continue;
      if (!blind && (lot.colour || '') !== colour) continue;
      if (isMinifigLot(lot)) return true;
    }
  }
  return false;
}
// Rarity cache (tweak A): the suggest-sets function returns the true
// set count per queried part+colour (page.count) as partCounts. A
// part in 3 sets identifies its set far faster than one in 1,200,
// so the next suggestion run queries the rarest bulk lots first
// instead of the biggest. Counts live 90 days — set membership
// barely moves, and the app re-checks any part it queries anyway.
// Entries are keyed "part|colour" -> {sets, at}; the value is kept
// whole so a future caller can show the count.
var PART_RARITY_TTL_MS = 90 * 24 * 60 * 60 * 1000;
function readPartRarity() {
  try {
    var raw = localStorage.getItem('bf:partRarity');
    if (!raw) return {};
    var obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return {};
    var now = Date.now(), kept = {}, changed = false;
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (v && typeof v.sets === 'number' && typeof v.at === 'number' && now - v.at <= PART_RARITY_TTL_MS) kept[k] = v;
      else changed = true;
    });
    if (changed) { try { localStorage.setItem('bf:partRarity', JSON.stringify(kept)); } catch (e) {} }
    return kept;
  } catch (e) { return {}; }
}
function notePartCounts(partCounts) {
  if (!partCounts || !partCounts.length) return;
  var map = readPartRarity(), now = Date.now();
  partCounts.forEach(function (pc) {
    if (!pc || !pc.part || !pc.colour || typeof pc.sets !== 'number') return;
    map[pc.part + '|' + pc.colour] = { sets: pc.sets, at: now };
  });
  try { localStorage.setItem('bf:partRarity', JSON.stringify(map)); } catch (e) {}
}
// Rare-first ordering for the distinct bulk parts: known-rarity
// parts first, fewest sets first (a tie goes to the bigger lot);
// parts with no cached count after, biggest first. The first run
// on a fresh list still goes biggest-first and fills the cache; the
// re-check after a colour fix is the one that runs rare-first.
function orderBulkPartsByRarity(parts) {
  var map = readPartRarity();
  return parts.slice().sort(function (a, b) {
    var ra = map[a.part + '|' + a.colour], rb = map[b.part + '|' + b.colour];
    if (ra && rb) {
      if (ra.sets !== rb.sets) return ra.sets - rb.sets;
      return b.qty - a.qty;
    }
    if (ra) return -1;
    if (rb) return 1;
    return b.qty - a.qty;
  });
}
function distinctBulkParts(list, excludeMinifig, blind) {
  var byKey = {}, order = [];
  (list.parts || []).forEach(function (p) {
    if (excludeMinifig && isMinifigBulkPart(p.part, p.colour, blind)) return;
    // Blind mode matches by part number, and the function checks
    // the part's most common other colours itself — so one entry
    // per part, not one per colour. Without this, a part in three
    // colours eats three of the four blind batch slots, and the
    // set the bulk came from is discovered one part at a time
    // instead of four at a time, so it never rises to the top of
    // the most-from-bulk list. The entry keeps the bulk's biggest
    // colour of the part, so the function's first query for it is
    // the commonest one.
    var k = blind ? p.part : p.part + '|' + p.colour;
    var it = byKey[k];
    if (!it) { it = byKey[k] = { part: p.part, colour: p.colour, qty: 0, bl_colour: null }; order.push(it); }
    it.qty += p.qty;
    if (blind) {
      var cq = it._cq || (it._cq = {});
      cq[p.colour] = (cq[p.colour] || 0) + p.qty;
      if (cq[p.colour] > (cq[it.colour] || 0)) it.colour = p.colour;
    }
  });
  order.forEach(function (it) {
    delete it._cq;
    var bl = BRICKLINK_COLOUR[it.colour];
    it.bl_colour = (bl === undefined) ? null : bl;
  });
  return orderBulkPartsByRarity(order);
}
// Same ranking rules as the Edge Function's suggest.ts, so cached
// candidates re-sort locally when the sort mode changes.
function rankSuggestionsLocal(cands, mode) {
  var list = (cands || []).slice();
  function missing(c) { return (typeof c.missingUpper === 'number') ? c.missingUpper : Math.max(0, c.num_parts - c.lotsCovered); }
  if (mode === 'newest') {
    list.sort(function (a, b) {
      var ya = (a.year === null || a.year === undefined) ? -1 : a.year;
      var yb = (b.year === null || b.year === undefined) ? -1 : b.year;
      if (yb !== ya) return yb - ya;
      if (b.lotsCovered !== a.lotsCovered) return b.lotsCovered - a.lotsCovered;
      return a.name < b.name ? -1 : 1;
    });
  } else if (mode === 'fewest' || mode === 'price') {
    list.sort(function (a, b) {
      if (missing(a) !== missing(b)) return missing(a) - missing(b);
      if (b.lotsCovered !== a.lotsCovered) return b.lotsCovered - a.lotsCovered;
      return a.name < b.name ? -1 : 1;
    });
  } else {
    list.sort(function (a, b) {
      if (b.lotsCovered !== a.lotsCovered) return b.lotsCovered - a.lotsCovered;
      if (a.num_parts !== b.num_parts) return a.num_parts - b.num_parts;
      return a.name < b.name ? -1 : 1;
    });
  }
  return list;
}
// Merge a fresh batch of candidates into the running list. Batches
// cover disjoint parts, so a set found in both batches adds its lot
// counts together; missing is recomputed from the new total. The
// shared lot keys union the same way, so the pieces count (tweak D)
// stays right across batches; when either side has no shared keys
// (a pre-v3.42 cache entry), the union is empty and the row falls
// back to the old lots-only text instead of a wrong number.
function mergeCandidates(into, fresh) {
  var byNum = {};
  into.forEach(function (c) { byNum[c.set_num] = c; });
  (fresh || []).forEach(function (c) {
    var ex = byNum[c.set_num];
    if (!ex) {
      var copy = { set_num: c.set_num, name: c.name, year: c.year, num_parts: c.num_parts, set_img_url: c.set_img_url, lotsCovered: c.lotsCovered, missingUpper: c.missingUpper, shared: (c.shared || []).slice() };
      into.push(copy);
      byNum[c.set_num] = copy;
      return;
    }
    ex.lotsCovered += c.lotsCovered;
    ex.missingUpper = Math.max(0, ex.num_parts - ex.lotsCovered);
    if (Array.isArray(ex.shared) && Array.isArray(c.shared)) {
      var seen = {};
      ex.shared.forEach(function (k) { seen[k] = 1; });
      c.shared.forEach(function (k) { if (!seen[k]) { seen[k] = 1; ex.shared.push(k); } });
      ex.shared.sort();
    } else {
      ex.shared = [];
    }
  });
  return into;
}
// Bulk pieces used by one suggestion (tweak D): the sum of the bulk
// quantities for the lots this set shares. Exact mode matches by
// part+colour; blind mode matches by part number and sums every
// colour of that part in the bulk list, since the match may have
// come through another colour. Returns null when the candidate
// carries no shared keys — a pre-v3.42 cache entry — so the caller
// keeps the old lots-only text.
// The subtitle under a suggestion row. The exact piece count leads
// (v3.47, Joseph: "Shares 3 lots" doesn't say how much of the bulk
// a set actually uses) — "Uses 8 pieces from bulk · 2 lots · 50
// pieces total · up to 48 missing". With the set's inventory in
// hand (exact, v3.48) both numbers are exact, so no "up to":
// "Uses 96 pieces from bulk · 5 lots · 110 pieces total ·
// 14 missing". Without shared keys there is no piece count to
// show, so the row falls back to the lots-only text it had before.
function suggSub(c, pieces, exact) {
  var lots = c.lotsCovered + ' lot' + (c.lotsCovered === 1 ? '' : 's');
  var tail = ' · ' + c.num_parts + ' pieces total';
  if (exact) {
    return 'Uses ' + exact.covered + ' piece' + (exact.covered === 1 ? '' : 's') + ' from bulk · ' + lots + tail + ' · ' + exact.missing + ' missing';
  }
  var missing = (typeof c.missingUpper === 'number') ? c.missingUpper : Math.max(0, c.num_parts - c.lotsCovered);
  if (pieces === null || pieces === undefined) return 'Shares ' + lots + tail + ' · up to ' + missing + ' missing';
  return 'Uses ' + pieces + ' piece' + (pieces === 1 ? '' : 's') + ' from bulk · ' + lots + tail + ' · up to ' + missing + ' missing';
}
// Exact coverage for a suggestion row (v3.48): the lots-based
// "up to N missing" is a guess — each shared lot covers at least
// one piece of the set, but a lot can cover many (5 shared lots
// held 96 pieces of a 110-piece set, so the true missing was 14,
// not "up to 105"). With the set's inventory the missing count is
// exact, using the same min() match the tracked optimizer uses: a
// set lot takes min(set qty, bulk qty), drawn from a shared bulk
// pool per part so a part in two colours can't be counted twice
// in blind mode. Returns null when the inventory isn't in hand
// yet, so the row keeps the lots-based estimate until it lands.
function suggExactCoverage(c, list, blind) {
  var inv = getInventory(c.set_num);
  if (!inv || !Array.isArray(inv.items)) return null;
  var pool = {};
  (list.parts || []).forEach(function (p) {
    var k = blind ? p.part : p.part + '|' + p.colour;
    pool[k] = (pool[k] || 0) + p.qty;
  });
  var covered = 0;
  inv.items.forEach(function (it) {
    var k = blind ? partNumOf(it) : partNumOf(it) + '|' + it.colour;
    var bq = pool[k] || 0;
    if (!bq) return;
    var take = Math.min(it.qty, bq);
    covered += take;
    pool[k] = bq - take;
  });
  return { covered: covered, missing: Math.max(0, c.num_parts - covered) };
}
// Background inventory fetch for suggestion rows (v3.48). One loop
// at a time; a set already tried this session is never retried, and
// the loop stops if the user moved to another bulk list. A set
// whose inventory lands re-renders the suggestions, upgrading its
// row from the lots estimate to exact counts.
var suggInvQueue = [];
var suggInvRunning = false;
var suggInvTried = {};
function suggDelay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function suggEnsureInventories(setNums, listId) {
  if (!sb) return;
  (setNums || []).forEach(function (n) {
    if (!n || getInventory(n) || suggInvTried[n] || suggInvQueue.indexOf(n) !== -1) return;
    suggInvQueue.push(n);
  });
  runSuggInvQueue(listId);
}
async function runSuggInvQueue(listId) {
  if (suggInvRunning) return;
  suggInvRunning = true;
  while (suggInvQueue.length) {
    var setNum = suggInvQueue.shift();
    if (!setNum || suggInvTried[setNum] || getInventory(setNum)) continue;
    suggInvTried[setNum] = true;
    if (!bulkSuggState || bulkSuggState.listId !== listId) break;
    var inv = null, usedImport = false;
    try { inv = await fetchSetInventory(setNum); } catch (e) { inv = null; }
    if (!inv) {
      // Not in the shared table: fetch it from Rebrickable through
      // import-set, which also writes the table row for next time.
      // Never while a suggestion batch is in flight — the two share
      // one Rebrickable key — so wait it out first.
      var waits = 0;
      while (bulkSuggState && bulkSuggState.status === 'loading' && waits < 26) {
        await suggDelay(1500);
        waits++;
        if (!bulkSuggState || bulkSuggState.listId !== listId) break;
      }
      if (!bulkSuggState || bulkSuggState.listId !== listId) break;
      usedImport = true;
      try {
        var res = await invokeImportSet({ set_num: setNum }, null);
        var payload = (res && res.data) || null;
        if (payload && payload.ok && payload.inventory) {
          INVENTORIES[setNum] = payload.inventory;
          inv = payload.inventory;
        }
      } catch (e) { inv = null; }
    }
    if (inv) {
      var list = findBulkList(listId);
      if (list && bulkSuggState && bulkSuggState.listId === listId) renderSuggestionsInto(bulkSuggWrap, list);
    }
    // Pause between Rebrickable-touching calls so the shared key
    // isn't hammered; a table read costs nothing, so it needs none.
    if (usedImport) await suggDelay(1500);
  }
  suggInvRunning = false;
}
function bulkPiecesForCandidate(c, list, blind) {
  if (!c || !Array.isArray(c.shared) || !c.shared.length || !list) return null;
  var total = 0;
  (list.parts || []).forEach(function (p) {
    var key = blind ? p.part : p.part + '|' + p.colour;
    if (c.shared.indexOf(key) === -1) return;
    total += p.qty;
  });
  return total;
}
var SUGGEST_NO_RETRY = { no_api_key: 1, bad_request: 1, unauthorized: 1, rate_limited: 1 };
// Generation counter for suggestion fetches (v3.38): the results
// start automatically when the optimizer opens now, so a fetch can
// be in flight when a newer one starts — a stale fetch must never
// overwrite the newer run's results.
var suggRun = 0;
async function invokeSuggestSets(body) {
  var lastRes = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    var res;
    try {
      res = await sb.functions.invoke('suggest-sets', { body: body });
    } catch (e) {
      if (attempt === 0) continue;
      throw e;
    }
    lastRes = res;
    var payload = (res && res.data) || null;
    if (payload && payload.ok) return res;
    var code = (payload && payload.error) || null;
    if (!code) code = await fnErrorCode(res);
    if (code && SUGGEST_NO_RETRY[code]) return res;
    if (attempt === 0) continue;
    return res;
  }
  return lastRes;
}
function suggestErrorText(code) {
  if (code === 'no_api_key') return 'Suggestions aren\'t set up yet — the Rebrickable key (REBRICKABLE_API_KEY) is missing in the Supabase dashboard (Edge Functions > Secrets).';
  if (code === 'rate_limited') return 'Rebrickable is busy right now (its limit is about 1 call a second) — wait a minute and try again.';
  if (code === 'unauthorized') return 'Log in first — suggestions need an account.';
  if (code === 'bad_request') return 'Something odd was sent for suggestions — try again.';
  if (code === 'network') return 'Couldn\'t reach the suggestions service — check your connection and try again.';
  if (code === 'not_deployed') return 'The suggest-sets function isn\'t deployed yet — deploy it from the Supabase dashboard (Edge Functions > Deploy suggest-sets).';
  return 'Suggestions aren\'t available right now — try again.';
}
async function findSuggestions(listId, more) {
  var list = findBulkList(listId);
  if (!list) return;
  var parts = distinctBulkParts(list, bulkOptExcludeMinifig, bulkOptBlind);
  if (!parts.length) return;
  var myRun = ++suggRun;
  if (!more) {
    var key = suggestCacheKeyFor(parts, bulkOptBlind, bulkOptExcludeMinifig);
    var cached = loadSuggestCache()[key];
    if (cached && (Date.now() - cached.at) < SUGGEST_TTL_MS) {
      var cachedCands = cached.candidates || [];
      // fnV42 from the cached candidates: the v3.42 function returns
      // shared keys on every candidate and the older one on none —
      // mergeCandidates stamps shared: [] on the latter, so only
      // a non-empty shared list counts. A cached old-function
      // result still shows the redeploy note instead of silently
      // showing lots-only rows.
      var cachedFnV42 = cachedCands.length ? cachedCands.some(function (c) { return Array.isArray(c.shared) && c.shared.length > 0; }) : null;
      bulkSuggState = { listId: listId, status: 'done', candidates: cachedCands, queried: [], partial: false, unmapped: [], error: '', remaining: cached.remaining || [], cacheKey: key, page: 1, fnV42: cachedFnV42 };
      renderSuggestionsInto(bulkSuggWrap, list);
      return;
    }
    bulkSuggState = { listId: listId, status: 'loading', candidates: [], queried: [], partial: false, unmapped: [], error: '', remaining: parts.slice(), cacheKey: key, page: 1, fnV42: null };
    renderSuggestionsInto(bulkSuggWrap, list);
    await fetchSuggestBatch(list, parts.slice(0, suggestBatchSize()), myRun);
    return;
  }
  var next = bulkSuggState.remaining.slice(0, suggestBatchSize());
  if (!next.length) return;
  bulkSuggState.status = 'loading';
  renderSuggestionsInto(bulkSuggWrap, list);
  await fetchSuggestBatch(list, next, myRun);
}
async function fetchSuggestBatch(list, batch, runToken) {
  var res;
  try {
    res = await invokeSuggestSets({ parts: batch, blind: bulkOptBlind });
  } catch (e) {
    if (runToken !== suggRun) return; // a newer fetch owns the results now
    bulkSuggState.status = 'error';
    bulkSuggState.error = 'network';
    renderSuggestionsInto(bulkSuggWrap, list);
    return;
  }
  if (runToken !== suggRun) return; // a newer fetch owns the results now
  var payload = (res && res.data) || null;
  if (!payload || !payload.ok) {
    var code = (payload && payload.error) || null;
    bulkSuggState.status = 'error';
    bulkSuggState.error = code || (res && res.error ? 'not_deployed' : 'unknown');
    renderSuggestionsInto(bulkSuggWrap, list);
    return;
  }
  mergeCandidates(bulkSuggState.candidates, payload.candidates || []);
  bulkSuggState.queried = (bulkSuggState.queried || []).concat(payload.queried || []);
  bulkSuggState.partial = !!payload.partial;
  bulkSuggState.unmapped = (bulkSuggState.unmapped || []).concat(payload.unmapped || []);
  bulkSuggState.remaining = (bulkSuggState.remaining || []).slice(batch.length);
  bulkSuggState.status = 'done';
  // Rarity cache (tweak A): the true set counts feed the rare-first
  // order on the next run. fnV42 records whether the deployed
  // function is the v3.42 one — blind discovery needs it (tweak E).
  notePartCounts(payload.partCounts);
  bulkSuggState.fnV42 = Array.isArray(payload.partCounts);
  // New candidates arrived, so the ranked list changed underneath
  // the pager — back to page 1 rather than an empty page (v3.39).
  bulkSuggState.page = 1;
  saveSuggestState();
  renderSuggestionsInto(bulkSuggWrap, list);
}
/* ---------- Suggestion sort + pager (v3.39) ----------
 * The suggestions section has its own sort row — "Most of bulk"
 * ranks by lots shared (the honest metric: Rebrickable's
 * parts-in-sets answers carry no per-set quantities). The row
 * itself leads with the exact pieces used when the candidate
 * carries shared keys ("Uses N pieces from bulk", v3.47),
 * falling back to "Shares N lots" without them — and once the
 * set's inventory lands (v3.48, fetched in the background for
 * the rows on screen), both numbers go exact: the missing count
 * drops its "up to". Changing the sort or turning a page
 * re-renders only; nothing is re-fetched. */
function buildSuggSortRow(list) {
  var row = el('div', 'bulk-actions sugg-sort');
  function sortBtn(mode, label) {
    var b = el('button', 'btn btn-small' + (bulkSuggSort === mode ? '' : ' btn-quiet'), label);
    b.type = 'button';
    b.addEventListener('click', function () {
      if (bulkSuggSort === mode) return;
      bulkSuggSort = mode;
      LS.set('bf:suggSort', mode);
      bulkSuggState.page = 1;
      renderSuggestionsInto(bulkSuggWrap, list);
    });
    row.appendChild(b);
    return b;
  }
  sortBtn('bulk', 'Most of bulk');
  sortBtn('fewest', 'Fewest missing');
  sortBtn('newest', 'Newest');
  return row;
}
function buildSuggPager(list, page, totalPages, total) {
  var pager = el('div', 'sugg-pager');
  var prev = el('button', 'btn btn-small sugg-page-prev', '←');
  prev.type = 'button';
  prev.setAttribute('aria-label', 'Previous page of suggestions');
  prev.disabled = page <= 1;
  prev.addEventListener('click', function () {
    if (bulkSuggState.page > 1) { bulkSuggState.page--; renderSuggestionsInto(bulkSuggWrap, list); }
  });
  pager.appendChild(prev);
  var first = (page - 1) * SUGGEST_SHOW + 1;
  var last = Math.min(page * SUGGEST_SHOW, total);
  pager.appendChild(el('span', 'sugg-pager-label', 'Page ' + page + ' of ' + totalPages + ' · ' + first + '–' + last + ' of ' + total));
  var next = el('button', 'btn btn-small sugg-page-next', '→');
  next.type = 'button';
  next.setAttribute('aria-label', 'Next page of suggestions');
  next.disabled = page >= totalPages;
  next.addEventListener('click', function () {
    if (bulkSuggState.page < totalPages) { bulkSuggState.page++; renderSuggestionsInto(bulkSuggWrap, list); }
  });
  pager.appendChild(next);
  return pager;
}
function renderSuggestionsInto(wrap, list) {
  if (!wrap) return;
  if (!list || bulkSuggState.listId !== list.id) {
    bulkSuggState = { listId: list ? list.id : null, status: 'idle', candidates: [], queried: [], partial: false, unmapped: [], error: '', remaining: [], cacheKey: null, page: 1 };
  }
  wrap.innerHTML = '';
  wrap.appendChild(el('h3', null, 'Sets you don\'t track yet'));
  if (bulkOptExcludeMinifig) {
    wrap.appendChild(el('p', 'muted small', 'Minifigures excluded from the match — minifig pieces in this bulk list didn\'t drive these suggestions. A candidate\'s missing count still includes its minifigures until you import it.'));
  }
  var st = bulkSuggState;
  if (st.status === 'idle') {
    // No extra tap: the recommendations start checking the full
    // catalog as soon as the optimizer opens, so a set the bulk
    // list was built from shows up without hunting for a button
    // (v3.38). The 30-day cache makes repeat opens free; the
    // loading state below covers the wait.
    if (!distinctBulkParts(list, bulkOptExcludeMinifig, bulkOptBlind).length) {
      wrap.appendChild(el('p', 'muted', 'Scan some pieces first — suggestions check the full catalog against this list.'));
      return;
    }
    findSuggestions(list.id, false);
    return;
  }
  if (st.status === 'loading') {
    wrap.appendChild(el('p', 'muted', 'Checking the full catalog… Rebrickable answers about one part a second, so a big bulk list takes a while.' + (bulkOptBlind ? ' Colour doesn\'t matter is on, so each part is also checked in its most common other colours — that takes a few seconds per part.' : '')));
    return;
  }
  if (st.status === 'error') {
    wrap.appendChild(el('p', 'muted', suggestErrorText(st.error)));
    var retry = el('button', 'btn btn-small', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', function () { findSuggestions(list.id, false); });
    wrap.appendChild(retry);
    return;
  }
  // Product collections and other bundle entries carry num_parts 0
  // on Rebrickable — they share parts but can't be built from a
  // bulk pile, and they used to crowd out real sets at the top (the
  // ranking prefers the smallest piece count among equal coverage).
  var fresh = st.candidates.filter(function (c) { return !findSet(c.set_num) && (c.num_parts || 0) > 0; });
  var ranked = rankSuggestionsLocal(fresh, bulkSuggSort);
  if (!ranked.length) {
    var anyUntracked = st.candidates.some(function (c) { return !findSet(c.set_num); });
    wrap.appendChild(el('p', 'muted', anyUntracked
      ? 'The untracked sets sharing parts with this bulk list have no piece count on Rebrickable (product collections and bundles), so they can\'t be ranked as buildable sets.'
      : 'No untracked set shares a part with this bulk list.'));
  } else {
    wrap.appendChild(buildSuggSortRow(list));
    var totalPages = Math.max(1, Math.ceil(ranked.length / SUGGEST_SHOW));
    // Never land on an empty page: clamp after anything that shrank
    // the pool (an import removes a row). Resets to 1 happen where
    // the list changes — sort change, new batch, new bulk list.
    var page = Math.min(Math.max(1, st.page || 1), totalPages);
    st.page = page;
    var first = (page - 1) * SUGGEST_SHOW;
    ranked.slice(first, first + SUGGEST_SHOW).forEach(function (c) {
      var row = el('div', 'bulk-opt-row sugg-row');
      if (c.set_img_url) {
        var thumb = document.createElement('img');
        thumb.className = 'sugg-thumb';
        thumb.src = c.set_img_url;
        thumb.alt = '';
        thumb.addEventListener('error', function () { thumb.style.display = 'none'; });
        thumb.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); openSuggLightbox(c); });
        row.appendChild(thumb);
      }
      var text = el('div', 'set-text');
      text.appendChild(el('div', 'set-name', c.name + (c.year ? ' (' + c.year + ')' : '')));
      var pieces = bulkPiecesForCandidate(c, list, bulkOptBlind);
      var exact = suggExactCoverage(c, list, bulkOptBlind);
      var sub = suggSub(c, pieces, exact);
      text.appendChild(el('div', 'set-num', sub));
      row.appendChild(text);
      var add = el('button', 'btn btn-small sugg-add', 'Add to My sets');
      add.type = 'button';
      add.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); addSuggestedSet(c.set_num, add); });
      row.appendChild(add);
      wrap.appendChild(row);
    });
    if (totalPages > 1) {
      wrap.appendChild(buildSuggPager(list, page, totalPages, ranked.length));
    }
    // Exact numbers need each set's inventory: fetch any missing
    // ones for the rows on screen (table first, then import-set one
    // at a time in the background) — rows upgrade from the lots
    // estimate to exact counts as inventories land.
    suggEnsureInventories(ranked.slice(first, first + SUGGEST_SHOW).map(function (c) { return c.set_num; }), list.id);
  }
  if (st.partial && st.remaining.length) {
    var more = el('button', 'btn btn-small', 'Check ' + st.remaining.length + ' more part' + (st.remaining.length === 1 ? '' : 's'));
    more.type = 'button';
    more.addEventListener('click', function () { findSuggestions(list.id, true); });
    wrap.appendChild(more);
    wrap.appendChild(el('p', 'muted small', 'Only the first parts have been checked so far — more parts may surface more sets.'));
  } else if (st.partial) {
    wrap.appendChild(el('p', 'muted small', 'Rebrickable was busy, so some parts weren\'t checked — try again in a bit.'));
  }
  if (st.unmapped.length) {
    wrap.appendChild(el('p', 'muted small', 'Not checked (' + st.unmapped.length + '): ' + st.unmapped.map(function (u) { return u.part + ' ' + u.colour; }).join(', ') + '.'));
  }
  // The deployed function is pre-v3.42 (no partCounts): it returns
  // no shared keys, so no row can show a piece count — in blind
  // mode blind matching is also still colour-locked. Say so in
  // either mode; the fix is the same redeploy.
  if (st.status === 'done' && !st.remaining.length && st.fnV42 === false) {
    wrap.appendChild(el('p', 'muted small', bulkOptBlind
      ? 'Colour doesn\'t matter needs the updated suggest-sets function — redeploy it from the Supabase dashboard (Edge Functions > Deploy suggest-sets) and these results will widen to other colours.'
      : 'Piece counts need the updated suggest-sets function — redeploy it from the Supabase dashboard (Edge Functions > Deploy suggest-sets) and each set will show how many pieces it uses from your bulk.'));
  }
}
async function addSuggestedSet(setNum, btn) {
  if (findSet(setNum)) { btn.textContent = 'Added ✓'; btn.disabled = true; return; }
  btn.disabled = true;
  btn.textContent = 'Adding…';
  var res;
  try {
    res = await invokeImportSet({ set_num: setNum }, null);
  } catch (e) {
    btn.disabled = false;
    btn.textContent = 'Add to My sets';
    return;
  }
  var payload = (res && res.data) || null;
  if (!payload || !payload.ok) {
    btn.disabled = false;
    btn.textContent = 'Add to My sets';
    return;
  }
  pendingImport = {
    set_num: payload.set.set_num, name: payload.set.name, year: payload.set.year,
    num_parts: payload.set.num_parts, set_img_url: payload.set.set_img_url,
    inventory: payload.inventory, lots: payload.lots, pieces: payload.pieces,
    cached: !!payload.cached
  };
  addImportedSet(false);
  bulkSuggState.candidates = bulkSuggState.candidates.filter(function (c) { return c.set_num !== setNum; });
  saveSuggestState();
  // The ranked list shrank by one row — back to page 1 (v3.39).
  bulkSuggState.page = 1;
  runOptimizer(bulkSuggState.listId, bulkOptSort);
}

/* ---------- Suggestion set picture lightbox (v3.37) ----------
 * Tap a suggestion's thumbnail and the set picture opens large, on
 * a dark overlay — X top right, tap outside the picture, Escape, or
 * the phone back button all close it (same history pattern as the
 * 3D viewer: opening pushes an entry, closing pops it back off). */
var suggLightboxEl = null, suggLightboxImg = null, suggLightboxHistoryPushed = false;
function ensureSuggLightbox() {
  if (suggLightboxEl) return suggLightboxEl;
  var overlay = document.createElement('div');
  overlay.className = 'sugg-lightbox';
  overlay.hidden = true;
  var close = document.createElement('button');
  close.type = 'button'; close.className = 'sugg-lightbox-close'; close.textContent = '×';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', function () { closeSuggLightbox(); });
  overlay.appendChild(close);
  suggLightboxImg = document.createElement('img');
  suggLightboxImg.className = 'sugg-lightbox-img';
  suggLightboxImg.alt = '';
  overlay.appendChild(suggLightboxImg);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeSuggLightbox(); });
  document.body.appendChild(overlay);
  suggLightboxEl = overlay;
  return overlay;
}
function openSuggLightbox(c) {
  if (!c || !c.set_img_url) return;
  var m = ensureSuggLightbox();
  suggLightboxImg.src = c.set_img_url;
  suggLightboxImg.alt = c.name || '';
  m.hidden = false;
  if (typeof window !== 'undefined' && window.history && window.history.pushState) {
    try { window.history.pushState({ bfsugg: true }, ''); suggLightboxHistoryPushed = true; } catch (e) { suggLightboxHistoryPushed = false; }
  }
}
function closeSuggLightbox(fromPop) {
  if (!suggLightboxEl || suggLightboxEl.hidden) return;
  // Strict === true: the X listener used to pass this function
  // directly, so a real browser handed it the click Event as
  // fromPop — truthy, which would skip the back() and leave the
  // history entry behind for the next back press to misroute.
  if (suggLightboxHistoryPushed && fromPop !== true) {
    // Don't hide yet: the popstate that follows this back() is what
    // hides the lightbox. Hiding here would blind the popstate
    // handler — it checks the lightbox is open, sees it shut, and
    // closes the optimizer view underneath instead (v3.38: X used to
    // dump the user all the way back to the bulk list).
    try { window.history.back(); } catch (e) {}
    return;
  }
  suggLightboxHistoryPushed = false;
  suggLightboxEl.hidden = true;
}

/* ---------- Camera scan ---------- */
var scanState = { listId: null, stream: null, identifying: false, lastRequestAt: 0, lastColour: null, pending: null };
var scanOverlay = null, scanVideo = null, scanCanvas = null, scanStatusEl = null,
    scanCaptureBtn = null, scanConfirmEl = null, scanPhotoEl = null,
    scanPartNumEl = null, scanPartNameEl = null, scanScoreEl = null,
    scanColourSel = null, scanMetaEl = null, scanDoneBtn = null, scanCancelBtn = null,
    scanQtyEl = null, scanQtyMinusBtn = null, scanQtyPlusBtn = null,
    scanChipsEl = null,
    scanControlsEl = null, scanFileInput = null, scanViewListBtn = null;
var scanPickerModal = null, scanPickerList = null, scanNewNameInput = null, scanPickerMsg = null, scanCreateBtn = null;

function ensureScanPicker() {
  if (scanPickerModal) return scanPickerModal;
  var overlay = document.createElement('div');
  overlay.className = 'confirm-modal hunt-chooser';
  overlay.hidden = true;
  var box = document.createElement('div');
  box.className = 'confirm-box';
  var title = document.createElement('h3');
  title.textContent = 'Scan into a bulk list';
  box.appendChild(title);
  var sub = document.createElement('p');
  sub.textContent = 'Point the camera at one piece at a time. Brickognize names the part; you pick the colour.';
  box.appendChild(sub);
  scanPickerList = document.createElement('div');
  scanPickerList.className = 'scan-picker-list';
  box.appendChild(scanPickerList);
  // v3.75 — Just scan: no bulk list. The piece is identified, then a
  // popup shows every tracked set it can go to (exact), every set it
  // kinda works for (same part, other colour), or a not-needed note.
  var justBtn = document.createElement('button');
  justBtn.type = 'button'; justBtn.className = 'hunt-choice'; justBtn.textContent = 'Just scan';
  var justDetail = document.createElement('span');
  justDetail.className = 'hunt-need';
  justDetail.textContent = 'check my sets';
  justBtn.appendChild(justDetail);
  justBtn.addEventListener('click', function () { hideScanPicker(); startScan(null); });
  box.appendChild(justBtn);
  var newRow = document.createElement('div');
  newRow.className = 'scan-new-row';
  scanNewNameInput = document.createElement('input');
  scanNewNameInput.type = 'text';
  scanNewNameInput.placeholder = 'New list name, e.g. BAM bin 3';
  scanNewNameInput.setAttribute('aria-label', 'New bulk list name');
  newRow.appendChild(scanNewNameInput);
  var createBtn = document.createElement('button');
  createBtn.type = 'button'; createBtn.className = 'btn btn-small'; createBtn.textContent = 'Create & scan';
  scanCreateBtn = createBtn;
  createBtn.addEventListener('click', function () {
    var name = (scanNewNameInput.value || '').trim();
    if (!name) { scanPickerMsg.textContent = 'Give the list a name first.'; return; }
    var l = createBulkList(name);
    hideScanPicker();
    startScan(l.id);
  });
  newRow.appendChild(createBtn);
  box.appendChild(newRow);
  scanPickerMsg = document.createElement('p');
  scanPickerMsg.className = 'auth-msg';
  box.appendChild(scanPickerMsg);
  var cancel = document.createElement('button');
  cancel.type = 'button'; cancel.className = 'btn btn-quiet'; cancel.textContent = 'Cancel';
  cancel.addEventListener('click', hideScanPicker);
  box.appendChild(cancel);
  overlay.appendChild(box);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) hideScanPicker(); });
  document.body.appendChild(overlay);
  scanPickerModal = overlay;
  return overlay;
}
function hideScanPicker() { if (scanPickerModal) scanPickerModal.hidden = true; }
function openScanPicker() {
  var m = ensureScanPicker();
  scanPickerList.innerHTML = '';
  scanPickerMsg.textContent = '';
  if (!bulkLists.length) {
    scanPickerList.appendChild(el('p', 'muted', 'No bulk lists yet — name your first one below.'));
  }
  bulkLists.forEach(function (l) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'hunt-choice';
    btn.textContent = l.name;
    var need = document.createElement('span');
    need.className = 'hunt-need';
    need.textContent = bulkListPieces(l) + ' pieces';
    btn.appendChild(need);
    btn.addEventListener('click', function () { hideScanPicker(); startScan(l.id); });
    scanPickerList.appendChild(btn);
  });
  scanNewNameInput.value = '';
  m.hidden = false;
}

function ensureScanOverlay() {
  if (scanOverlay) return scanOverlay;
  var overlay = document.createElement('div');
  overlay.className = 'scan-overlay';
  overlay.hidden = true;
  var box = document.createElement('div');
  box.className = 'scan-box';
  scanVideo = document.createElement('video');
  scanVideo.className = 'scan-video';
  scanVideo.setAttribute('playsinline', '');
  scanVideo.setAttribute('muted', '');
  box.appendChild(scanVideo);
  scanControlsEl = document.createElement('div');
  scanControlsEl.className = 'scan-controls';
  scanCaptureBtn = document.createElement('button');
  scanCaptureBtn.type = 'button'; scanCaptureBtn.className = 'btn'; scanCaptureBtn.textContent = '📷 Scan piece';
  scanCaptureBtn.addEventListener('click', captureScan);
  scanControlsEl.appendChild(scanCaptureBtn);
  scanStatusEl = document.createElement('p');
  scanStatusEl.className = 'scan-status';
  scanStatusEl.textContent = 'Point the camera at one piece and tap Scan piece.';
  scanControlsEl.appendChild(scanStatusEl);
  var fileLabel = document.createElement('label');
  fileLabel.className = 'scan-file-label';
  fileLabel.textContent = 'Or pick a photo: ';
  scanFileInput = document.createElement('input');
  scanFileInput.type = 'file';
  scanFileInput.setAttribute('accept', 'image/*');
  scanFileInput.addEventListener('change', function () {
    if (scanFileInput.files && scanFileInput.files[0]) onScanFile(scanFileInput.files[0]);
    scanFileInput.value = '';
  });
  fileLabel.appendChild(scanFileInput);
  scanControlsEl.appendChild(fileLabel);
  scanViewListBtn = document.createElement('button');
  scanViewListBtn.type = 'button'; scanViewListBtn.className = 'btn btn-quiet'; scanViewListBtn.textContent = 'View list';
  scanViewListBtn.addEventListener('click', function () { closeScan(); openBulkList(scanState.listId); });
  scanControlsEl.appendChild(scanViewListBtn);
  var closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 'btn btn-quiet'; closeBtn.textContent = '✕ Close';
  closeBtn.addEventListener('click', closeScan);
  scanControlsEl.appendChild(closeBtn);
  box.appendChild(scanControlsEl);
  scanConfirmEl = document.createElement('div');
  scanConfirmEl.className = 'scan-confirm';
  scanConfirmEl.hidden = true;
  scanPhotoEl = document.createElement('img');
  scanPhotoEl.className = 'scan-photo';
  scanPhotoEl.alt = '';
  scanConfirmEl.appendChild(scanPhotoEl);
  scanPartNumEl = document.createElement('div');
  scanPartNumEl.className = 'scan-partnum';
  scanConfirmEl.appendChild(scanPartNumEl);
  scanPartNameEl = document.createElement('div');
  scanPartNameEl.className = 'scan-partname';
  scanConfirmEl.appendChild(scanPartNameEl);
  scanScoreEl = document.createElement('div');
  scanScoreEl.className = 'scan-score muted small';
  scanConfirmEl.appendChild(scanScoreEl);
  // Sampled-colour chips (v3.36): one-tap corrections above the
  // picker. Empty and hidden until a scan samples a colour.
  scanChipsEl = document.createElement('div');
  scanChipsEl.className = 'scan-chips';
  scanChipsEl.hidden = true;
  scanConfirmEl.appendChild(scanChipsEl);
  var colourLabel = document.createElement('label');
  colourLabel.className = 'scan-colour-label';
  colourLabel.textContent = 'Colour ';
  scanColourSel = document.createElement('select');
  scanColourSel.className = 'scan-colour';
  scanColourSel.addEventListener('change', function (e) { onScanColourChange(e.target.value); });
  colourLabel.appendChild(scanColourSel);
  scanConfirmEl.appendChild(colourLabel);
  // Quantity stepper (v3.36): how many of this piece were scanned.
  // Default 1, floor 1. It moves the bulk-list count live, so Done
  // and Cancel both see the right number of copies.
  var qtyRow = document.createElement('div');
  qtyRow.className = 'scan-qty-row';
  qtyRow.appendChild(el('span', 'scan-qty-label', 'Quantity '));
  scanQtyMinusBtn = el('button', 'build-step-btn', '−');
  scanQtyMinusBtn.type = 'button';
  scanQtyMinusBtn.setAttribute('aria-label', 'One fewer of this piece');
  scanQtyMinusBtn.addEventListener('click', function () { setScanQty((scanState.pending ? scanState.pending.qty : 1) - 1); });
  qtyRow.appendChild(scanQtyMinusBtn);
  scanQtyEl = el('span', 'scan-qty', '1');
  qtyRow.appendChild(scanQtyEl);
  scanQtyPlusBtn = el('button', 'build-step-btn', '+');
  scanQtyPlusBtn.type = 'button';
  scanQtyPlusBtn.setAttribute('aria-label', 'One more of this piece');
  scanQtyPlusBtn.addEventListener('click', function () { setScanQty((scanState.pending ? scanState.pending.qty : 1) + 1); });
  qtyRow.appendChild(scanQtyPlusBtn);
  scanConfirmEl.appendChild(qtyRow);
  scanMetaEl = document.createElement('p');
  scanMetaEl.className = 'scan-meta muted small';
  scanConfirmEl.appendChild(scanMetaEl);
  var btnRow = document.createElement('div');
  btnRow.className = 'confirm-buttons';
  scanDoneBtn = document.createElement('button');
  scanDoneBtn.type = 'button'; scanDoneBtn.className = 'btn'; scanDoneBtn.textContent = '✓ Done';
  scanDoneBtn.addEventListener('click', confirmScanDone);
  btnRow.appendChild(scanDoneBtn);
  scanCancelBtn = document.createElement('button');
  scanCancelBtn.type = 'button'; scanCancelBtn.className = 'btn btn-quiet'; scanCancelBtn.textContent = 'Cancel';
  scanCancelBtn.addEventListener('click', cancelScanPending);
  btnRow.appendChild(scanCancelBtn);
  scanConfirmEl.appendChild(btnRow);
  box.appendChild(scanConfirmEl);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  scanOverlay = overlay;
  return overlay;
}

async function startScan(listId) {
  var list = listId ? findBulkList(listId) : null;
  if (listId && !list) return; // listId null = Just scan (v3.75)
  scanState.listId = listId;
  scanState.pending = null;
  var overlay = ensureScanOverlay();
  scanConfirmEl.hidden = true;
  scanControlsEl.hidden = false;
  if (scanViewListBtn) scanViewListBtn.hidden = !listId;
  scanVideo.hidden = false;
  overlay.hidden = false;
  scanStatusEl.textContent = 'Point the camera at one piece and tap Scan piece.';
  var md = (typeof navigator !== 'undefined') ? navigator.mediaDevices : null;
  if (!md || !md.getUserMedia) {
    scanStatusEl.textContent = 'This browser can\'t open the camera — pick a photo below instead.';
    return;
  }
  try {
    var stream = await md.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (scanState.stream && scanState.stream !== stream) stopScanStream();
    scanState.stream = stream;
    scanVideo.srcObject = stream;
    if (scanVideo.play) {
      try {
        var pr = scanVideo.play();
        if (pr && pr.catch) pr.catch(function () {});
      } catch (e) {}
    }
  } catch (e) {
    scanStatusEl.textContent = 'Camera blocked — allow camera access for this site, or pick a photo below instead.';
  }
}
function stopScanStream() {
  if (scanState.stream && scanState.stream.getTracks) {
    scanState.stream.getTracks().forEach(function (t) { if (t.stop) t.stop(); });
  }
  scanState.stream = null;
}
function closeScan() {
  stopScanStream();
  scanState.pending = null;
  if (scanOverlay) scanOverlay.hidden = true;
}

function captureScan() {
  if (scanState.identifying) return;
  if (!scanVideo || !scanVideo.videoWidth) {
    scanStatusEl.textContent = 'Camera isn\'t ready yet — wait a second and try again, or pick a photo below.';
    return;
  }
  if (!scanCanvas) scanCanvas = document.createElement('canvas');
  var ctx = scanCanvas.getContext ? scanCanvas.getContext('2d') : null;
  if (!ctx || !scanCanvas.toBlob) {
    scanStatusEl.textContent = 'Capture isn\'t available in this browser — pick a photo below instead.';
    return;
  }
  scanCanvas.width = scanVideo.videoWidth;
  scanCanvas.height = scanVideo.videoHeight;
  ctx.drawImage(scanVideo, 0, 0, scanCanvas.width, scanCanvas.height);
  var photo = '';
  try { photo = scanCanvas.toDataURL('image/jpeg', 0.85); } catch (e) { photo = ''; }
  scanCanvas.toBlob(function (blob) {
    if (blob) identifyPart(blob, photo);
    else scanStatusEl.textContent = 'Couldn\'t grab a frame — try again.';
  }, 'image/jpeg', 0.85);
}

function onScanFile(file) {
  if (typeof FileReader === 'undefined') {
    scanStatusEl.textContent = 'Photo upload isn\'t available in this browser.';
    return;
  }
  var reader = new FileReader();
  reader.onload = function () {
    var dataUrl = String(reader.result || '');
    // Draw the picked photo onto the sampling canvas first, so the
    // Brickognize bounding box (in the photo's own pixels) maps
    // onto the canvas 1:1, exactly like the camera frame does.
    drawPhotoToSampleCanvas(dataUrl, function () { identifyPart(file, dataUrl); });
  };
  reader.onerror = function () { scanStatusEl.textContent = 'Couldn\'t read that photo — try another.'; };
  reader.readAsDataURL(file);
}

// Draw a data-URL photo onto the sampling canvas at its natural
// size. Calls done() once drawn — or at once when the image can't
// be drawn in this browser, so identification still runs, just
// without colour sampling.
function drawPhotoToSampleCanvas(dataUrl, done) {
  if (typeof Image === 'undefined') { done(); return; }
  var img = new Image();
  img.onload = function () {
    try {
      if (!scanCanvas) scanCanvas = document.createElement('canvas');
      var ctx = scanCanvas.getContext ? scanCanvas.getContext('2d') : null;
      if (ctx && img.naturalWidth) {
        scanCanvas.width = img.naturalWidth;
        scanCanvas.height = img.naturalHeight;
        ctx.drawImage(img, 0, 0);
      }
    } catch (e) {}
    done();
  };
  img.onerror = function () { done(); };
  img.src = dataUrl;
}

// Brickognize's answer: { items: [{ id, name, score }], bounding_box }
// — the best match first, empty items when nothing was recognised.
// No colour in the response, which is why the confirm card asks for
// one — but the top-level bounding_box (pixel coordinates in the
// submitted image, verified live 2026-11-26: { left, upper, right,
// lower, image_width, image_height }) tells the sampler where the
// piece is, so the colour can be read off the photo.
function parseBrickognizeResponse(json) {
  if (!json || !json.items || !json.items.length) return null;
  var it = json.items[0];
  if (!it || it.id === undefined || it.id === null || String(it.id) === '') return null;
  var bb = (json && json.bounding_box) || null;
  var box = null;
  if (bb && isFinite(bb.left) && isFinite(bb.upper) && isFinite(bb.right) && isFinite(bb.lower) && bb.image_width > 0 && bb.image_height > 0) {
    box = { left: bb.left, upper: bb.upper, right: bb.right, lower: bb.lower, image_width: bb.image_width, image_height: bb.image_height };
  }
  return { part: String(it.id), name: String(it.name || ''), score: (typeof it.score === 'number') ? it.score : null, box: box };
}

// Nearest LEGO colours to a sampled RGB, closest first, among the
// colours the picker can offer. Options with no RGB entry are never
// picked. Ties break alphabetically, so the solid twin wins over
// its transparent twin (Red before Trans-Red — same RGB).
function nearestLegoColours(rgb, options, n) {
  var scored = [];
  (options || []).forEach(function (name) {
    var ref = LEGO_COLOUR_RGB[name];
    if (!ref) return;
    var dr = rgb.r - ref[0], dg = rgb.g - ref[1], db = rgb.b - ref[2];
    scored.push({ colour: name, d: dr * dr + dg * dg + db * db });
  });
  scored.sort(function (a, b) { return (a.d - b.d) || (a.colour < b.colour ? -1 : 1); });
  return scored.slice(0, n || 3).map(function (s) { return s.colour; });
}

// Average colour of a canvas region, ignoring near-white pixels so
// a pale surface doesn't wash the piece out. box is in the image's
// own pixels (a Brickognize bounding_box); it is scaled onto the
// canvas when the two differ in size. No box means the centre 40%
// square — the piece is usually centred. Returns { r, g, b } or
// null when nothing usable was sampled (no canvas, no pixels, or
// every pixel near-white, as with a white piece on a white surface
// photographed too bright — then the caller falls back to the
// last-used colour). Large regions are stride-sampled to ~40k
// pixels so a full video frame doesn't stall the confirm card.
function sampleCanvasColour(canvas, box) {
  if (!canvas || !canvas.getContext) return null;
  var ctx = canvas.getContext('2d');
  if (!ctx || !ctx.getImageData || !canvas.width || !canvas.height) return null;
  var x0, y0, x1, y1;
  if (box && isFinite(box.left) && isFinite(box.upper) && isFinite(box.right) && isFinite(box.lower) && box.image_width > 0 && box.image_height > 0) {
    var sx = canvas.width / box.image_width, sy = canvas.height / box.image_height;
    x0 = Math.max(0, Math.floor(box.left * sx));
    y0 = Math.max(0, Math.floor(box.upper * sy));
    x1 = Math.min(canvas.width, Math.ceil(box.right * sx));
    y1 = Math.min(canvas.height, Math.ceil(box.lower * sy));
  } else {
    var w = Math.floor(canvas.width * 0.4), h = Math.floor(canvas.height * 0.4);
    x0 = Math.floor((canvas.width - w) / 2);
    y0 = Math.floor((canvas.height - h) / 2);
    x1 = x0 + w;
    y1 = y0 + h;
  }
  if (x1 <= x0 || y1 <= y0) return null;
  // Centre half only (v3.42): the box edges hold the table, the
  // shadow and the neighbouring pieces — the piece itself fills the
  // middle. A uniform frame is unaffected: its centre is the same
  // colour as the whole.
  var cw = x1 - x0, ch = y1 - y0;
  x0 = Math.floor(x0 + cw * 0.25);
  y0 = Math.floor(y0 + ch * 0.25);
  x1 = Math.ceil(x1 - cw * 0.25);
  y1 = Math.ceil(y1 - ch * 0.25);
  if (x1 <= x0 || y1 <= y0) return null;
  var img;
  try { img = ctx.getImageData(x0, y0, x1 - x0, y1 - y0); } catch (e) { return null; }
  var d = img && img.data;
  if (!d || !d.length) return null;
  var step = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 40000)));
  // Average only the brightest half of the non-near-white samples,
  // by lightness (r+g+b). Shadowed and edge pixels are the dark
  // half — dropping them is what stops a Dark Grey piece reading
  // as Trans-Brown and a Dark Tan one as Brown: the audit's dark
  // samples sat within a few RGB points of the wrong colour.
  var samples = [];
  for (var i = 0; i + 2 < d.length; i += 4 * step) {
    var pr = d[i], pg = d[i + 1], pb = d[i + 2];
    if (pr > 250 && pg > 250 && pb > 250) continue;
    samples.push([pr, pg, pb]);
  }
  if (!samples.length) return null;
  samples.sort(function (a, b) { return (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]); });
  var half = Math.max(1, Math.ceil(samples.length / 2));
  var r = 0, g = 0, b = 0;
  for (var j = 0; j < half; j++) { r += samples[j][0]; g += samples[j][1]; b += samples[j][2]; }
  return { r: Math.round(r / half), g: Math.round(g / half), b: Math.round(b / half) };
}

// Sample the colour of the piece just identified, off the captured
// frame (scanCanvas holds the exact frame that was submitted for
// the camera path, and the picked photo at natural size for the
// file path). Returns { colour, top3, rgb } or null.
function sampleScanColour(box, options) {
  var rgb = sampleCanvasColour(scanCanvas, box);
  if (!rgb) return null;
  var top = nearestLegoColours(rgb, options, 3);
  if (!top.length) return null;
  return { colour: top[0], top3: top, rgb: rgb };
}

async function identifyPart(blob, photo) {
  if (scanState.identifying) return;
  // Brickognize is keyless at ~1 request/sec — don't stack calls.
  if (Date.now() - scanState.lastRequestAt < 1100) {
    scanStatusEl.textContent = 'Wait a moment, then scan again.';
    return;
  }
  scanState.identifying = true;
  scanState.lastRequestAt = Date.now();
  scanCaptureBtn.disabled = true;
  scanStatusEl.textContent = 'Identifying…';
  try {
    var fd = new FormData();
    fd.append('query_image', blob, 'part.jpg');
    var res = await fetch('https://api.brickognize.com/predict/parts/', { method: 'POST', body: fd });
    if (!res.ok) throw new Error('http ' + res.status);
    var data = await res.json();
    var found = parseBrickognizeResponse(data);
    if (!found) {
      scanStatusEl.textContent = 'No part recognised — try again, closer up on a plain background.';
      return;
    }
    handleIdentified(scanState.listId, found.part, found.name, found.score, photo, found.box);
  } catch (e) {
    scanStatusEl.textContent = 'Identification failed — check your connection and try again.';
  } finally {
    scanState.identifying = false;
    scanCaptureBtn.disabled = false;
  }
}

// The piece is added the moment it is identified; the confirm card
// lets Joseph fix the colour and the quantity, and Cancel takes it
// back out. pending.qty is this scan's copies; pending.base is how
// many of this part+colour were already in the list, so the stepper
// and Cancel both count from the right starting point. The colour
// starts as the sampled colour when the photo gives one (v3.36) —
// the top-3 chips sit above the picker for a one-tap correction —
// else the last-used colour, else Black. pending.sampledTop3 keeps
// the chips around so a colour change re-renders their active state.
function handleIdentified(listId, part, name, score, photo, box) {
  ensureScanOverlay();
  var list = listId ? findBulkList(listId) : null;
  if (listId && !list) return;
  var options = scanColourOptions();
  var sampled = sampleScanColour(box, options);
  var colour = sampled ? sampled.colour
    : ((scanState.lastColour && options.indexOf(scanState.lastColour) >= 0)
      ? scanState.lastColour : 'Black');
  if (sampled) scanState.lastColour = colour;
  var base = list ? bulkListQty(list, part, colour) : 0;
  if (list) addScannedPart(listId, part, name, colour);
  scanState.pending = { listId: listId, part: part, name: name, colour: colour, qty: 1, base: base, sampledTop3: sampled ? sampled.top3 : null };
  scanPhotoEl.src = photo || '';
  scanPartNumEl.textContent = part;
  scanPartNameEl.textContent = name || 'Unknown part';
  scanScoreEl.textContent = (score === null) ? '' :
    (score < 0.6 ? 'Low confidence (' + Math.round(score * 100) + '%) — check the number before trusting it.'
                 : 'Confidence ' + Math.round(score * 100) + '%');
  scanColourSel.innerHTML = '';
  options.forEach(function (c) {
    var opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    scanColourSel.appendChild(opt);
  });
  scanColourSel.value = colour;
  renderScanChips(scanState.pending.sampledTop3);
  syncScanQty();
  updateScanMeta();
  scanControlsEl.hidden = true;
  scanVideo.hidden = true;
  scanConfirmEl.hidden = false;
}
// The sampled-colour chips: the top-3 nearest colours as one-tap
// buttons above the picker. The manual picker stays the override —
// a chip tap is just a faster way to pick. Hidden when the photo
// gave no sample.
function renderScanChips(names) {
  if (!scanChipsEl) return;
  scanChipsEl.innerHTML = '';
  if (!names || !names.length) { scanChipsEl.hidden = true; return; }
  scanChipsEl.hidden = false;
  scanChipsEl.appendChild(el('span', 'scan-chips-label', 'Looks like: '));
  names.forEach(function (name) {
    var b = el('button', 'btn btn-small scan-chip' + ((scanState.pending && scanState.pending.colour === name) ? ' on' : ''), name);
    b.type = 'button';
    b.addEventListener('click', function () { onScanColourChange(name); });
    scanChipsEl.appendChild(b);
  });
}
// Quantity stepper: the bulk list holds base + qty copies of this
// scan's part+colour. The floor is 1 — a scan always adds at least
// one piece; Cancel is how a scan is undone entirely.
function setScanQty(n) {
  var p = scanState.pending;
  if (!p) return;
  n = Math.max(1, n);
  p.qty = n;
  if (p.listId) setScannedQty(p.listId, p.part, p.colour, p.base + n);
  syncScanQty();
  updateScanMeta();
}
function syncScanQty() {
  var p = scanState.pending;
  var n = p ? p.qty : 1;
  if (scanQtyEl) scanQtyEl.textContent = String(n);
  if (scanQtyMinusBtn) scanQtyMinusBtn.disabled = n <= 1;
}
function updateScanMeta() {
  if (!scanState.pending) return;
  if (!scanState.pending.listId) {
    scanMetaEl.textContent = 'Just scan — Done checks which of your sets this piece can go to.';
    return;
  }
  var list = findBulkList(scanState.pending.listId);
  scanMetaEl.textContent = list
    ? 'Added to ' + list.name + ' — ' + bulkListPieces(list) + ' pieces in this list.'
    : '';
}
function onScanColourChange(newColour) {
  var p = scanState.pending;
  if (!p || !newColour || newColour === p.colour) return;
  // Move this scan's copies (not the whole row) to the new colour.
  if (p.listId) setScannedQty(p.listId, p.part, p.colour, p.base);
  var list = p.listId ? findBulkList(p.listId) : null;
  var baseNew = list ? bulkListQty(list, p.part, newColour) : 0;
  if (list) for (var i = 0; i < p.qty; i++) addScannedPart(p.listId, p.part, p.name, newColour);
  p.colour = newColour;
  p.base = baseNew;
  scanState.lastColour = newColour;
  // A chip tap changes the colour without touching the select, so
  // keep the picker and the chips showing the same colour.
  if (scanColourSel) scanColourSel.value = newColour;
  renderScanChips(p.sampledTop3);
  updateScanMeta();
}
function confirmScanDone() {
  var p = scanState.pending;
  scanState.pending = null;
  scanConfirmEl.hidden = true;
  // Only ask where the piece goes when there is a choice: the bulk
  // list plus at least one tracked set that still needs this exact
  // part+colour. Otherwise it stays in the bulk list silently.
  if (p && (!p.listId || setsNeedingScannedPart(p.part, p.colour).length ||
            setsKindaForScannedPart(p.part, p.colour).length)) { showScanAssign(p); return; }
  scanControlsEl.hidden = false;
  scanVideo.hidden = false;
  scanStatusEl.textContent = 'Point the camera at the next piece and tap Scan piece.';
}
function cancelScanPending() {
  var p = scanState.pending;
  // Take this scan's copies back out, leaving whatever was already
  // in the list (base) untouched.
  if (p && p.listId) setScannedQty(p.listId, p.part, p.colour, p.base);
  scanState.pending = null;
  scanConfirmEl.hidden = true;
  scanControlsEl.hidden = false;
  scanVideo.hidden = false;
  scanStatusEl.textContent = 'Piece removed — scan the next one when ready.';
}

/* ---------- Scan assignment popup (v3.35) ----------
 * Done on the confirm card asks where this piece goes. The bulk
 * list is always the first row — the piece is already there, so
 * that tap just keeps it. Below it, every tracked set that still
 * needs this exact part + colour, each with its need for the piece
 * and its overall progress. A tap on a set moves the piece out of
 * the bulk list and credits it as found there, through the same
 * applyFoundTo path the All-view minus tap uses. If no tracked set
 * needs it, the bulk-list row stands alone with a note saying so.
 * Unlike setsNeedingPart (selected sets only, for the minus tap),
 * this covers all tracked sets — and it reads the saved counts
 * straight from local storage, because a set that isn't selected
 * has no counts map in memory yet. */
var scanAssignModal = null, scanAssignList = null, scanAssignSub = null, scanAssignNote = null;
var scanAssignPending = null;
function ensureScanAssignModal() {
  if (scanAssignModal) return scanAssignModal;
  var overlay = document.createElement('div');
  overlay.className = 'confirm-modal scan-assign';
  overlay.hidden = true;
  var box = document.createElement('div');
  box.className = 'confirm-box';
  var headRow = document.createElement('div');
  headRow.className = 'assign-head';
  var backBtn = document.createElement('button');
  backBtn.type = 'button'; backBtn.className = 'btn btn-quiet assign-back'; backBtn.textContent = '\u2190 Back';
  backBtn.setAttribute('aria-label', 'Back to scanning');
  backBtn.addEventListener('click', closeScanAssign);
  headRow.appendChild(backBtn);
  var title = document.createElement('h3');
  title.textContent = 'Where should this piece go?';
  headRow.appendChild(title);
  var xBtn = document.createElement('button');
  xBtn.type = 'button'; xBtn.className = 'btn btn-quiet assign-x'; xBtn.textContent = '\u2715';
  xBtn.setAttribute('aria-label', 'Close');
  xBtn.addEventListener('click', function () { hideScanAssign(); closeScan(); });
  headRow.appendChild(xBtn);
  box.appendChild(headRow);
  scanAssignSub = document.createElement('p');
  box.appendChild(scanAssignSub);
  scanAssignList = document.createElement('div');
  scanAssignList.className = 'scan-assign-list';
  box.appendChild(scanAssignList);
  scanAssignNote = document.createElement('p');
  scanAssignNote.className = 'muted small';
  scanAssignNote.hidden = true;
  box.appendChild(scanAssignNote);
  var cancel = document.createElement('button');
  cancel.type = 'button'; cancel.className = 'btn btn-quiet'; cancel.textContent = 'Cancel';
  cancel.addEventListener('click', closeScanAssign);
  box.appendChild(cancel);
  overlay.appendChild(box);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closeScanAssign(); });
  document.body.appendChild(overlay);
  scanAssignModal = overlay;
  return overlay;
}
function hideScanAssign() {
  if (scanAssignModal) scanAssignModal.hidden = true;
  scanAssignPending = null;
}
function resumeScanAfterAssign() {
  scanControlsEl.hidden = false;
  scanVideo.hidden = false;
  scanStatusEl.textContent = 'Point the camera at the next piece and tap Scan piece.';
}
function closeScanAssign() { // Cancel / overlay / Escape: the piece stays in the bulk list
  if (!scanAssignModal || scanAssignModal.hidden) return;
  hideScanAssign();
  resumeScanAfterAssign();
}
// Found / total pieces for one tracked set, from the saved counts
// (the same numbers the sidebar percent is built from). With
// excludeMinifig, minifigure lots are left out of both numbers, so
// the optimizer's remaining count drops by exactly the minifig
// pieces still to find.
function setFoundTotal(setKey, excludeMinifig) {
  var inv = getInventory(setKey);
  if (!inv) return { found: 0, total: 0 };
  var meta = findSet(setKey);
  var counts = LS.get(countsKey(meta ? meta.set_num : setKey), null);
  var found = 0, total = 0;
  inv.items.forEach(function (it) {
    if (excludeMinifig && isMinifigLot(it)) return;
    total += it.qty;
    var rem = (counts && typeof counts[it.id] === 'number') ? Math.max(0, Math.min(it.qty, counts[it.id])) : it.qty;
    found += (it.qty - rem);
  });
  return { found: found, total: total };
}
// Every tracked set that still needs this exact scanned piece — one
// entry per set, with the set's total need for the piece and its
// overall progress. A set holding the same part in two lots gets one
// row, and the credited lot is the first lot of the piece with room.
function setsNeedingScannedPart(part, colour) {
  var out = [];
  sets.forEach(function (meta) {
    var key = meta.key || meta.set_num;
    var inv = getInventory(key);
    if (!inv) return;
    var counts = LS.get(countsKey(meta.set_num), null);
    var rem = 0, tot = 0, lot = null;
    inv.items.forEach(function (l) {
      // v3.80 — an any-colour lot's real need is its pictured
      // colour (62462 in Crystal Sweeper is pictured Bright
      // Orange): exact only when the scan matches that, otherwise
      // it shows as a kinda row under the pictured colour.
      if (partNumOf(l) !== part) return;
      if (effectiveColour(l) !== colour) return;
      var r = (counts && typeof counts[l.id] === 'number') ? Math.max(0, Math.min(l.qty, counts[l.id])) : l.qty;
      if (r <= 0) return;
      if (!lot) {
        var copy = {};
        for (var k in l) copy[k] = l[k];
        copy.setKey = key;
        lot = copy;
      }
      rem += r; tot += l.qty;
    });
    if (rem <= 0 || !lot) return;
    out.push({ setKey: key, setName: (isCustomBuild(meta) ? '\u00a9 ' : '') + (meta.set_name || key), lot: lot, rem: rem, qtyTotal: tot });
  });
  return out;
}
// v3.75 — sets this piece KINDA works for: the set still needs the
// same part, but in a different colour (an any-colour lot is an exact
// match, never kinda). One entry per set, with the colours it needs
// the part in. A set that also needs it exact still appears here for
// its other-colour lots.
function setsKindaForScannedPart(part, colour) {
  var out = [];
  sets.forEach(function (meta) {
    var key = meta.key || meta.set_num;
    var inv = getInventory(key);
    if (!inv) return;
    var counts = LS.get(countsKey(meta.set_num), null);
    var byColour = {};
    inv.items.forEach(function (l) {
      if (partNumOf(l) !== part || effectiveColour(l) === colour) return;
      var r = (counts && typeof counts[l.id] === 'number') ? Math.max(0, Math.min(l.qty, counts[l.id])) : l.qty;
      if (r <= 0) return;
      var lc = effectiveColour(l);
      if (!byColour[lc]) {
        var copy = {};
        for (var k in l) copy[k] = l[k];
        copy.setKey = key;
        byColour[lc] = { setKey: key, setName: (isCustomBuild(meta) ? '\u00a9 ' : '') + (meta.set_name || key), lot: copy, rem: 0, qtyTotal: 0, colour: lc, colours: [lc] };
      }
      byColour[lc].rem += r; byColour[lc].qtyTotal += l.qty;
    });
    var setHasCoveredLot = false;
    Object.keys(byColour).forEach(function (c) {
      var g = byColour[c], kindaSum = 0;
      inv.items.forEach(function (l) {
        if (partNumOf(l) !== part || effectiveColour(l) !== c) return;
        var copy = {};
        for (var k in l) copy[k] = l[k];
        copy.setKey = key;
        kindaSum += rawKindaOfLot(copy);
      });
      if (kindaSum >= g.rem && g.rem > 0) setHasCoveredLot = true;
      // v3.81 — if any lot of this part in the set is already
      // covered by placeholders, don't suggest kinda for that set
      // at all; only an exact-colour scan should ask (Joseph:
      // orange 62462 already placeholdered in Crystal Sweeper).
      g.kindaSum = kindaSum;
    });
    Object.keys(byColour).forEach(function (c) {
      var g = byColour[c];
      if (g.rem - g.kindaSum > 0 && !setHasCoveredLot) out.push(g);
    });
  });
  return out;
}
// Credit n placeholders to a set's other-colour lots of this part,
// spilling across lots, never past what is still uncovered.
function assignKindaToSet(candidate, p, n) {
  if (!remainingBySet[candidate.setKey]) remainingBySet[candidate.setKey] = loadCounts(candidate.setKey);
  var left = Math.max(1, Math.min(n || p.qty || 1, p.qty || 1)), credited = 0;
  var inv = getInventory(candidate.setKey);
  if (inv) inv.items.forEach(function (lot) {
    if (left <= 0) return;
    if (partNumOf(lot) !== p.part || effectiveColour(lot) !== candidate.colour) return;
    var copy = {};
    for (var k in lot) copy[k] = lot[k];
    copy.setKey = candidate.setKey;
    var room = remOf(copy) - effectiveKindaOfLot(copy);
    if (room <= 0) return;
    var d = Math.min(room, left);
    setRawKinda(copy, Math.min(rawKindaOfLot(copy), remOf(copy)) + d);
    left -= d; credited += d;
  });
  if (p.listId && credited > 0) removeScannedPart(p.listId, p.part, p.colour, credited);
  return credited;
}
// Credit n finds of this piece to a set, spilling across that
// set's lots of the same part+colour when the first lot runs out
// (a set can hold the same part in two lots). One changeRemaining
// call per lot touched, so the sounds and the card refresh fire once
// per lot, not once per piece.
function applyFoundToN(candidate, n) {
  var setKey = candidate.setKey;
  var pk = partKeyOf(candidate.lot);
  var left = n;
  var inv = getInventory(setKey);
  // Spill across the merged group's lots in this set, not just the lots
  // sharing one flat key — the lots come from the set's own inventory,
  // so this also works for a set the scanner found that isn't selected.
  var card = selectedKeys.length > 1 ? viewItemForCard(candidate.lot) : null;
  var refs = [];
  if (card && card.merged) {
    card.lots.forEach(function (lr) { if (lr.setKey === setKey) refs.push(lr.id); });
  } else if (inv) {
    inv.items.forEach(function (lot) { if (partKeyOf(lot) === pk) refs.push(lot.id); });
  }
  if (inv) {
    refs.forEach(function (id) {
      if (left <= 0) return;
      var lot = null;
      inv.items.forEach(function (l) { if (!lot && l.id === id) lot = l; });
      if (!lot) return;
      var copy = {};
      for (var k in lot) copy[k] = lot[k];
      copy.setKey = setKey;
      var rem = remOf(copy);
      if (rem <= 0) return;
      var d = Math.min(rem, left);
      changeRemaining(copy, -d);
      left -= d;
    });
  }
  var mk = selectedKeys.length > 1 ? partKeyOf(viewItemForCard(candidate.lot)) : pk;
  lastMinusSet[mk] = setKey;
  if (setRemForPart(setKey, candidate.lot) === 0) {
    var prefs = loadHuntPrefs();
    if (prefs[mk]) { delete prefs[mk]; saveHuntPrefs(prefs); }
  }
}
function assignScannedToSet(candidate, p, n) {
  // The set may not be selected, so its counts map may not be in
  // memory: load it first, or changeRemaining would start that lot
  // from full qty and save a partial map, wiping the set's counts.
  if (!remainingBySet[candidate.setKey]) remainingBySet[candidate.setKey] = loadCounts(candidate.setKey);
  // Credit up to what the set still needs — never over-credit. Any
  // remainder of the scanned quantity stays in the bulk list.
  n = Math.min(Math.max(1, n || p.qty || 1), p.qty || 1, candidate.rem);
  applyFoundToN(candidate, n);
  if (p.listId) removeScannedPart(p.listId, p.part, p.colour, n);
  return n;
}
function unplaceKinda(setKey, colour, p) {
  var inv = getInventory(setKey), done = 0;
  if (inv) inv.items.forEach(function (lot) {
    if (done || partNumOf(lot) !== p.part || effectiveColour(lot) !== colour) return;
    var copy = {};
    for (var k in lot) copy[k] = lot[k];
    copy.setKey = setKey;
    if (rawKindaOfLot(copy) > 0) { setRawKinda(copy, rawKindaOfLot(copy) - 1); done = 1; }
  });
  if (done && p.listId) addScannedPart(p.listId, p.part, p.name, p.colour);
  return done;
}
function showScanAssign(p) {
  var m = ensureScanAssignModal();
  scanAssignPending = p;
  // v3.78 — rows work like the main cards: [colour] [-] "n of m left"
  // [+]. Minus places one scanned copy into that set right away
  // (exact credit, or kinda placeholder); plus takes one back out.
  // No Add button, no totals. pool = scanned copies not yet placed;
  // placed[key] = copies this popup put into that row, so plus only
  // undoes this popup's placements. Back returns to the scanner,
  // X closes the scanner too, back to the main screen.
  var pool = p.qty || 1;
  var placed = {};
  function render(keepScroll) {
    var scroll = keepScroll ? scanAssignList.scrollTop : 0;
    var list = p.listId ? findBulkList(p.listId) : null;
    var placedCount = (p.qty || 1) - pool;
    scanAssignSub.textContent = p.part + ' \u00b7 ' + (p.name || 'Unknown part') + ' \u00b7 ' + p.colour +
      (pool > 0 ? ' \u00b7 ' + pool + ' of ' + (p.qty || 1) + ' left to place'
                : ' \u00b7 ' + placedCount + ' placed \u2014 keep tapping \u2212 for more copies');
    scanAssignList.innerHTML = '';
    if (list) {
      var bulkBtn = document.createElement('button');
      bulkBtn.type = 'button'; bulkBtn.className = 'hunt-choice assign-bulk';
      bulkBtn.textContent = pool > 0 ? 'Keep ' + pool + ' in bulk list' : 'Done \u2014 back to scanning';
      bulkBtn.addEventListener('click', function () { hideScanAssign(); resumeScanAfterAssign(); });
      scanAssignList.appendChild(bulkBtn);
    }
    function assignRow(key, title, colour, rem, qtyTotal, cls, placeExact, placeKinda, unplace) {
      var row = document.createElement('div');
      row.className = 'hunt-choice assign-row' + (cls ? ' ' + cls : '');
      var head = document.createElement('div');
      head.textContent = title;
      row.appendChild(head);
      // Same setup as a home-screen card: colour, kinda button,
      // minus, "n of m left", plus. Minus places one copy (exact on
      // an exact row, kinda on a kinda row); the kinda button places
      // one placeholder; plus takes the last placement back out.
      var ctl = document.createElement('div');
      ctl.className = 'assign-qty-row';
      ctl.appendChild(el('span', 'assign-colour', colour));
      var kindaBtn = el('button', 'kinda-btn assign-kinda-btn', '\u2248+');
      kindaBtn.type = 'button';
      kindaBtn.setAttribute('aria-label', 'Place one as kinda placeholder');
      kindaBtn.disabled = rem <= 0;
      kindaBtn.addEventListener('click', function () {
        if (rem <= 0) return;
        var fromPool = pool > 0, savedList = p.listId;
        if (!fromPool) p.listId = null; // extra copy in hand, not from bulk
        var credited = placeKinda() || 0;
        p.listId = savedList;
        if (credited > 0) { playKindaSound(); pool -= credited; (placed[key] = placed[key] || []).push({ kind: 'kinda', fromPool: fromPool }); render(true); }
      });
      var minus = el('button', 'build-step-btn', '\u2212');
      minus.type = 'button';
      minus.setAttribute('aria-label', 'Place one in this set');
      minus.disabled = rem <= 0;
      minus.addEventListener('click', function () {
        if (rem <= 0) return;
        var fromPool = pool > 0, savedList = p.listId;
        if (!fromPool) p.listId = null;
        var credited = placeExact() || 0;
        p.listId = savedList;
        if (credited > 0) { pool -= credited; (placed[key] = placed[key] || []).push({ kind: 'exact', fromPool: fromPool }); render(true); }
      });
      var qtyEl = el('span', 'assign-qty', rem + ' of ' + qtyTotal + ' left');
      var plus = el('button', 'build-step-btn', '+');
      plus.type = 'button';
      plus.setAttribute('aria-label', 'Take one back out of this set');
      plus.disabled = !(placed[key] && placed[key].length);
      plus.addEventListener('click', function () {
        if (!(placed[key] && placed[key].length)) return;
        var entry = placed[key][placed[key].length - 1];
        var savedList2 = p.listId;
        if (!entry.fromPool) p.listId = null;
        var back = unplace(entry.kind) || 0;
        p.listId = savedList2;
        if (back > 0) { pool += back; placed[key].pop(); render(true); }
      });
      ctl.appendChild(minus); ctl.appendChild(qtyEl); ctl.appendChild(plus); ctl.appendChild(kindaBtn);
      row.appendChild(ctl);
      return row;
    }
    var candidates = setsNeedingScannedPart(p.part, p.colour);
    candidates.forEach(function (c) {
      scanAssignList.appendChild(assignRow(
        'exact|' + c.setKey, c.setName, p.colour, c.rem, c.qtyTotal, '',
        function () { return assignScannedToSet(c, p, 1); },
        function () { return assignKindaToSet({ setKey: c.setKey, colour: p.colour }, p, 1); },
        function (kind) {
          if (kind === 'kinda') return unplaceKinda(c.setKey, p.colour, p);
          // Undo one exact credit: remaining back up, copy back to bulk.
          if (!remainingBySet[c.setKey]) remainingBySet[c.setKey] = loadCounts(c.setKey);
          var inv = getInventory(c.setKey), done = 0;
          if (inv) inv.items.forEach(function (lot) {
            if (done || partNumOf(lot) !== p.part) return;
            if (effectiveColour(lot) !== p.colour) return;
            var copy = {};
            for (var k in lot) copy[k] = lot[k];
            copy.setKey = c.setKey;
            if (remOf(copy) < copy.qty) { changeRemaining(copy, 1); done = 1; }
          });
          if (done && p.listId) addScannedPart(p.listId, p.part, p.name, p.colour);
          return done;
        }));
    });
    var kindaCandidates = setsKindaForScannedPart(p.part, p.colour);
    kindaCandidates.forEach(function (c) {
      scanAssignList.appendChild(assignRow(
        'kinda|' + c.setKey + '|' + c.colour, '\u2248 Kinda for ' + c.setName, c.colour, Math.max(0, c.rem - (c.kindaSum || 0)), c.qtyTotal, 'assign-kinda',
        function () { return assignKindaToSet(c, p, 1); },
        function () { return assignKindaToSet(c, p, 1); },
        function (kind) {
          var inv = getInventory(c.setKey), done = 0;
          if (inv) inv.items.forEach(function (lot) {
            if (done || partNumOf(lot) !== p.part || lot.any || (lot.colour || '') !== c.colour) return;
            var copy = {};
            for (var k in lot) copy[k] = lot[k];
            copy.setKey = c.setKey;
            if (rawKindaOfLot(copy) > 0) { setRawKinda(copy, rawKindaOfLot(copy) - 1); done = 1; }
          });
          if (done && p.listId) addScannedPart(p.listId, p.part, p.name, p.colour);
          return done;
        }));
    });
    var any = candidates.length + kindaCandidates.length;
    scanAssignNote.textContent = pool <= 0 ? 'Keep tapping \u2212 if you have more copies. Back to keep scanning, \u2715 for the main screen.' :
      (any ? '' : 'Not needed \u2014 no tracked set still needs this piece, exact or kinda.');
    scanAssignNote.hidden = any > 0 && pool > 0;
    scanAssignList.scrollTop = scroll;
  }
  render(false);
  m.hidden = false;
}

/* ---------- Order remaining: BrickLink XML wanted list (v3.33) ----------
 * (v3.34 adds the same lines as a BrickStore .bsx, the file
 * BrickLink's upload picker takes — the picker rejects .xml.)
 * The remaining parts (needed minus found, per part + colour, summed
 * across the selected sets) as a BrickLink XML wanted list, the format
 * Rebrickable's wanted-list import takes: ITEMTYPE P, ITEMID the part
 * number, COLOR the BrickLink colour id, MINQTY the remaining count,
 * CONDITION N. Export only — nothing opens Rebrickable. Any-colour
 * lots are ordered in the colour pictured in the photo. Part numbers
 * go through the Rebrickable → BrickLink map (v3.35): most numbers
 * pass through unchanged, the 14 renumbered parts are translated,
 * minifigs export as type M with colour 0, and the chain orders per
 * link (×21). Lots the export can't represent — sticker sheets,
 * colours with no verified BrickLink id, and parts with no known
 * BrickLink number (a rock monster in an unmapped colour) — are left
 * out and listed, never guessed. */
function remainingLines() {
  var byKey = {};
  var order = [];
  var skipped = [];
  var pieces = 0;
  selectedKeys.forEach(function (key) {
    var inv = getInventory(key);
    if (!inv) return;
    inv.items.forEach(function (lot) {
      var copy = {};
      for (var k in lot) copy[k] = lot[k];
      copy.setKey = key;
      var rem = remOf(copy);
      if (rem <= 0) return;
      pieces += rem; // all pieces still needed, exported or skipped
      if (lot.cat === 'Stickers') {
        skipped.push({ part: partNumOf(lot), colour: displayColour(lot), qty: rem, reason: 'sticker sheet — order by set number on BrickLink' });
        return;
      }
      var blp = brickLinkPartFor(lot, rem);
      if (blp.skip) {
        skipped.push({ part: partNumOf(lot), colour: displayColour(lot), qty: rem, reason: blp.skip });
        return;
      }
      var k = blp.id + '|' + blp.type + '|' + blp.colour;
      if (!byKey[k]) { byKey[k] = { part: blp.id, type: blp.type, colour: blp.colour, qty: 0 }; order.push(byKey[k]); }
      byKey[k].qty += blp.qty;
    });
  });
  order.sort(function (a, b) {
    var c = String(a.part).localeCompare(String(b.part), undefined, { numeric: true });
    if (c !== 0) return c;
    if (a.type !== b.type) return a.type < b.type ? -1 : 1;
    return a.colour - b.colour;
  });
  return { items: order, pieces: pieces, skipped: skipped };
}
function remainingXml() {
  var r = remainingLines();
  return { xml: xmlForItems(r.items), lines: r.items.length, pieces: r.pieces, skipped: r.skipped };
}

// XML-escape for the one free-text field in the exports (the part
// number): real BrickLink ids are alphanumeric, but one stray & or <
// would break the whole document — and at 6,000 lines a single bad
// line fails the entire import. Numbers and the P/M type need none.
function xmlEsc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function xmlForItems(items) {
  var lines = ['<INVENTORY>'];
  items.forEach(function (it) {
    lines.push('  <ITEM>');
    lines.push('    <ITEMTYPE>' + (it.type || 'P') + '</ITEMTYPE>');
    lines.push('    <ITEMID>' + xmlEsc(it.part) + '</ITEMID>');
    lines.push('    <COLOR>' + it.colour + '</COLOR>');
    lines.push('    <MINQTY>' + it.qty + '</MINQTY>');
    lines.push('    <CONDITION>N</CONDITION>');
    lines.push('  </ITEM>');
  });
  lines.push('</INVENTORY>');
  return lines.join('\n');
}

/* ---------- Order remaining: BrickStore .bsx (v3.34) ----------
 * Same remaining lines as the XML, as a BrickStore file BrickLink's
 * file picker accepts. Joseph hit the bug live 2026-11-25: the
 * picker takes BrickStock/Brickstore (.bsx), LDraw (.ldr), LEGO
 * Digital Designer (.lxf) and Studio (.io) — a .xml file is "not
 * supported" there; BrickLink XML is paste-only, via the "Upload
 * BrickLink XML format" tab. Schema: BrickStore's own
 * BrickStoreXML.rnc (github.com/rgriebl/brickstore, main branch) —
 * root <BrickStoreXML>, <Inventory> of <Item>, required ItemID,
 * ItemTypeID (1 char), ColorID; Qty and Condition ("N" new) optional
 * but written here; no DOCTYPE. Same lines as the XML export, so
 * the wanted list it builds is identical. */
function remainingBsx() {
  var r = remainingLines();
  return { bsx: bsxForItems(r.items), lines: r.items.length, pieces: r.pieces, skipped: r.skipped };
}
function bsxForItems(items) {
  var lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<BrickStoreXML>', '  <Inventory>'];
  items.forEach(function (it) {
    lines.push('    <Item>');
    lines.push('      <ItemID>' + xmlEsc(it.part) + '</ItemID>');
    lines.push('      <ItemTypeID>' + (it.type || 'P') + '</ItemTypeID>');
    lines.push('      <ColorID>' + it.colour + '</ColorID>');
    lines.push('      <Qty>' + it.qty + '</Qty>');
    lines.push('      <Condition>N</Condition>');
    lines.push('    </Item>');
  });
  lines.push('  </Inventory>', '</BrickStoreXML>');
  return lines.join('\n');
}

/* ---------- Order remaining: chunks (v3.57) ----------
 * A full remaining list is ~6,000 lines / ~860KB at Joseph's scale
 * (35k pieces, Nov 30 2026) — the export itself parses clean, but
 * the whole document never reached BrickLink intact: the paste came
 * back cut off mid-file ("MINQTY must be terminated", "structures
 * must start and end within the same entity"). Each chunk is a
 * complete document of at most ORDER_CHUNK_LINES lines, small enough
 * to paste or upload reliably and fast; import the chunks one at a
 * time into the SAME wanted list — BrickLink adds the quantity when
 * a part is already on the list, and a failed chunk rolls back only
 * that chunk, so redo just it. The chunks slice the one sorted
 * lines list, so together they hold exactly the full export. */
var ORDER_CHUNK_LINES = 1000;
function remainingChunks() {
  var r = remainingLines();
  var chunks = [];
  for (var i = 0; i < r.items.length; i += ORDER_CHUNK_LINES) {
    var items = r.items.slice(i, i + ORDER_CHUNK_LINES);
    var pieces = 0;
    items.forEach(function (it) { pieces += it.qty; });
    chunks.push({ items: items, xml: xmlForItems(items), bsx: bsxForItems(items), lines: items.length, pieces: pieces });
  }
  return { chunks: chunks, items: r.items, lines: r.items.length, pieces: r.pieces, skipped: r.skipped };
}

var orderModal = null, orderXmlText = null, orderStatusEl = null, orderSummaryEl = null, orderSkippedEl = null;
var orderScrollEl = null, orderSkippedSummary = null, orderSkippedList = null;
var orderBsxBtn = null, orderXmlBtn = null, orderCopyBtn = null;
var orderChunkRow = null, orderChunkBtns = [], orderChunks = [], orderAllItems = [];
var orderTotalLines = 0, orderTotalPieces = 0, orderChunkIdx = -1;
var lastRemainingXml = '';
var lastRemainingBsx = '';
function ensureOrderModal() {
  if (orderModal) return orderModal;
  var overlay = document.createElement('div');
  overlay.className = 'confirm-modal order-modal';
  overlay.hidden = true;
  var box = document.createElement('div');
  box.className = 'confirm-box';
  var title = document.createElement('h3');
  title.textContent = 'Order remaining';
  box.appendChild(title);
  // v3.57 — chunk picker (hidden when the list fits in one chunk):
  // All + one button per chunk; the downloads and Copy act on the
  // chunk showing in the text area.
  orderChunkRow = document.createElement('div');
  orderChunkRow.className = 'order-chunks';
  box.appendChild(orderChunkRow);
  // v3.56 — the middle scrolls and the buttons stay put: the box
  // caps at the viewport height (like the optimizer apply popup),
  // so a long skipped list can no longer push the downloads below
  // the fold on a phone with no way to scroll to them. The skipped
  // list is a collapsed <details> with the count in the summary —
  // sixty unmapped lots no longer bury the buttons.
  orderScrollEl = document.createElement('div');
  orderScrollEl.className = 'order-scroll';
  orderSummaryEl = document.createElement('p');
  orderScrollEl.appendChild(orderSummaryEl);
  orderSkippedEl = document.createElement('details');
  orderSkippedEl.className = 'muted small order-skipped';
  orderSkippedSummary = document.createElement('summary');
  orderSkippedEl.appendChild(orderSkippedSummary);
  orderSkippedList = document.createElement('div');
  orderSkippedEl.appendChild(orderSkippedList);
  orderScrollEl.appendChild(orderSkippedEl);
  orderXmlText = document.createElement('textarea');
  orderXmlText.className = 'order-xml';
  orderXmlText.readOnly = true;
  orderXmlText.rows = 10;
  orderXmlText.addEventListener('click', function () { if (orderXmlText.select) orderXmlText.select(); });
  orderScrollEl.appendChild(orderXmlText);
  orderStatusEl = document.createElement('p');
  orderStatusEl.className = 'auth-msg';
  orderScrollEl.appendChild(orderStatusEl);
  box.appendChild(orderScrollEl);
  var row = document.createElement('div');
  row.className = 'confirm-buttons';
  // Each export is labelled with where it goes (v3.34): the .bsx is
  // the file BrickLink's upload picker takes; the XML text is pasted
  // into BrickLink's "Upload BrickLink XML format" tab — the picker
  // rejects a .xml file outright. The .xml download is for
  // Rebrickable's wanted-list import, which takes the file.
  var dlBsx = document.createElement('button');
  dlBsx.type = 'button'; dlBsx.className = 'btn'; dlBsx.textContent = 'Download .bsx — choose this file in BrickLink’s upload picker';
  dlBsx.addEventListener('click', downloadRemainingBsx);
  row.appendChild(dlBsx);
  orderBsxBtn = dlBsx;
  var dl = document.createElement('button');
  dl.type = 'button'; dl.className = 'btn'; dl.textContent = 'Download .xml — Rebrickable import';
  dl.addEventListener('click', downloadRemainingXml);
  row.appendChild(dl);
  orderXmlBtn = dl;
  var cp = document.createElement('button');
  cp.type = 'button'; cp.className = 'btn'; cp.textContent = 'Copy XML — paste into BrickLink’s “Upload BrickLink XML format” tab';
  cp.addEventListener('click', copyRemainingXml);
  row.appendChild(cp);
  orderCopyBtn = cp;
  var close = document.createElement('button');
  close.type = 'button'; close.className = 'btn btn-quiet'; close.textContent = 'Close';
  close.addEventListener('click', hideOrderModal);
  row.appendChild(close);
  box.appendChild(row);
  overlay.appendChild(box);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) hideOrderModal(); });
  document.body.appendChild(overlay);
  orderModal = overlay;
  return overlay;
}
// The skipped-lots lines for the Order remaining modal (v3.56): the
// count is the summary of a collapsed <details>, the full list lives
// inside it. The empty case is the any-colour note, shown in the
// summary paragraph instead (the details stays hidden).
function skippedSummaryText(skipped) {
  if (!skipped.length) return 'Any-colour lots are ordered in the colour pictured.';
  return 'Not in the file (' + skipped.length + ' lot' + (skipped.length === 1 ? '' : 's') + ') — tap to see which';
}
function skippedListText(skipped) {
  return skipped.map(function (s) { return s.part + ' ' + s.colour + ' ×' + s.qty + ' (' + s.reason + ')'; }).join('; ') + '. Any-colour lots are ordered in the colour pictured.';
}
function showOrderModal() {
  var m = ensureOrderModal();
  var c = remainingChunks();
  orderChunks = c.chunks;
  orderAllItems = c.items;
  orderTotalLines = c.lines;
  orderTotalPieces = c.pieces;
  buildOrderChunkRow();
  selectChunk(orderChunks.length > 1 ? 0 : -1);
  if (c.skipped.length) {
    orderSkippedEl.hidden = false;
    orderSkippedSummary.textContent = skippedSummaryText(c.skipped);
    orderSkippedList.textContent = skippedListText(c.skipped);
  } else {
    orderSkippedEl.hidden = true;
    orderSummaryEl.textContent += ' ' + skippedSummaryText(c.skipped);
  }
  m.hidden = false;
}
// Rebuild the All / 1..N picker for this open (hidden when the list
// fits in one chunk — small lists look exactly as before).
function buildOrderChunkRow() {
  orderChunkRow.innerHTML = '';
  orderChunkBtns = [];
  var n = orderChunks.length;
  if (n <= 1) { orderChunkRow.hidden = true; return; }
  orderChunkRow.hidden = false;
  function chunkBtn(label, idx) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-small order-chunk';
    b.textContent = label;
    b.addEventListener('click', function () { selectChunk(idx); });
    orderChunkRow.appendChild(b);
    orderChunkBtns.push(b);
  }
  chunkBtn('All', -1);
  for (var i = 0; i < n; i++) chunkBtn(String(i + 1), i);
}
// Load one chunk (or All, -1) into the text area, the copy/download
// targets, and the summary. The summary carries the chunk's own
// counts and the import rule: one chunk at a time into the same
// wanted list, BrickLink adds quantities, a failed chunk rolls back
// only that chunk.
function selectChunk(idx) {
  orderChunkIdx = idx;
  var n = orderChunks.length;
  var isAll = idx < 0;
  var xml, bsx, lines, pieces;
  if (isAll) {
    xml = xmlForItems(orderAllItems);
    bsx = bsxForItems(orderAllItems);
    lines = orderTotalLines; pieces = orderTotalPieces;
  } else {
    xml = orderChunks[idx].xml;
    bsx = orderChunks[idx].bsx;
    lines = orderChunks[idx].lines; pieces = orderChunks[idx].pieces;
  }
  lastRemainingXml = xml;
  lastRemainingBsx = bsx;
  orderXmlText.value = xml;
  orderSummaryEl.textContent = lines
    ? (isAll
        ? lines + ' lines · ' + pieces + ' pieces · condition new'
        : 'Chunk ' + (idx + 1) + ' of ' + n + ' · ' + lines + ' lines · ' + pieces + ' pieces · condition new')
      + ' — .bsx goes in BrickLink’s file picker; XML goes in BrickLink’s “Upload BrickLink XML format” tab (or import the .xml into Rebrickable).'
      + (n > 1 ? ' Import one chunk at a time into the same wanted list — BrickLink adds quantities for parts already on it, and a failed chunk rolls back only that chunk.' : '')
    : 'Nothing left to order — every lot in this view is complete.';
  orderChunkBtns.forEach(function (b, bi) {
    var active = (idx < 0 && bi === 0) || (idx >= 0 && bi === idx + 1);
    b.className = 'btn btn-small order-chunk' + (active ? ' on' : '');
  });
  orderStatusEl.textContent = '';
}
function remainingFileName(ext) {
  var base = 'bulk-finder-remaining-' + (selectedKeys.join('-') || 'sets');
  if (orderChunkIdx >= 0 && orderChunks.length) base += '-chunk' + (orderChunkIdx + 1) + 'of' + orderChunks.length;
  return base + '.' + ext;
}
function hideOrderModal() { if (orderModal) orderModal.hidden = true; }
function downloadRemainingBsx() {
  try {
    var name = remainingFileName('bsx');
    // No MIME type on purpose (v3.58): the .bsx content IS XML, but
    // labelling the Blob 'application/xml' made Android save the file
    // as .xml instead of .bsx — Joseph hit it live 2026-11-30, and
    // BrickLink's file picker then rejects it as "not supported".
    // With no type, Android keeps the .bsx name from the download
    // attribute (the .xml download keeps 'text/xml': its extension
    // already matches, so it was never renamed).
    var blob = new Blob([lastRemainingBsx]);
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    orderStatusEl.textContent = 'Downloaded ' + name + ' — choose it in BrickLink’s upload picker.';
  } catch (e) {
    orderStatusEl.textContent = 'Download didn\'t work here — use Copy instead.';
  }
}
function downloadRemainingXml() {
  try {
    var name = remainingFileName('xml');
    var blob = new Blob([lastRemainingXml], { type: 'text/xml' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    orderStatusEl.textContent = 'Downloaded ' + name + ' — import it into Rebrickable’s wanted list.';
  } catch (e) {
    orderStatusEl.textContent = 'Download didn\'t work here — use Copy instead.';
  }
}
function copyRemainingXml() {
  function done() { orderStatusEl.textContent = 'Copied — paste it into BrickLink’s “Upload BrickLink XML format” tab.'; }
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(lastRemainingXml).then(done, function () {
      if (orderXmlText.select) orderXmlText.select();
      orderStatusEl.textContent = 'Copy didn\'t work — the text is selected, copy it by hand.';
    });
  } else {
    if (orderXmlText.select) orderXmlText.select();
    orderStatusEl.textContent = 'Text selected — copy it by hand.';
  }
}


/* ---------- What else can I build? (v3.97, Joseph Dec 20) ----------
 * Aggregates EVERYTHING owned — all bulk lists plus pieces found
 * in tracked sets — and ranks sets NOT on the left sidebar by
 * largest first. Candidates are the shared set_inventories cache
 * (sets anyone imported before); that is honest scope, not the
 * whole Rebrickable catalog. Budget $ at top: 0 = only what we
 * have (100% covered first, then closest largest); >0 filters by
 * estimated missing-parts cost from the price cache / get-prices.
 * Exact part+colour matching; kinda placeholders do not count. */
function ownedPool() {
  var pool = {};
  // v3.98 (Joseph): colour-blind, kinda included.
  function add(part, colour, qty) {
    if (!part || qty <= 0) return;
    pool[part] = (pool[part] || 0) + qty;
  }
  bulkLists.forEach(function (l) {
    (l.parts || []).forEach(function (p) { add(p.part, p.colour, p.qty + (p.kinda || 0)); });
  });
  sets.forEach(function (s) {
    var inv = getInventory(s.set_num);
    if (!inv || !Array.isArray(inv.items)) return;
    var kmap = loadKinda(s.set_num);
    inv.items.forEach(function (it) {
      var rem = remOfLot(s.set_num, it);
      var found = it.qty - rem;
      var kinda = Math.min(kmap[it.id] || 0, rem);
      add(partNumOf(it), it.colour, found + kinda);
    });
  });
  return pool;
}
function buildableRank(candidates, pool) {
  var tracked = {};
  sets.forEach(function (s) { tracked[s.set_num] = 1; });
  var out = [];
  (candidates || []).forEach(function (c) {
    if (!c || tracked[c.set_num] || !c.inventory || !Array.isArray(c.inventory.items)) return;
    var p = {};
    Object.keys(pool).forEach(function (k) { p[k] = pool[k]; });
    var total = 0, covered = 0, missingLots = [];
    c.inventory.items.forEach(function (it) {
      total += it.qty;
      var k = partNumOf(it);
      var take = Math.min(it.qty, p[k] || 0);
      covered += take;
      p[k] = (p[k] || 0) - take;
      if (it.qty - take > 0) missingLots.push({ lot: it, qty: it.qty - take });
    });
    out.push({
      set_num: c.set_num,
      name: (c.inventory.set || c.set_num).replace(/^\S+\s+/, ''),
      img: c.set_img_url || null,
      total: total, covered: covered, missing: total - covered,
      pct: total ? Math.round(1000 * covered / total) / 10 : 0,
      missingLots: missingLots, estUsd: null, unpriced: 0
    });
  });
  // Most complete first (Joseph v3.98); largest breaks ties.
  out.sort(function (a, b) {
    if (b.pct !== a.pct) return b.pct - a.pct;
    if (b.total !== a.total) return b.total - a.total;
    return a.missing - b.missing;
  });
  return out;
}
async function priceMissing(row) {
  var cache = loadPriceCache(), now = Date.now(), total = 0, unpriced = 0, need = [], seen = {};
  row.missingLots.forEach(function (m) {
    var bl = brickLinkColourId(m.lot);
    if (bl === undefined || m.lot.cat === 'Stickers') { unpriced++; return; }
    var key = priceCacheKey(partNumOf(m.lot), bl, false);
    var c = cache[key];
    if (c && typeof c.usd === 'number' && c.usd > 0 && (now - c.at) < PRICE_TTL_MS) total += m.qty * c.usd;
    else if (!seen[key]) { seen[key] = { key: key, design_id: partNumOf(m.lot), bl_colour: bl, qty: 0, lots: 0, blind: false }; need.push(seen[key]); }
    if (seen[key]) { seen[key].qty += m.qty; seen[key].lots++; }
  });
  if (need.length && sb && user) {
    for (var ci = 0; ci < need.length; ci += PRICE_CHUNK) {
      try {
        var res = await invokeGetPrices({ items: need.slice(ci, ci + PRICE_CHUNK), country: 'US' });
        var payload = res && res.data;
        // v4.00 audit: get-prices returns payload.prices (not
        // .items) — reading .items priced nothing fresh, so est.
        // showed cache hits only and read far too low.
        if (payload && payload.ok && Array.isArray(payload.prices)) {
          var fresh = {};
          payload.prices.forEach(function (pi) {
            if (typeof pi.usd === 'number' && pi.usd > 0) { fresh[pi.key] = pi.usd; cache[pi.key] = { usd: pi.usd, at: now }; }
          });
          need.slice(ci, ci + PRICE_CHUNK).forEach(function (ln) {
            if (typeof fresh[ln.key] === 'number') total += ln.qty * fresh[ln.key];
            else unpriced += ln.lots;
          });
        } else unpriced += need.slice(ci, ci + PRICE_CHUNK).length;
      } catch (e) { unpriced += need.slice(ci, ci + PRICE_CHUNK).length; }
    }
    savePriceCache(cache);
  } else if (need.length) unpriced += need.length;
  row.estUsd = total; row.unpriced = unpriced;
  return row;
}

// v4.01: price many rows in ONE union fetch. priceMissing per row
// meant 20 sequential get-prices calls, each walking the pricing
// waterfall part by part — that was the forever wait. Here every
// distinct missing part across all rows is fetched once, in
// parallel chunks, then each row's est. is summed from cache.
async function priceMissingBatch(rows) {
  var cache = loadPriceCache(), now = Date.now(), need = [], seen = {};
  rows.forEach(function (row) {
    row.missingLots.forEach(function (m) {
      var bl = brickLinkColourId(m.lot);
      if (bl === undefined || m.lot.cat === 'Stickers') return;
      var key = priceCacheKey(partNumOf(m.lot), bl, false);
      var c = cache[key];
      if (c && typeof c.usd === 'number' && c.usd > 0 && (now - c.at) < PRICE_TTL_MS) return;
      if (!seen[key]) { seen[key] = { key: key, design_id: partNumOf(m.lot), bl_colour: bl, qty: 1, lots: 1, blind: false }; need.push(seen[key]); }
    });
  });
  if (need.length && sb && user) {
    var chunks = [];
    for (var ci = 0; ci < need.length; ci += PRICE_CHUNK) chunks.push(need.slice(ci, ci + PRICE_CHUNK));
    await Promise.all(chunks.map(async function (chunk) {
      try {
        var res = await invokeGetPrices({ items: chunk, country: 'US' });
        var payload = res && res.data;
        if (payload && payload.ok && Array.isArray(payload.prices)) {
          payload.prices.forEach(function (pi) {
            if (typeof pi.usd === 'number' && pi.usd > 0) cache[pi.key] = { usd: pi.usd, at: now };
          });
        }
      } catch (e) {}
    }));
    savePriceCache(cache);
  }
  rows.forEach(function (row) {
    var total = 0, unpriced = 0;
    row.missingLots.forEach(function (m) {
      var bl = brickLinkColourId(m.lot);
      if (bl === undefined || m.lot.cat === 'Stickers') { unpriced++; return; }
      var c = cache[priceCacheKey(partNumOf(m.lot), bl, false)];
      if (c && typeof c.usd === 'number' && c.usd > 0) total += m.qty * c.usd;
      else unpriced++;
    });
    row.estUsd = total; row.unpriced = unpriced;
  });
}
async function openBuildableView() {
  closeDrawer();
  var view = $('setView');
  if (viewObserver) { viewObserver.disconnect(); viewObserver = null; }
  view.innerHTML = ''; viewPending = []; semiPending = []; coveredPending = []; bottomPending = [];
  $('emptyState').hidden = true; $('progressWrap').hidden = true;
  var head = el('div', 'opt-view-head');
  var back = el('button', 'btn btn-small btn-quiet', '← Back'); back.type = 'button';
  back.addEventListener('click', function () { loadSelected(); });
  head.appendChild(back);
  head.appendChild(el('h2', 'opt-view-title', 'What else can I build?'));
  view.appendChild(head);
  var pool = ownedPool();
  var ownedPieces = Object.keys(pool).reduce(function (a, k) { return a + pool[k]; }, 0);
  view.appendChild(el('p', 'muted', ownedPieces + ' pieces owned (all bulk lists + found/kinda in tracked sets) · colour-blind · kinda included'));
  var results = el('div', 'bulk-opt-results');
  view.appendChild(results);
  async function run() {
    results.innerHTML = '';
    results.appendChild(el('p', 'muted', 'Checking cached sets…'));
    var cands = [];
    if (sb) {
      var res = await sb.from('set_inventories').select('set_num, inventory, set_img_url').limit(500);
      if (!res.error && Array.isArray(res.data)) cands = res.data;
    }
    cands.forEach(function (c) {
      if (!c.inventory) return;
      // v3.99: never clobber a photo already on the in-memory
      // inventory (MOC backfill stores it there) — the cached
      // inventory JSON carries no set_img_url, the column does.
      var prev = INVENTORIES[c.set_num];
      if (c.set_img_url) c.inventory.set_img_url = c.set_img_url;
      else if (prev && prev.set_img_url) c.inventory.set_img_url = prev.set_img_url;
      INVENTORIES[c.set_num] = c.inventory;
    });
    var ranked = buildableRank(cands, ownedPool());
    if (!ranked.length) {
      results.innerHTML = '';
      results.appendChild(el('p', 'muted', 'No other cached sets to rank yet — import a set first, or check your connection.'));
      return;
    }
    var top = ranked.slice(0, 20);
    results.innerHTML = '';
    var pricingNote = el('p', 'muted small', 'Pricing missing parts…');
    results.appendChild(pricingNote);
    ranked.slice(0, 50).forEach(function (r) {
      var div = el('div', 'bulk-opt-row');
      if (r.img) { var img = document.createElement('img'); img.src = r.img; img.alt = ''; img.className = 'bulk-row-img'; img.addEventListener('error', function () { img.style.display = 'none'; }); div.appendChild(img); }
      var text = el('div', 'set-text');
      text.appendChild(el('div', 'set-name', r.set_num + ' — ' + r.name));
      var sub = r.total + ' pieces · ' + r.covered + ' owned (' + r.pct + '%) · ' + r.missing + ' missing';
      if (r.missing === 0) sub += ' · BUILDABLE NOW';
      if (r.estUsd !== null) sub += ' · est. ' + fmtUsd(r.estUsd) + ' to finish' + (r.unpriced ? ' (+' + r.unpriced + ' unpriced lots)' : '');
      var subEl = el('div', 'set-num', sub); subEl.dataset.setNum = r.set_num;
      text.appendChild(subEl);
      div.appendChild(text);
      var add = el('button', 'btn btn-small', 'Add to My sets'); add.type = 'button';
      add.addEventListener('click', function () { addSuggestedSet(r.set_num, add); });
      div.appendChild(add);
      results.appendChild(div);
    });
    priceMissingBatch(top).then(function () {
      pricingNote.remove();
      top.forEach(function (r) {
        var subEl = results.querySelector('[data-set-num="' + r.set_num + '"]');
        if (!subEl) return;
        var sub = r.total + ' pieces · ' + r.covered + ' owned (' + r.pct + '%) · ' + r.missing + ' missing';
        if (r.missing === 0) sub += ' · BUILDABLE NOW';
        if (r.estUsd !== null) sub += ' · est. ' + fmtUsd(r.estUsd) + ' to finish' + (r.unpriced ? ' (+' + r.unpriced + ' unpriced lots)' : '');
        subEl.textContent = sub;
      });
    }).catch(function () { pricingNote.textContent = 'Pricing failed — counts above are still exact.'; });
  }
  run();
}

/* ---------- Wire up + init ---------- */
function bindEvents() {
  $('authToggleBtn').addEventListener('click', function () {
    var card = $('authCard');
    card.hidden = !card.hidden;
    if (!card.hidden) setAuthMsg('');
  });
  $('guestBtn').addEventListener('click', function () {
    LS.set('bf:guestDismissed', true);
    $('authCard').hidden = true;
  });
  $('loginBtn').addEventListener('click', doLogin);
  $('signupBtn').addEventListener('click', doSignup);
  $('logoutBtn').addEventListener('click', doLogout);
  $('changePwBtn').addEventListener('click', startChangePassword);
  // App version under Change password in the sidebar footer (v3.49)
  // — Joseph checks it to confirm the phone is on the latest build.
  $('appVersion').textContent = 'v' + APP_VERSION;
  $('soundToggleBtn').addEventListener('click', function () { setSoundOn(!soundOn); });
  var ub = $('undoBtn'); if (ub) ub.addEventListener('click', doUndo); updateUndoBtn();
  var rb = $('refreshSetsBtn'); if (rb) rb.addEventListener('click', refreshAllSets);
  var jt = $('jumpToSelect'); if (jt) jt.addEventListener('change', function () { jumpToSection(jt.value); jt.value = ''; });
  $('scanBtn').addEventListener('click', openScanPicker);
  var buildableBtn = $('buildableBtn');
  if (buildableBtn) buildableBtn.addEventListener('click', openBuildableView);
  var instrHeaderBtn = $('instrBtn');
  if (instrHeaderBtn) instrHeaderBtn.addEventListener('click', function () {
    var meta = singleInstrSet();
    if (meta) openInstructions(meta.set_num, meta.set_name);
  });
  updateInstrBtn();
  // "Displayed" columns control (sidebar footer): - / + buttons and a
  // typeable number; always edits the setting for the device in hand.
  $('colsMinusBtn').addEventListener('click', function () { setCols(getCols(colsBand()) - 1); });
  $('colsPlusBtn').addEventListener('click', function () { setCols(getCols(colsBand()) + 1); });
  $('colsInput').addEventListener('change', function (e) { setCols(e.target.value); });
  var kindaBtn = $('kindaToggleBtn');
  if (kindaBtn) {
    kindaBtn.textContent = '≈ Kinda placeholders: ' + (kindaOn ? 'On' : 'Off');
    kindaBtn.setAttribute('aria-checked', kindaOn ? 'true' : 'false');
    kindaBtn.classList.toggle('kinda-toggle-on', kindaOn);
    kindaBtn.addEventListener('click', function () { setKindaOn(!kindaOn); });
  }
  // Resizing across the phone/laptop boundary switches which saved
  // value the grid (and the control) shows.
  window.addEventListener('resize', applyCols);
  $('menuBtn').addEventListener('click', toggleDrawer);
  $('drawerBackdrop').addEventListener('click', closeDrawer);
  // Edge swipe opens the drawer on a phone (v3.30).
  document.addEventListener('touchstart', function (e) {
    if (!e.touches || !e.touches.length) return;
    drawerSwipeStart(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!e.touches || !e.touches.length) return;
    drawerSwipeMove(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  document.addEventListener('touchend', drawerSwipeEnd, { passive: true });
  document.addEventListener('touchcancel', drawerSwipeEnd, { passive: true });
  // Grip drag on a set box (v3.33): the grip's pointerdown lifts the
  // row at once; these document handlers run the drag itself.
  document.addEventListener('pointermove', function (e) {
    if (dragActive) { dragMoveTo(e.clientY); return; }
  });
  document.addEventListener('pointerup', function () {
    if (dragActive) endSetDrag();
  });
  document.addEventListener('pointercancel', function () {
    if (dragActive) endSetDrag();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeDrawer(); hideConfirm(); hideHuntChooser(); closeScanAssign(); closeOptApply(); closeScan(); hideOrderModal(); hideScanPicker(); } });
  $('forgotBtn').addEventListener('click', doForgotPassword);
  $('pwToggleBtn').addEventListener('click', function () {
    var pw = $('authPassword');
    var show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    $('pwToggleBtn').textContent = show ? 'Hide' : 'Show';
  });
  $('authPassword').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') doLogin();
  });
  $('seedBtn').addEventListener('click', addSeedSet);
  $('importBtn').addEventListener('click', importOldProgress);
  $('importSeedBtn').addEventListener('click', importOldProgress);
  $('addSetBtn').addEventListener('click', lookupSet);
  $('setNumInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') lookupSet(); });
  // Upload icon next to Add a set (v3.50): pick a Rebrickable parts
  // export CSV and it imports as a custom build. The input resets after
  // every pick so the same file can be chosen again.
  var csvBtn = $('csvUploadBtn');
  var csvInput = $('csvFileInput');
  if (csvBtn && csvInput) {
    csvBtn.addEventListener('click', function () { csvInput.click(); });
    csvInput.addEventListener('change', function () {
      var file = csvInput.files && csvInput.files[0];
      csvInput.value = '';
      importMocCsvFile(file);
    });
  }
  $('addSetConfirmBtn').addEventListener('click', addImportedSet);
  $('addSetCancelBtn').addEventListener('click', function () {
    hideAddSetPreview();
    hideAddSetResults();
    $('addSetMsg').textContent = '';
  });
  document.querySelectorAll('.filter-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      statusFilter = btn.dataset.filter;
      saveViewState();
      renderSetView();
    });
  });
  $('colourSelect').addEventListener('change', function (e) {
    colourFilter = e.target.value;
    saveViewState();
    renderSetView();
  });

  $('typeSelect').addEventListener('change', function (e) {
    typeFilter = e.target.value;
    saveViewState();
    renderSetView();
  });
  var sortSel = $('viewSortSelect');
  if (sortSel) {
    sortSel.value = loadViewSort();
    viewSort = sortSel.value;
    sortSel.addEventListener('change', function (e) {
      viewSort = e.target.value;
      saveViewSort();
      renderSetView();
    });
  }
  $('setPickerBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var panel = $('setPickerPanel');
    panel.hidden = !panel.hidden;
  });
  $('setPickerAll').addEventListener('change', function (e) {
    selectAllSets(e.target.checked);
  });
  document.addEventListener('click', function (e) {
    var picker = $('setPicker');
    var panel = $('setPickerPanel');
    if (panel && !panel.hidden && picker && !picker.contains(e.target)) panel.hidden = true;
  });
  // 3D viewer: close with the X or by tapping the dark area outside
  // the model, Escape also closes it.
  $('lightboxClose').addEventListener('click', closeViewer);
  // Tap the dark area around the white model box to close — on phone
  // or computer. The old check (e.target === lightbox) only fired on
  // the thin frame: the preset bar and caption sit INSIDE the
  // .lightbox-3d box, so a tap on that dark area landed on those
  // elements, not the lightbox, and nothing closed. Now anything
  // outside the model box closes, except the buttons (X closes on its
  // own handler; Top/Front/... switch views) and the model box itself
  // (dragging there orbits the part).
  $('lightbox').addEventListener('click', function (e) {
    var model = $('model3d');
    if (model && model.contains && model.contains(e.target)) return;
    if (e.target && e.target.tagName === 'BUTTON') return;
    closeViewer();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (suggLightboxEl && !suggLightboxEl.hidden) { closeSuggLightbox(); return; }
    if (!$('lightbox') || $('lightbox').hidden) return;
    closeViewer();
  });
  // Phone back button: a popstate while the 3D view, the set-picture
  // lightbox, or the optimizer view is open closes that view instead
  // of leaving the site (each pushes its history entry on open;
  // closing pops it back off). Only the topmost one closes per press.
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('popstate', function () {
      // The browser already popped our pushed entry to fire this event,
      // so clear the flag first — the close must not call history.back()
      // a second time and leave the site.
      if (viewerItem) { viewerHistoryPushed = false; closeViewer(); }
      else if (suggLightboxEl && !suggLightboxEl.hidden) { suggLightboxHistoryPushed = false; closeSuggLightbox(true); }
      else if (optApplyModal && !optApplyModal.hidden) { optApplyHistoryPushed = false; closeOptApply(true); }
      else if (optViewId) { optViewHistoryPushed = false; closeOptimizerView(true); }
    });
  }
  window.addEventListener('online', function () { updateSyncStatus(); tickSync(); refreshSessionIfLoggedOut(); });
  window.addEventListener('offline', updateSyncStatus);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { tickSync(); refreshSessionIfLoggedOut(); }
  });
  // Every 20s: push what's queued, then pull what other devices changed.
  setInterval(tickSync, 20000);
}

async function init() {
  bindEvents();
  setSoundOn(soundOn);
  applyCols();
  sets = localSets();
  bulkLists = loadBulkLists();
  // v3.30 — first paint comes from the local cache: the sets and the
  // saved view show at once, before the login check has had its say.
  // The login check and the cloud merge run in the background below
  // and re-render when they land.
  renderAuth();
  renderSets();
  restoreStartupView();
  viewRestored = true;
  updateSyncStatus();
  // Inventories for imported sets arrive in the background; the view
  // re-renders when they land (8961-1 is baked in, so it shows now).
  loadInventoriesForSets().then(function () { if (viewRestored) loadSelected(); });
  if (!sb) {
    // Supabase CDN failed (offline on first load): guest mode still works.
    $('syncStatus').textContent = 'Offline — guest mode, saved on this phone';
    $('authToggleBtn').disabled = true;
    $('authToggleBtn').textContent = 'Log in unavailable offline';
    return;
  }
  // While the saved login is being checked, say so — the Log in
  // button must not invite a tap before the restore has had its say.
  $('authToggleBtn').textContent = 'Checking login…';
  $('authToggleBtn').disabled = true;
  try {
    var sess = await sb.auth.getSession();
    if (sess.data && sess.data.session && sess.data.session.user) {
      user = sess.data.session.user;
      subscribeLive();
      await refreshSetsFromCloud();
      await refreshBulkListsFromCloud();
      renderAuth();
      renderSets();
      if (selectedKeys.length) loadSelected();
    } else {
      renderAuth(); // restores the Log in button
    }
    sb.auth.onAuthStateChange(handleAuthChange);
  } catch (e) {
    console.warn('auth check failed, continuing as guest', e);
    renderAuth();
  }
  // A password-reset link lands here with #...&type=recovery in the URL.
  // The recovery session is already in place (getSession above); show
  // the "Set new password" form. Without a session the link is spent
  // or expired — say so and clear it.
  if (sb && isRecoveryUrl()) {
    if (user) {
      enterRecoveryMode();
    } else {
      renderAuth();
      $('authCard').hidden = false;
      setAuthMsg('That reset link didn’t work or has expired — type your email above and tap Forgot password? for a new one.');
      clearUrlHash();
    }
  }
  // A signup-confirm link lands here the same way (#...&type=signup):
  // the session is in place and the app shows logged-in, but the token
  // stays in the address bar — a reload or a shared link replays it.
  clearAuthHashIfLanded();
}

// Restore today's view (filters + set selection); a new day starts
// fresh at Still needed with the first set open — never All (v3.30:
// opening every set at once is what made startup crawl).
function restoreStartupView() {
  var sameDay = loadViewState();
  var last = LS.get('bf:activeSet', null);
  var savedSel = loadSelectedKeys();
  if (sameDay && savedSel && savedSel.length && savedSel.every(function (k) { return findSet(k); })) {
    // A saved all-sets selection opens just the first set instead.
    if (savedSel.length === sets.length && sets.length > 1) {
      selectedKeys = [sets[0].key];
    } else {
      selectedKeys = savedSel;
    }
    activeSetKey = (last && selectedKeys.indexOf(last) >= 0) ? last : selectedKeys[0];
    loadSelected();
  } else if (!sameDay && sets.length) {
    activeSetKey = sets[0].key;
    LS.set('bf:activeSet', activeSetKey);
    setSelected([sets[0].key]);
  } else if (last && findSet(last)) openSet(last);
  else if (sets.length) openSet(sets[0].key);
  else showEmpty();
}

document.addEventListener('DOMContentLoaded', init);
