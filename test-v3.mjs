// v3.0 app tests — runtime inventories + Add Set (Rebrickable) flow.
// Run: node test-v3.mjs
// Loads the real app.js in a vm with a stub DOM + a mock Supabase client
// and drives lookupSet / addImportedSet end to end.
import fs from "node:fs";
import vm from "node:vm";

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

/* ---------- DOM stub ---------- */
class StubEl {
  constructor(tag) {
    this.tagName = (tag || "div").toUpperCase();
    this.children = [];
    this.style = {};
    this.dataset = {};
    this.className = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.listeners = {};
    this.attributes = {};
    this._html = "";
    const self = this;
    this.classList = {
      add(c) { if (!self.className.split(" ").includes(c)) self.className = (self.className + " " + c).trim(); },
      remove(c) { self.className = self.className.split(" ").filter((x) => x !== c).join(" "); },
      toggle(c, f) { if (f === undefined) f = !self.className.split(" ").includes(c); if (f) self.classList.add(c); else self.classList.remove(c); },
      contains(c) { return self.className.split(" ").includes(c); },
    };
  }
  // appendChild / insertBefore move a node that is already a child,
  // like the real DOM (v3.52: the drag tests drive the real
  // dragMoveTo, which relies on this).
  appendChild(n) { const i = this.children.indexOf(n); if (i >= 0) this.children.splice(i, 1); this.children.push(n); return n; }
  removeChild(n) { const i = this.children.indexOf(n); if (i >= 0) this.children.splice(i, 1); return n; }
  click() { this._clicked = true; }
  insertBefore(n, ref) { const i = this.children.indexOf(n); if (i >= 0) this.children.splice(i, 1); const j = ref ? this.children.indexOf(ref) : -1; if (j >= 0) this.children.splice(j, 0, n); else this.children.push(n); return n; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  setAttribute(k, v) { this.attributes[k] = v; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  set innerHTML(v) { this.children = []; this._html = v; }
  get innerHTML() { return this._html; }
}

class StubDocument {
  constructor() { this.byId = {}; this.listeners = {}; this.body = new StubEl("body"); }
  getElementById(id) { if (!this.byId[id]) this.byId[id] = new StubEl("div"); return this.byId[id]; }
  createElement(tag) { return new StubEl(tag); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
}

class LSStub {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

/* ---------- Fixtures ---------- */
const fixtureInv10294 = {
  set: "10294-1 Test Ship", lots: 3, pieces: 10,
  tiers: { 1: "MOST LIKELY IN BULK", 2: "MEDIUM — WORTH A DIG", 3: "LEAST LIKELY IN BULK" },
  items: [
    { id: "300126-3001-Black", qty: 6, dim: "2 × 4 studs", colour: "Black", any: false, tier: 1, cat: "Bricks", img: "https://example.test/300126.jpg", name: "Brick 2 x 4" },
    { id: "4211064-3747-Dark_Stone_Grey", qty: 2, dim: "2 × 3 studs", colour: "Dark Grey", any: false, tier: 2, cat: "Sloped Bricks", img: "https://example.test/4211064.jpg", name: "Slope, Inverted 33 3 x 2" },
    { id: "4541538-30385-Transparent_Blue", qty: 2, dim: "1 × 1 stud", colour: "Trans-Blue", any: false, tier: 2, cat: "Minifig Accessories", img: "https://example.test/4541538.jpg", name: "Rock 1 x 1 Crystal 5 Point" },
  ],
};
const fixtureInv10305 = {
  set: "10305-1 Test Set 2", lots: 2, pieces: 5,
  tiers: { 1: "MOST LIKELY IN BULK", 2: "MEDIUM — WORTH A DIG", 3: "LEAST LIKELY IN BULK" },
  items: [
    { id: "300126-3001-Black", qty: 3, dim: "2 × 4 studs", colour: "Black", any: false, tier: 1, cat: "Bricks", img: "https://example.test/300126.jpg", name: "Brick 2 x 4" },
    { id: "614126-6141-White", qty: 2, dim: "1 × 1 studs", colour: "White", any: false, tier: 1, cat: "Small pieces", img: "https://example.test/614126.jpg", name: "Tile 1 x 1" },
  ],
};
// v3.61 — the screenshot case: 8961-1 needs 4x 6141 any colour (pictured
// Black); this set needs 11x 6141 Black. One card, grand total 15.
const fixtureInv10307 = {
  set: "10307-1 Test Set 3", lots: 1, pieces: 11,
  tiers: { 1: "MOST LIKELY IN BULK", 2: "MEDIUM — WORTH A DIG", 3: "LEAST LIKELY IN BULK" },
  items: [
    { id: "614126-6141-Black", qty: 11, dim: "1 × 1 studs", colour: "Black", any: false, tier: 1, cat: "Small pieces", img: "https://example.test/614126.jpg", name: "Plate Round 1 x 1 with Solid Stud" },
  ],
};
const fixtureInvMoc = {
  set: "MOC-264975 UCS AT TE Minifig Scale W Interior", lots: 2, pieces: 5,
  tiers: { 1: "MOST LIKELY IN BULK", 2: "MEDIUM — WORTH A DIG", 3: "LEAST LIKELY IN BULK" },
  items: [
    { id: "99781-99781-Black", qty: 2, dim: "", colour: "Black", any: false, tier: 2, cat: "Bricks", img: "https://example.test/99781.jpg", name: "Brick 2 x 4" },
    { id: "28802-28802-Black", qty: 3, dim: "", colour: "Black", any: false, tier: 2, cat: "Bricks", img: "https://example.test/28802.jpg", name: "Brick 2 x 2" },
  ],
};

/* ---------- Mock Supabase ---------- */
const dbCalls = [];
let invokeHandler = null;
let replacedUrl = null; // last URL history.replaceState was called with
let setPartsRows = []; // cloud rows fetchCloudParts returns in tests
let cloudSetRows = null; // cloud rows fetchCloudSets returns in tests
let cloudBulkListRows = null; // cloud rows fetchCloudBulkLists returns in tests
let cloudBulkItemsRows = null; // cloud rows fetchCloudBulkItems returns in tests
// v3.63 — stateful cloud stores for the multi-hunter race tests. When
// a store is non-null, that table's select/upsert/update/delete run
// against it honoring eq filters (so compare-and-swap can really
// contend); null keeps the legacy fixture behavior above.
let cloudPartsStore = null; // Map "user_set_id|part_key" -> row
let cloudBulkStore = null; // Map "list_id|part|colour" -> row
let partsSelectGate = null; // optional promise set_parts selects wait on (rows snapshotted first)
const mockChannels = [];
function fireParts(payload) {
  for (const ch of mockChannels) for (const h of ch.handlers) if (h.filter.table === "set_parts") h.cb(payload);
}
function fireBulkItems(payload) {
  for (const ch of mockChannels) for (const h of ch.handlers) if (h.filter.table === "bulk_list_items") h.cb(payload);
}
function fireBulkLists(payload) {
  for (const ch of mockChannels) for (const h of ch.handlers) if (h.filter.table === "bulk_lists") h.cb(payload);
}

class MockQuery {
  constructor(table) { this.table = table; this.filters = {}; }
  select(cols) { this._selectCols = cols || ''; return this; }
  eq(col, val) { this.filters[col] = val; return this; }
  order() { return this; }
  insert(row) { this._insert = row; return this; }
  delete() { this._delete = true; return this; }
  update(patch) { this._update = patch; return this; }
  upsert(rows) { this._upsert = rows; dbCalls.push({ table: this.table, op: "upsert", rows }); return this; }
  _matches(row) { return Object.keys(this.filters).every((c) => row[c] === this.filters[c]); }
  _stateful(store, keyOf) {
    // v3.65 — simulate the pre-migration schema: any touch of
    // kinda_qty errors like PostgREST's schema cache does.
    if (mockSb._kindaMissing) {
      const upRows = this._upsert ? (Array.isArray(this._upsert) ? this._upsert : [this._upsert]) : [];
      if (upRows.some((r) => r && 'kinda_qty' in r) ||
          (this._update && 'kinda_qty' in this._update) ||
          String(this._selectCols || '').includes('kinda_qty')) {
        return { data: null, error: { code: 'PGRST204', message: "Could not find the 'kinda_qty' column in the schema cache" } };
      }
    }
    if (this._upsert) {
      const rows = Array.isArray(this._upsert) ? this._upsert : [this._upsert];
      rows.forEach((r) => store.set(keyOf(r), { ...r }));
      return { data: null, error: null };
    }
    if (this._update) {
      const hit = [...store.values()].filter((r) => this._matches(r));
      hit.forEach((r) => Object.assign(r, this._update));
      dbCalls.push({ table: this.table, op: "update", patch: { ...this._update }, filters: { ...this.filters }, matched: hit.length });
      return { data: hit.map((r) => ({ ...r })), error: null };
    }
    if (this._delete) {
      const hit = [...store.entries()].filter(([, r]) => this._matches(r));
      hit.forEach(([k]) => store.delete(k));
      dbCalls.push({ table: this.table, op: "delete", filters: { ...this.filters } });
      return { data: hit.map(([, r]) => ({ ...r })), error: mockSb._deleteError || null };
    }
    // select: snapshot now (a gated select must return the rows as of
    // the call, not as of the gate opening — that is the stale read
    // the dirty-flag re-pull exists to fix).
    const rows = [...store.values()].filter((r) => this._matches(r)).map((r) => {
      const copy = { ...r };
      if (String(this._selectCols || '').includes('kinda_qty') && !('kinda_qty' in copy)) copy.kinda_qty = 0;
      return copy;
    });
    return { data: rows, error: null };
  }
  async single() {
    if (this.table === "user_sets" && (this._insert || this._upsert)) {
      const row = this._insert || (Array.isArray(this._upsert) ? this._upsert[0] : this._upsert);
      const id = "us-" + row.set_num;
      return { data: { id, ...row }, error: null };
    }
    if (this.table === "bulk_lists" && this._insert) {
      const row = this._insert;
      const id = "blc-" + String(row.name || "x").replace(/[^a-z0-9]+/gi, "-");
      return { data: { id, ...row }, error: null };
    }
    return { data: null, error: null };
  }
  async maybeSingle() {
    if (this.table === "set_inventories") {
      dbCalls.push({ table: "set_inventories", op: "select", set_num: this.filters["set_num"] });
      if (this.filters["set_num"] === "10305-1") return { data: { inventory: fixtureInv10305 }, error: null };
      return { data: null, error: null };
    }
    return { data: null, error: null };
  }
  then(resolve, reject) {
    if (this.table === "set_parts" && cloudPartsStore) {
      const out = this._stateful(cloudPartsStore, (r) => r.user_set_id + "|" + r.part_key);
      const gate = (!this._upsert && !this._update && !this._delete) ? partsSelectGate : null;
      return (gate ? gate.then(() => out) : Promise.resolve(out)).then(resolve, reject);
    }
    if (this.table === "bulk_list_items" && cloudBulkStore) {
      return Promise.resolve(this._stateful(cloudBulkStore, (r) => r.list_id + "|" + r.part + "|" + r.colour)).then(resolve, reject);
    }
    if (this._delete) { dbCalls.push({ table: this.table, op: "delete", filters: { ...this.filters } }); return Promise.resolve({ data: null, error: mockSb._deleteError || null }).then(resolve, reject); }
    if (this.table === "user_sets" || this.table === "bulk_lists") dbCalls.push({ table: this.table, op: "select", filters: { ...this.filters } });
    if (mockSb._kindaMissing && String(this._selectCols || '').includes('kinda_qty')) {
      return Promise.resolve({ data: null, error: { code: 'PGRST204', message: "Could not find the 'kinda_qty' column in the schema cache" } }).then(resolve, reject);
    }
    if (mockSb._kindaMissing && this._upsert) {
      const upRows = Array.isArray(this._upsert) ? this._upsert : [this._upsert];
      if (upRows.some((r) => r && 'kinda_qty' in r)) {
        return Promise.resolve({ data: null, error: { code: 'PGRST204', message: "Could not find the 'kinda_qty' column in the schema cache" } }).then(resolve, reject);
      }
    }
    if (this.table === "set_parts") {
      const rows = setPartsRows.map((r) => (String(this._selectCols || '').includes('kinda_qty') && !('kinda_qty' in r)) ? { ...r, kinda_qty: 0 } : r);
      const gate = partsSelectGate;
      return (gate ? gate.then(() => ({ data: rows, error: null })) : Promise.resolve({ data: rows, error: null })).then(resolve, reject);
    }
    if (this.table === "user_sets" && cloudSetRows) return Promise.resolve({ data: cloudSetRows, error: null }).then(resolve, reject);
    if (this.table === "bulk_lists" && cloudBulkListRows) return Promise.resolve({ data: cloudBulkListRows, error: null }).then(resolve, reject);
    if (this.table === "bulk_list_items" && cloudBulkItemsRows) {
      const rows = cloudBulkItemsRows.map((r) => (String(this._selectCols || '').includes('kinda_qty') && !('kinda_qty' in r)) ? { ...r, kinda_qty: 0 } : r);
      return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
    }
    return Promise.resolve({ data: [], error: null }).then(resolve, reject);
  }
}

const mockSb = {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: "u-1", email: "josephvand@gmail.com" } } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async (creds) => {
      mockSb._lastSignIn = creds;
      if (mockSb._signInError) return { data: {}, error: mockSb._signInError };
      return { data: { user: { id: "u-1", email: creds.email } }, error: null };
    },
    signUp: async (creds) => {
      mockSb._lastSignUp = creds;
      return { data: { session: { user: { id: "u-1", email: creds.email } } }, error: null };
    },
    signOut: async (opts) => { mockSb._lastSignOut = opts || {}; return { error: null }; },
    resetPasswordForEmail: async (email, opts) => { mockSb._lastResetEmail = email; mockSb._lastResetOpts = opts; return { error: null }; },
    updateUser: async (attrs) => { mockSb._lastUpdateUser = attrs; return { data: {}, error: null }; },
  },
  channel(name) {
    const ch = {
      name,
      handlers: [],
      on(event, filter, cb) { this.handlers.push({ event, filter, cb }); return this; },
      subscribe(cb) { mockSb._subscribed = (mockSb._subscribed || 0) + 1; this._statusCb = cb || null; return this; },
    };
    mockChannels.push(ch);
    return ch;
  },
  removeChannel(ch) { mockSb._removedChannels = (mockSb._removedChannels || 0) + 1; return Promise.resolve({ error: null }); },
  from: (table) => new MockQuery(table),
  functions: {
    invoke: async (name, opts) => {
      dbCalls.push({ fn: name, body: opts && opts.body });
      if (invokeHandler) return invokeHandler(name, opts);
      return { data: null, error: { message: "no handler" } };
    },
  },
};

/* ---------- Load the app ---------- */
class StubAudio {
  constructor(src) { this.src = src; this.currentTime = 0; this.playCount = 0; this.preload = ""; }
  play() { this.playCount++; return Promise.resolve(); }
  load() {}
}

const doc = new StubDocument();
// <html> stub with a CSS-variable store, so applyCols() (v3.24) can be verified.
doc.documentElement = new StubEl("html");
doc.documentElement.style.setProperty = function (k, v) { this[k] = v; };
doc.documentElement.style.getPropertyValue = function (k) { return this[k] || ""; };
const sandbox = {
  console,
  setInterval: () => 0,
  setTimeout,
  clearTimeout,
  navigator: { onLine: true },
  location: { hash: "", href: "https://josephvand-del.github.io/bulk-finder/", pathname: "/bulk-finder/", search: "" },
  history: { replaceState(state, title, url) { replacedUrl = url; } },
  CSS: { escape: (s) => s },
  localStorage: new LSStub(),
  document: doc,
  Audio: StubAudio,
};
sandbox.window = sandbox;
sandbox.addEventListener = (t, fn) => { ((sandbox._winListeners = sandbox._winListeners || {}))[t] = fn; };
sandbox.supabase = { createClient: () => mockSb };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync("app.js", "utf8"), sandbox, { filename: "app.js" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => doc.getElementById(id);

async function main() {
  // Boot: logged-in session, no sets yet.
  await doc.listeners["DOMContentLoaded"][0]();
  check("boot: user logged in", sandbox.user && sandbox.user.email, "josephvand@gmail.com");
  check("boot: 8961-1 inventory embedded", sandbox.getInventory("8961-1").lots, 139);

  // v3.24 "Displayed" columns control: desktop default 5, phone default 2,
  // each saved separately on this device, resize switches bands.
  check("cols: desktop default 5", sandbox.applyCols(), 5);
  check("cols: --bf-cols is 5 on desktop", doc.documentElement.style["--bf-cols"], "5");
  check("cols: input shows 5", $("colsInput").value, "5");
  sandbox.setCols(3);
  check("cols: set to 3", sandbox.getCols(sandbox.COLS_DESKTOP), 3);
  check("cols: --bf-cols is 3", doc.documentElement.style["--bf-cols"], "3");
  check("cols: saved to localStorage", JSON.parse(sandbox.localStorage.getItem("bf:cols:desktop")), 3);
  sandbox.setCols(9);
  check("cols: clamps to max 5", sandbox.getCols(sandbox.COLS_DESKTOP), 5);
  sandbox.setCols(1);
  check("cols: clamps to min 2", sandbox.getCols(sandbox.COLS_DESKTOP), 2);
  $("colsPlusBtn").listeners.click[0]();
  check("cols: + button steps 2 -> 3", doc.documentElement.style["--bf-cols"], "3");
  $("colsMinusBtn").listeners.click[0]();
  check("cols: - button steps 3 -> 2", doc.documentElement.style["--bf-cols"], "2");
  $("colsInput").value = "4";
  $("colsInput").listeners.change[0]({ target: $("colsInput") });
  check("cols: typing 4 sets 4", doc.documentElement.style["--bf-cols"], "4");
  sandbox.innerWidth = 390;
  sandbox.applyCols();
  check("cols: phone default 2", doc.documentElement.style["--bf-cols"], "2");
  sandbox.setCols(3);
  check("cols: phone set to 3", doc.documentElement.style["--bf-cols"], "3");
  sandbox.setCols(9);
  check("cols: phone clamps to max 4", doc.documentElement.style["--bf-cols"], "4");
  sandbox.innerWidth = 1280;
  sandbox._winListeners.resize();
  check("cols: resize back to desktop restores 4", doc.documentElement.style["--bf-cols"], "4");
  check("cols: phone value kept separately", JSON.parse(sandbox.localStorage.getItem("bf:cols:phone")), 4);
  check("cols: desktop value kept separately", JSON.parse(sandbox.localStorage.getItem("bf:cols:desktop")), 4);
  sandbox.innerWidth = undefined;

  // Seed the starter set (as the sidebar button does).
  await sandbox.addSeedSet();
  check("seed: sets has 8961-1", sandbox.sets.map((s) => s.key), ["8961-1"]);
  check("seed: 139 lots loaded", sandbox.items.length, 139);

  // v3.62 — the seed buttons are Joseph's migration path only: a
  // brand-new account sees a generic first run, no copy about his
  // old progress. (addSeedSet itself is unchanged — the gate is the
  // buttons' visibility.)
  sandbox.sets = [];
  sandbox.saveLocalSets(sandbox.sets);
  sandbox.user = { id: "u-2", email: "store@example.com" };
  sandbox.renderSets();
  check("seed62: seed button hidden for a new account", $("seedBtn").style.display, "none");
  check("seed62: old-progress button hidden for a new account", $("importSeedWrap").style.display, "none");
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  sandbox.renderSets();
  check("seed62: seed button shows for Joseph", $("seedBtn").style.display, "");
  check("seed62: old-progress button shows for Joseph", $("importSeedWrap").style.display, "");
  sandbox.user = null;
  sandbox.renderSets();
  check("seed62: seed button hidden while logged out", $("seedBtn").style.display, "none");
  check("seed62: old-progress button hidden while logged out", $("importSeedWrap").style.display, "none");
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  await sandbox.addSeedSet();
  check("seed62: sets has 8961-1 again", sandbox.sets.map((s) => s.key), ["8961-1"]);
  check("seed62: 139 lots loaded again", sandbox.items.length, 139);

  // v3.1 type merges: the dropdown is built from the real app code.
  sandbox.rebuildTypeSelect();
  check("types: v3.88 dropdown every cat own place", sandbox.document.getElementById("typeSelect").children.map((o) => o.value), ["all","Small pieces","Bricks","Plates","Technic","2 studs wide","Sloped Bricks","Technic Bricks","Minifig / Accessories","Technic Axles","Plates Special","Wheels and Tyres","Bricks Curved","Bars, Ladders and Fences","Miscellaneous","Technic Beams","Technic Pins / Bushes","Plates Round Curved and Dishes","Rock","Technic Connectors","Bricks Round and Cones","Hinges, Arms and Turntables","Technic Special","Transportation - Land","Windows and Doors","Bricks Wedged","Flags, Banners and Signs","Technic Steering, Suspension and Engine","Plants & Trees","Stickers","String, Bands and Reels"]);
  check("types: Minifig / Accessories never folds", sandbox.displayCat({ setKey: "8961-1", cat: "Minifig / Accessories" }), "Minifig / Accessories");
  check("types: 2-lot raw cat keeps its section", sandbox.displayCat({ setKey: "8961-1", cat: "Technic Special" }), "Technic Special");
  const catOf = (design) => sandbox.items.find((it) => it.id.split("-")[1] === design).cat;
  check("types: gear 3648 is Technic Bricks", catOf("3648"), "Technic Bricks");
  check("types: rock monster 64786 is Minifig / Accessories", catOf("64786"), "Minifig / Accessories");
  check("types: bow brick 61678 is Sloped Bricks", catOf("61678"), "Sloped Bricks");
  check("types: no Random / Minifigs / Technic Pins left", sandbox.items.some((it) => ["Random", "Minifigs", "Minifig Accessories", "Technic Pins", "Technic Bushes"].includes(it.cat)), false);
  // v3.89 multi-section membership
  const sec = (it) => sandbox.sectionsOf(it);
  check("sec89: 1x2 Technic brick in Small+Technic Bricks+Bricks+Technic",
    sec({id:"x-3700-Black",cat:"Technic Bricks",dim:"1 \u00d7 2 studs",name:"Technic Brick 1 x 2 with Hole"}).sort(),
    ["Bricks","Small pieces","Technic","Technic Bricks"]);
  check("sec89: 2x2 plate in 2-stud+Plates",
    sec({id:"x-3022-Black",cat:"Plates",dim:"2 \u00d7 2 studs",name:"Plate 2 x 2"}).sort(),
    ["2 studs wide","Plates"]);
  check("sec89: 1x4 plate Small+Plates",
    sec({id:"x-3710-Black",cat:"Plates",dim:"1 \u00d7 4 studs",name:"Plate 1 x 4"}).sort(),
    ["Plates","Small pieces"]);
  check("sec89: Technic beam 1x7 Small+Technic Beams+Technic",
    sec({id:"x-32524-Black",cat:"Technic Beams",dim:"",name:"Technic Beam 1 x 7 Thick"}).sort(),
    ["Small pieces","Technic","Technic Beams"]);
  check("sec89: axle Small", sec({id:"x-3708-Black",cat:"Technic Axles",dim:"12 studs long",name:"Technic Axle 12"}).includes("Small pieces"), true);
  check("sec89: 16-tooth gear 2 studs wide", sec({id:"x-94925-Black",cat:"Technic Special",dim:"",name:"Technic Gear 16 Tooth"}).includes("2 studs wide"), true);
  check("sec89: 24-tooth gear 2 studs wide", sec({id:"x-3648-Black",cat:"Technic Special",dim:"",name:"Technic Gear 24 Tooth"}).includes("2 studs wide"), true);
  check("sec89: 8-tooth gear Small", sec({id:"x-3647-Black",cat:"Technic Special",dim:"",name:"Technic Gear 8 Tooth"}).includes("Small pieces"), true);
  check("sec89: bevel gear 12 Small", sec({id:"x-6589-Black",cat:"Technic Special",dim:"",name:"Technic Gear 12 Tooth Bevel"}).includes("Small pieces"), true);
  check("sec89: 2x4 brick 2-stud+Bricks, not Small",
    sec({id:"x-3001-Black",cat:"Bricks",dim:"2 \u00d7 4 studs",name:"Brick 2 x 4"}).sort(), ["2 studs wide","Bricks"]);
  check("sec89: unknown width no width section",
    sec({id:"x-9999-Black",cat:"Miscellaneous",dim:"",name:"Mystery Part"}), ["Miscellaneous"]);
  // update propagation: same lot object across sections
  const propLot = sandbox.items.find((it) => sandbox.sectionsOf(it).length > 1 && sandbox.remOf(it) > 1);
  const beforeRem = sandbox.remOf(propLot);
  sandbox.changeRemaining(propLot, -1);
  check("sec89: update in one section shows in all (same lot)", sandbox.remOf(propLot), beforeRem - 1);
  sandbox.changeRemaining(propLot, 1);
  // v3.90 piece-by-piece audit regressions (one per error class)
  const w90 = (it) => sandbox.studWidth(it);
  const cat90 = (it) => sandbox.itemCat(it);
  check("sec90: bow-tie print tile not Sloped", cat90({id:"x-11203pr0003-White",cat:"Sloped Bricks",dim:"",name:"Tile Round 2 x 2 with Bow Tie Print"}), "Plates");
  check("sec90: gear print plate not Technic Bricks", cat90({id:"x-3776-Black",cat:"Technic Bricks",dim:"",name:"Plate Special 2 x 2 with Gear Catchers"}), "Plates Special");
  check("sec90: Panel 3 x 11 x 1 not Small", cat90({id:"x-15458-Black",cat:"Small pieces",dim:"",name:"Technic Panel 3 x 11 x 1"}), "Technic Panels");
  check("sec90: Panel 3 x 11 x 1 in Panels+Technic, width 1", sec({id:"x-15458-Black",cat:"Small pieces",dim:"",name:"Technic Panel 3 x 11 x 1"}).sort(), ["Panels","Small pieces","Technic","Technic Panels"]);
  check("sec90: Plate 2 x 3 with 1 x 1 Cutout not Small, 2-wide", sec({id:"x-73831-Black",cat:"Small pieces",dim:"",name:"Plate 2 x 3 with 1 x 1 Cutout"}).sort(), ["2 studs wide","Plates"]);
  check("sec90: connector block 3x6 not Small", sec({id:"x-32307-Black",cat:"Small pieces",dim:"",name:"Technic Axle Connector Block 3 x 6 with 6 Axleholes"}).includes("Small pieces"), false);
  check("sec90: connector block base Technic Connectors", cat90({id:"x-61904-Black",cat:"Technic Connectors",dim:"",name:"Technic Axle and Pin Connector Block 4 x 3"}), "Technic Connectors");
  check("sec90: Tyre 21 x 6 mm width 3, no width section", w90({id:"x-50861-Black",cat:"Wheels and Tyres",dim:"21 \u00d7 6 studs",name:"Tyre 21 x 6"}), 3);
  check("sec90: Wheel Centre 15 x 6 is 2-wide", sec({id:"x-50862-Black",cat:"Wheels and Tyres",dim:"15 \u00d7 6 studs",name:"Wheel Centre 15 x 6 City Motorcycle with Stub Axles"}).includes("2 studs wide"), true);
  check("sec90: Wheel 11 x 8 mm is Small", w90({id:"x-42610-Black",cat:"Wheels and Tyres",dim:"",name:"Wheel 11 x 8 with Center Groove"}), 1);
  check("sec90: L liftarm 3x5 is Small", sec({id:"x-32526-Black",cat:"Technic Beams",dim:"",name:"Technic Beam 3 x 5 L-Shape Thick"}).includes("Small pieces"), true);
  check("sec90: bent beam 2x4 L is Small not 2-wide", sec({id:"x-32140-Black",cat:"Technic Beams",dim:"",name:"Technic Beam 2 x 4 L-Shape Thin"}).sort(), ["Small pieces","Technic","Technic Beams"]);
  check("sec90: beam frame not Small", sec({id:"x-64178-Black",cat:"Technic Beams",dim:"",name:"Technic Beam Frame 5 x 11"}).includes("Small pieces"), false);
  check("sec90: tread sprocket large not Small", sec({id:"x-57519-Black",cat:"Small pieces",dim:"",name:"Technic Tread Sprocket Large, 10 Tooth"}).includes("Small pieces"), false);
  check("sec90: turntable 4x4 not Small base", cat90({id:"x-61485-Black",cat:"Hinges, Arms and Turntables",dim:"",name:"Turntable 4 x 4 Square Base, Locking"}), "Hinges, Arms and Turntables");
  check("sec90: Flag 2x2 no width section", sec({id:"x-2335-White",cat:"Flags, Banners and Signs",dim:"2 \u00d7 2 studs",name:"Flag 2 x 2 Square"}), ["Flags, Banners and Signs"]);
  check("sec90: Axle Hose Soft not Small", w90({id:"x-32199-Black",cat:"Tubes and Hoses",dim:"",name:"Technic Axle Hose Soft 11L"}), null);
  check("sec90: Bar Ring 7L Diameter width 7", w90({id:"x-79851-Black",cat:"Bars, Ladders and Fences",dim:"",name:"Bar, Ring 7L Diameter"}), 7);
  check("sec90: minifig shovel Small+Minifig", sec({id:"x-3837-Black",cat:"Minifig / Accessories",dim:"",name:"Equipment Shovel"}).sort(), ["Minifig / Accessories","Small pieces"]);
  check("sec90: minifig torso Minifig only", sec({id:"x-76382-Black",cat:"Minifig / Accessories",dim:"",name:"Minifig Torso with Print"}), ["Minifig / Accessories"]);
  check("sec90: worm gear Small", w90({id:"x-4716-Black",cat:"Technic Bricks",dim:"",name:"Technic Worm Gear"}), 1);
  check("sec90: knob wheel 2-wide", w90({id:"x-32072-Black",cat:"Technic Special",dim:"",name:"Technic Knob Wheel"}), 2);
  check("sec90: rotation joint brick 2x2 is 2-wide not Small", sec({id:"x-48169-Black",cat:"Technic Bricks",dim:"",name:"Technic Brick Special 2 x 2 with Pin Hole, Rotation Joint Socket"}).includes("2 studs wide"), true);
  check("sec90: special brick in Bricks umbrella", sec({id:"x-30136-Black",cat:"Miscellaneous",dim:"",name:"Brick Special 1 x 2 with Log Profile"}).sort(), ["Bricks","Miscellaneous","Small pieces"]);
  check("sec90: hinge plate in Hinges", sec({id:"x-2429-Black",cat:"Plates Special",dim:"",name:"Hinge Plate 1 x 4 with 2 Fingers"}).includes("Hinges, Arms and Turntables"), true);
  check("sec90: wedge plate boat bow not Sloped", cat90({id:"x-2621-Black",cat:"Sloped Bricks",dim:"",name:"Wedge Plate 9 x 10 Boat Bow"}), "Plates Wedged");
  check("sec90: axle hole is not Technic Axles", sec({id:"x-3941-Black",cat:"Bricks Round and Cones",dim:"",name:"Brick Round 2 x 2 with Axle Hole"}).includes("Technic Axles"), false);
  check("sec90: Duplo gear no width section", w90({id:"x-26832-Black",cat:"Duplo, Quatro and Primo",dim:"",name:"Duplo Gear 4 x 4, 8 Tooth"}), null);
  check("sec90: rigid hose Small+Tubes", sec({id:"x-75c10-Black",cat:"Tubes and Hoses",dim:"",name:"Hose, Rigid 3mm D. 10L"}).sort(), ["Small pieces","Tubes and Hoses"]);
  // v3.91 description-first audit regressions (Joseph's live catch:
  // 4287b + 61678 in Small pieces but not Sloped pieces)
  check("sec91: 61678 curved no-stud brick is Sloped+Curved+Small",
    sec({id:"x-61678-Black",cat:"Small pieces",dim:"4 × 1 studs",name:"Brick Curved 4 x 1 No Studs"}).sort(),
    ["Bricks","Bricks Curved","Sloped Bricks","Small pieces"]);
  check("sec91: 4287b inverted slope is Sloped+Small",
    sec({id:"x-4287b-Black",cat:"Small pieces",dim:"3 × 1 studs",name:"Brick Sloped Inverted 34° 3 x 1 with Internal Stopper"}).sort(),
    ["Bricks","Sloped Bricks","Small pieces"]);
  check("sec91: Slope Curved name (no brick word) is Sloped",
    sec({id:"x-93604-Black",cat:"Small pieces",dim:"",name:"Slope Curved 4 x 1"}).includes("Sloped Bricks"), true);
  check("sec91: plain Slope 45 2x1 is Sloped",
    sec({id:"x-3040-Black",cat:"Small pieces",dim:"",name:"Slope 45 2 x 1"}).sort(),
    ["Sloped Bricks","Small pieces"]);
  check("sec91: nameless 61678 still Sloped (explicit call)",
    sec({id:"x-61678-Black",cat:"Small pieces",dim:"4 × 1 studs",name:""}).includes("Sloped Bricks"), true);
  check("sec91: minifig sloped legs not Sloped",
    sec({id:"x-18386c00-Black",cat:"Minifig / Accessories",dim:"",name:"Legs and Hips with Black Sloped Extensions"}).includes("Sloped Bricks"), false);
  check("sec91: technic connector in Technic Connectors",
    sec({id:"x-10197-Black",cat:"Small pieces",dim:"",name:"Technic Pin Connector Hub with 2 Perpendicular Axles"}).includes("Technic Connectors"), true);
  check("sec91: technic pin in Pins/Bushes+Small",
    sec({id:"x-2780-Black",cat:"Technic Pins",dim:"",name:"Technic Pin with Friction Ridges"}).includes("Technic Pins / Bushes"), true);
  check("sec91: axle with stop in Technic Axles",
    sec({id:"x-15462-Black",cat:"Technic Special",dim:"",name:"Technic Axle 5 with Stop"}).includes("Technic Axles"), true);
  check("sec91: clip plate in Bars",
    sec({id:"x-4085-Black",cat:"Plates Special",dim:"",name:"Plate Special 1 x 2 with Clip Vertical"}).includes("Bars, Ladders and Fences"), true);
  check("sec91: plant with clip stays plant, not Bars",
    sec({id:"x-10884-Black",cat:"Plants & Trees",dim:"",name:"Plant, Leaves 6 x 5 Swordleaf with Clip"}).includes("Bars, Ladders and Fences"), false);
  check("sec91: hinge brick is Bricks+Hinges",
    sec({id:"x-30364-Black",cat:"Hinges, Arms and Turntables",dim:"",name:"Hinge Brick 1 x 2 Locking with 1 Finger"}).sort(),
    ["Bricks","Hinges, Arms and Turntables","Small pieces"]);
  check("sec91: mudguard in Transportation - Land",
    sec({id:"x-50745-Black",cat:"Miscellaneous",dim:"",name:"Wheel Arch, Mudguard 4 x 2 1/2 x 2"}).includes("Transportation - Land"), true);
  check("sec91: bracket in Plates Special",
    sec({id:"x-10201-Black",cat:"Small pieces",dim:"",name:"Bracket 1 x 2 - 1 x 4"}).includes("Plates Special"), true);
  check("sec91: window stale cat rescued",
    sec({id:"x-2377-Black",cat:"Small pieces",dim:"",name:"Window 1 x 2 x 2 Plane"}).includes("Windows and Doors"), true);
  check("sec91: describePart head description",
    sandbox.describePart({id:"x-61678-Black",cat:"Small pieces",name:"Brick Curved 4 x 1 No Studs"}).desc, "brick curved");
  // v3.92 round 3 (Joseph: 6091, 4287b, 41669 under Sloped) — exact
  // baked 8961 lots: NO name field, stale cat/dim, every surface uses
  // sectionsOf (main filter, dropdown counts, build filter).
  check("sec92: baked 6091 nameless is Sloped+Curved+Small",
    sec({id:"4212446-6091-Bright_Yellowish_Green",cat:"Small pieces",dim:"1 × 1 studs"}).sort(),
    ["Bricks","Bricks Curved","Sloped Bricks","Small pieces"]);
  check("sec92: baked 41669 nameless technic tooth is Sloped+Small",
    sec({id:"4281515-41669-Bright_Orange",cat:"Small pieces",dim:"3 studs long"}).includes("Sloped Bricks"), true);
  check("sec92: 4287b nameless stale cat is Sloped",
    sec({id:"x-4287b-Black",cat:"Small pieces",dim:"3 × 1 studs"}).includes("Sloped Bricks"), true);
  check("sec92: 4287 (no suffix) nameless is Sloped",
    sec({id:"x-4287-Black",cat:"Small pieces",dim:""}).includes("Sloped Bricks"), true);
  check("sec92: part-colour id form resolves part number",
    sandbox.partNumOf({id:"4287b-Black"}), "4287b");
  check("sec92: slope catalog ID nameless is Sloped (54200 cheese slope)",
    sec({id:"x-54200-Black",cat:"Miscellaneous",dim:""}).includes("Sloped Bricks"), true);
  check("sec92: minifig sloped legs still not Sloped via ID set",
    sec({id:"x-18386c00-Black",cat:"Minifig / Accessories",dim:"",name:"Legs and Hips with Black Sloped Extensions"}).includes("Sloped Bricks"), false);

  // Pure helpers.
  check("normalize: bare number gets -1", sandbox.normalizeSetNumInput("10294"), "10294-1");
  check("normalize: number with variant kept", sandbox.normalizeSetNumInput("10294-1"), "10294-1");

  // Lookup success -> preview.
  invokeHandler = async () => ({
    data: {
      ok: true, cached: false,
      set: { set_num: "10294-1", name: "Test Ship", year: 2021, num_parts: 10, set_img_url: "https://example.test/set.jpg" },
      inventory: fixtureInv10294, lots: 3, pieces: 10,
    },
    error: null,
  });
  $("setNumInput").value = "10294";
  await sandbox.lookupSet();
  check("lookup: pendingImport set", sandbox.pendingImport && sandbox.pendingImport.set_num, "10294-1");
  check("lookup: preview shown", $("addSetPreview").hidden, false);
  check("lookup: preview name", $("addSetPreviewName").textContent, "10294-1 — Test Ship");
  check("lookup: preview meta", $("addSetPreviewMeta").textContent, "2021 · 3 lots, 10 pieces");
  check("lookup: message", $("addSetMsg").textContent.includes("Found it"), true);

  // Confirm -> set added, counts at full qty, cloud rows written, view opens it.
  await sandbox.addImportedSet();
  await sleep(10); // let openSet's background cloud merge land
  check("add: sets has both", sandbox.sets.map((s) => s.key), ["8961-1", "10294-1"]);
  check("add: meta totals from inventory", [sandbox.findSet("10294-1").total_parts, sandbox.findSet("10294-1").total_lots], [10, 3]);
  check("add: inventory registered", sandbox.getInventory("10294-1").lots, 3);
  check("add: counts start at full qty", JSON.parse(sandbox.localStorage.getItem("bf:counts:10294-1")), { "300126-3001-Black": 6, "4211064-3747-Dark_Stone_Grey": 2, "4541538-30385-Transparent_Blue": 2 });
  const insert10294 = dbCalls.filter((c) => c.table === "user_sets" && c.op === "upsert" && c.rows && c.rows.set_num === "10294-1");
  check("add: user_sets row created", insert10294.length, 1);
  const upserts10294 = dbCalls.filter((c) => c.table === "set_parts" && c.op === "upsert" && c.rows[0] && c.rows[0].user_set_id === "us-10294-1");
  check("add: set_parts upserted (3 rows)", upserts10294.length >= 1 && upserts10294[0].rows.length, 3);
  check("add: view opens the new set", sandbox.selectedKeys, ["10294-1"]);
  check("add: items are the new lots", sandbox.items.length, 3);
  check("add: totals", [sandbox.totals().found, sandbox.totals().total, sandbox.totals().done, sandbox.totals().lots], [0, 10, 0, 3]);
  check("add: input cleared + preview hidden", [$("setNumInput").value, $("addSetPreview").hidden], ["", true]);

  // v3.5 — the user_id fix: the set row carries the owner's id, or
  // Supabase refuses it (NOT NULL + RLS) and the cloud stays empty.
  const id8962 = await sandbox.createCloudSet({ set_num: "8962-1", set_name: "Crystal King", total_parts: 100, total_lots: 10 });
  check("userid: set row created", id8962, "us-8962-1");
  const setRow8962 = dbCalls.filter((c) => c.table === "user_sets" && c.op === "upsert" && c.rows && c.rows.set_num === "8962-1").pop();
  check("userid: row carries the owner", setRow8962 && setRow8962.rows.user_id, "u-1");

  // v3.6 — search by name: "Crystal King" returns matches; tapping one
  // runs the normal number lookup for that set.
  invokeHandler = async (name, opts) => {
    if (opts.body.q) {
      return { data: { ok: true, results: [
        { set_num: "8962-1", name: "Crystal King", year: 2010, num_parts: 100, set_img_url: "https://example.test/8962.jpg" },
        { set_num: "8960-1", name: "Thunder Driller", year: 2010, num_parts: 80, set_img_url: "https://example.test/8960.jpg" },
      ] }, error: null };
    }
    if (opts.body.set_num === "8962-1") {
      return { data: { ok: true, cached: true, set: { set_num: "8962-1", name: "Crystal King", year: 2010, num_parts: 100, set_img_url: "https://example.test/8962.jpg" }, inventory: fixtureInv10294, lots: 3, pieces: 10 }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  $("setNumInput").value = "Crystal King";
  await sandbox.lookupSet();
  check("search: results shown", $("addSetResults").hidden, false);
  check("search: two matches", $("addSetResults").children.length, 2);
  check("search: first match name", $("addSetResults").children[0].children[1].children[0].textContent, "Crystal King");
  check("search: first match number", $("addSetResults").children[0].children[1].children[1].textContent.includes("8962-1"), true);
  check("search: message counts matches", $("addSetMsg").textContent.includes("2 matches"), true);
  $("addSetResults").children[0].listeners.click[0]();
  await sleep(10);
  check("search: picking a match fills the number", $("setNumInput").value, "8962-1");
  check("search: picking a match opens the preview", $("addSetPreview").hidden, false);
  check("search: preview is the picked set", sandbox.pendingImport && sandbox.pendingImport.set_num, "8962-1");
  check("search: results hidden after pick", $("addSetResults").hidden, true);

  // A number still goes through the number path (no q in the call).
  invokeHandler = async (name, opts) => ({
    data: { ok: true, cached: false, set: { set_num: "10294-1", name: "Test Ship", year: 2021, num_parts: 10, set_img_url: "https://example.test/set.jpg" }, inventory: fixtureInv10294, lots: 3, pieces: 10 },
    error: null,
  });
  $("setNumInput").value = "10296";
  await sandbox.lookupSet();
  const numCall = dbCalls.filter((c) => c.fn === "import-set").pop();
  check("search: number lookup sends set_num, not q", numCall && numCall.body && numCall.body.set_num, "10296-1");

  // No matches says so plainly.
  invokeHandler = async () => ({ data: { ok: true, results: [] }, error: null });
  $("setNumInput").value = "Zzz No Such Set";
  await sandbox.lookupSet();
  check("search: no matches message", $("addSetMsg").textContent.includes("No sets matched"), true);
  check("search: no matches shows no list", $("addSetResults").hidden, true);

  // v3.6 — My sets rows: name / set number / % complete + thumbnail.
  check("rows: percent of a fresh set", sandbox.setPercent(sandbox.findSet("10294-1")), "0%");
  const counts8961 = sandbox.loadCounts("8961-1");
  counts8961["300126-3001-Black"] = 0; // 16 of 430 found
  sandbox.saveCounts("8961-1", counts8961);
  check("rows: percent after one lot found", sandbox.setPercent(sandbox.findSet("8961-1")), "3%"); // 16/430 = 3.72%, floored (v3.29): 100% only when complete
  sandbox.renderSets();
  const rows8961 = $("setList").children.filter((li) => li.children[1].children[1].textContent === "8961-1");
  check("rows: one row for 8961-1", rows8961.length, 1);
  const row8961 = rows8961[0];
  check("rows: name first", row8961.children[1].children[0].textContent, "Crystal Sweeper");
  check("rows: number second", row8961.children[1].children[1].textContent, "8961-1");
  check("rows: percent third", row8961.children[1].children[2].textContent, "3%");
  const thumb8961 = row8961.children.find((c) => c.className === "set-thumb");
  check("rows: thumbnail present", !!thumb8961, true);
  check("rows: thumbnail is the set image", thumb8961 && thumb8961.src, "https://cdn.rebrickable.com/media/sets/8961-1.jpg");
  check("rows: image fallback is the inventory image", sandbox.setImageUrl({ set_num: "8961-1" }), "https://cdn.rebrickable.com/media/sets/8961-1.jpg");
  // Restore the counts: later tests expect 8961-1 at full qty (0 found).
  const reset8961 = {};
  sandbox.getInventory("8961-1").items.forEach((it) => { reset8961[it.id] = it.qty; });
  sandbox.saveCounts("8961-1", reset8961);
  check("rows: counts restored", sandbox.setPercent(sandbox.findSet("8961-1")), "0%");

  // Card shows the part name for imported lots.
  const card = sandbox.buildCard(sandbox.items[2]);
  const nameDiv = card.children.find((n) => n.className === "partname");
  check("card: part name shown", nameDiv && nameDiv.textContent, "Rock 1 x 1 Crystal 5 Point");

  // Duplicate lookup is refused.
  $("setNumInput").value = "10294-1";
  await sandbox.lookupSet();
  check("dup: already in list", $("addSetMsg").textContent.includes("already in your list"), true);

  // set_not_found (error body in error.context, as supabase-js does on 404).
  invokeHandler = async () => ({
    data: null,
    error: { message: "FunctionsHttpError", context: { ok: false, error: "set_not_found", message: "Rebrickable has no set 99999-1. Check the number — it usually ends in -1." } },
  });
  $("setNumInput").value = "99999";
  await sandbox.lookupSet();
  check("err: set_not_found message", $("addSetMsg").textContent.includes("no set 99999-1"), true);

  // no_api_key (error body in data, as supabase-js does on some statuses).
  invokeHandler = async () => ({
    data: { ok: false, error: "no_api_key", message: "The Rebrickable key isn't set yet — add REBRICKABLE_API_KEY in the Supabase dashboard (Edge Functions > Secrets)." },
    error: { message: "FunctionsHttpError" },
  });
  $("setNumInput").value = "10295";
  await sandbox.lookupSet();
  check("err: no_api_key message", $("addSetMsg").textContent.includes("Rebrickable key"), true);

  // v3.25 — one automatic retry on a gateway failure (no error body):
  // the 75419-1 import died once at the edge after ~35s and worked on
  // a manual retry. First call 502s, second succeeds -> preview.
  let retryCalls = 0;
  invokeHandler = async () => {
    retryCalls++;
    if (retryCalls === 1) return { data: null, error: { message: "Edge Function returned a non-2xx status code" } };
    return { data: { ok: true, cached: false, set: { set_num: "10297-1", name: "Retry Ship", year: 2022, num_parts: 10, set_img_url: "https://example.test/set.jpg" }, inventory: fixtureInv10294, lots: 3, pieces: 10 }, error: null };
  };
  $("setNumInput").value = "10297";
  await sandbox.lookupSet();
  check("retry: gateway 502 retried once", retryCalls, 2);
  check("retry: preview shown after retry", $("addSetPreview").hidden, false);
  check("retry: preview is the retried set", sandbox.pendingImport && sandbox.pendingImport.set_num, "10297-1");

  // A thrown network error also retries once.
  retryCalls = 0;
  invokeHandler = async () => {
    retryCalls++;
    if (retryCalls === 1) throw new Error("network down");
    return { data: { ok: true, cached: false, set: { set_num: "10298-1", name: "Retry Ship 2", year: 2022, num_parts: 10, set_img_url: "https://example.test/set.jpg" }, inventory: fixtureInv10294, lots: 3, pieces: 10 }, error: null };
  };
  $("setNumInput").value = "10298";
  await sandbox.lookupSet();
  check("retry: thrown error retried once", retryCalls, 2);
  check("retry: preview shown after throw-retry", sandbox.pendingImport && sandbox.pendingImport.set_num, "10298-1");

  // Structured errors are NOT retried: set_not_found calls invoke once.
  retryCalls = 0;
  invokeHandler = async () => {
    retryCalls++;
    return { data: null, error: { message: "FunctionsHttpError", context: { ok: false, error: "set_not_found", message: "Rebrickable has no set 99998-1." } } };
  };
  $("setNumInput").value = "99998";
  await sandbox.lookupSet();
  check("retry: set_not_found not retried", retryCalls, 1);
  check("retry: set_not_found message kept", $("addSetMsg").textContent.includes("no set 99998-1"), true);

  // Guest cannot look up.
  sandbox.user = null;
  $("setNumInput").value = "10296";
  await sandbox.lookupSet();
  check("err: guest blocked", $("addSetMsg").textContent.includes("Log in first"), true);
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };

  // Runtime inventory fetch: first call hits the cache table, second is local.
  const before = dbCalls.filter((c) => c.table === "set_inventories").length;
  const inv1 = await sandbox.fetchSetInventory("10305-1");
  check("fetch: inventory returned", inv1 && inv1.lots, 2);
  check("fetch: one table read", dbCalls.filter((c) => c.table === "set_inventories").length - before, 1);
  const inv2 = await sandbox.fetchSetInventory("10305-1");
  check("fetch: second call is cached locally", dbCalls.filter((c) => c.table === "set_inventories").length - before, 1);
  check("fetch: getInventory serves it", sandbox.getInventory("10305-1") === inv2, true);

  // A set known from the cloud (meta in the list) loads through loadSelected.
  sandbox.sets.push({ key: "10305-1", set_num: "10305-1", set_name: "Test Set 2", total_parts: 5, total_lots: 2, user_set_id: "us-10305" });
  sandbox.setSelected(["10305-1"]);
  check("loadSelected: runtime inventory lots shown", sandbox.items.length, 2);
  check("loadSelected: totals", [sandbox.totals().found, sandbox.totals().total], [0, 5]);

  // Combined view across the embedded set and an imported set (v2.0 regression).
  sandbox.setSelected(["8961-1", "10294-1"]);
  check("combined: both sets' lots", sandbox.items.length, 142);
  check("combined: totals", [sandbox.totals().found, sandbox.totals().total, sandbox.totals().lots], [0, 440, 142]);
  check("combined: picker label", doc.getElementById("setPickerBtn").textContent, "Sets: 2 of 3");

  // v3.3 — multi-device login + live sync.
  check("live: channel subscribed on boot", (mockSb._subscribed || 0) >= 1, true);
  check("live: liveChannel set", sandbox.liveChannel !== null, true);

  // Login normalises the email: stray spaces + capitals must not fail it.
  $("authEmail").value = "  JosephVand@Gmail.COM ";
  $("authPassword").value = "secret123";
  mockSb._signInError = null;
  await sandbox.doLogin();
  check("login: email trimmed + lowercased", mockSb._lastSignIn && mockSb._lastSignIn.email, "josephvand@gmail.com");

  // A wrong password says so in plain words — and says a second device is not the cause.
  mockSb._signInError = { message: "Invalid login credentials" };
  await sandbox.doLogin();
  check("login: invalid creds in plain words", $("authMsg").textContent.includes("didn\u2019t match"), true);
  check("login: message clears second-device blame", $("authMsg").textContent.includes("second device"), true);
  mockSb._signInError = null;

  // Forgot password sends a reset link to the normalised email.
  $("authEmail").value = "  JosephVand@Gmail.com ";
  await sandbox.doForgotPassword();
  check("login: reset link to normalised email", mockSb._lastResetEmail, "josephvand@gmail.com");
  check("login: reset message shown", $("authMsg").textContent.includes("Reset link sent"), true);

  // Password-recovery link turns the log-in button into "Set new password".
  await sandbox.handleAuthChange("PASSWORD_RECOVERY", { user: { id: "u-1", email: "josephvand@gmail.com" } });
  check("login: recovery mode on", sandbox.pwSetMode, true);
  check("login: button becomes Set new password", $("loginBtn").textContent, "Set new password");
  $("authPassword").value = "newpass123";
  await sandbox.doLogin();
  check("login: recovery sets new password", mockSb._lastUpdateUser && mockSb._lastUpdateUser.password, "newpass123");
  check("login: recovery mode off after set", sandbox.pwSetMode, false);

  // Show-password toggle flips the field type.
  $("authPassword").type = "password";
  $("pwToggleBtn").listeners.click[0]();
  check("login: show password flips type", $("authPassword").type, "text");
  check("login: toggle button says Hide", $("pwToggleBtn").textContent, "Hide");

  // v3.27 — stay signed in: a saved login restores itself when the app
  // comes back, without asking for the password again.
  // (user is cleared directly, not via applyLoggedOutUI — logging out
  // rebuilds the view around the active set, and these checks must
  // leave the combined view exactly as the later tests expect it.)
  sandbox.user = null;
  sandbox.renderAuth();
  check("stayin: logged-out toggle says Log in / Sign up", $("authToggleBtn").textContent, "Log in / Sign up");
  await sandbox.refreshSessionIfLoggedOut();
  check("stayin: saved session restores the user", sandbox.user && sandbox.user.email, "josephvand@gmail.com");
  check("stayin: restore hides the login button", $("authToggleBtn").hidden, true);
  // No session saved: the re-check leaves the app logged out.
  const realGetSession = mockSb.auth.getSession;
  mockSb.auth.getSession = async () => ({ data: { session: null }, error: null });
  sandbox.user = null;
  sandbox.renderAuth();
  await sandbox.refreshSessionIfLoggedOut();
  check("stayin: no saved session stays logged out", sandbox.user, null);
  mockSb.auth.getSession = realGetSession;
  // Already logged in: the re-check is a no-op and never asks again.
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  let getSessionCalls = 0;
  mockSb.auth.getSession = async () => { getSessionCalls++; return realGetSession(); };
  await sandbox.refreshSessionIfLoggedOut();
  check("stayin: re-check skipped while logged in", getSessionCalls, 0);
  mockSb.auth.getSession = realGetSession;
  // Coming back online re-checks the session when logged out.
  sandbox.user = null;
  sandbox.renderAuth();
  sandbox._winListeners.online();
  await sleep(20);
  check("stayin: online event restores the session", sandbox.user && sandbox.user.email, "josephvand@gmail.com");
  // Coming back to the app re-checks it too.
  sandbox.user = null;
  sandbox.renderAuth();
  doc.listeners["visibilitychange"][0]();
  await sleep(20);
  check("stayin: returning to the app restores the session", sandbox.user && sandbox.user.email, "josephvand@gmail.com");

  // Live sync: a tap on another device arrives without a refresh.
  const meta8961 = sandbox.sets.find((s) => s.key === "8961-1");
  meta8961.user_set_id = "us-8961-1";
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  const foundBefore = sandbox.totals().found;
  setPartsRows = [{ part_key: "300126-3001-Black", qty_remaining: 0 }];
  fireParts({ new: { user_set_id: "us-8961-1", part_key: "300126-3001-Black", qty_remaining: 0 } });
  await sleep(20);
  check("live: remote tap adopted without refresh", sandbox.totals().found - foundBefore, 16);

  // A lot this device changed but hasn't synced yet is never overwritten by a pull.
  const map8961 = sandbox.remainingBySet["8961-1"];
  map8961["4121715-2780-Black"] = 3;
  sandbox.saveCounts("8961-1", map8961);
  sandbox.LS.set("bf:outbox", [{ kind: "part", user_set_id: "us-8961-1", row: { part_key: "4121715-2780-Black", qty_remaining: 3 } }]);
  setPartsRows = [
    { part_key: "300126-3001-Black", qty_remaining: 0 },
    { part_key: "4121715-2780-Black", qty_remaining: 0 },
  ];
  await sandbox.pullRemoteCounts(meta8961);
  check("live: pull keeps pending local lot", sandbox.remainingBySet["8961-1"]["4121715-2780-Black"], 3);
  check("live: pull adopts other lots", sandbox.remainingBySet["8961-1"]["300126-3001-Black"], 0);
  sandbox.LS.set("bf:outbox", []);

  // v3.5 — first contact with cloud rows merges best-of-both per lot
  // (the backfill after the user_id fix): neither device's progress is
  // lost when both hold local-only counts.
  sandbox.mergedThisSession = {};
  sandbox.LS.set("bf:cloudIds", {}); // this device never saved a set row
  const mergeLocal = sandbox.remainingBySet["8961-1"];
  mergeLocal["300126-3001-Black"] = 0; // found here
  mergeLocal["4121715-2780-Black"] = 8; // not found here (full qty)
  sandbox.saveCounts("8961-1", mergeLocal);
  setPartsRows = [
    { part_key: "300126-3001-Black", qty_remaining: 6 }, // cloud: not found
    { part_key: "4121715-2780-Black", qty_remaining: 0 }, // cloud: found
  ];
  const upsertsBefore = dbCalls.filter((c) => c.table === "set_parts" && c.op === "upsert").length;
  await sandbox.ensureCloudSet(meta8961);
  check("merge: keeps local find", sandbox.remainingBySet["8961-1"]["300126-3001-Black"], 0);
  check("merge: adopts cloud find", sandbox.remainingBySet["8961-1"]["4121715-2780-Black"], 0);
  check("merge: merged counts pushed back up", dbCalls.filter((c) => c.table === "set_parts" && c.op === "upsert").length - upsertsBefore >= 1, true);
  check("merge: cloud id recorded", JSON.parse(sandbox.localStorage.getItem("bf:cloudIds"))["8961-1"], "us-8961-1");

  // Already-synced devices keep cloud-wins (so Reset still propagates).
  sandbox.mergedThisSession = {};
  sandbox.LS.set("bf:cloudIds", { "8961-1": "us-8961-1" });
  const mergeLocal2 = sandbox.remainingBySet["8961-1"];
  mergeLocal2["300126-3001-Black"] = 0;
  sandbox.saveCounts("8961-1", mergeLocal2);
  setPartsRows = [{ part_key: "300126-3001-Black", qty_remaining: 6 }];
  const upsertsBefore2 = dbCalls.filter((c) => c.table === "set_parts" && c.op === "upsert").length;
  await sandbox.ensureCloudSet(meta8961);
  check("merge83: cloud adopt never erases local finds", sandbox.remainingBySet["8961-1"]["300126-3001-Black"], 0);
  check("merge83: merged best-of-both pushed back up", dbCalls.filter((c) => c.table === "set_parts" && c.op === "upsert").length - upsertsBefore2, 1);

  // Log out is local-only: the other device stays signed in.
  await sandbox.doLogout();
  check("login: logout scope is local", mockSb._lastSignOut && mockSb._lastSignOut.scope, "local");
  check("live: channel removed on logout", (mockSb._removedChannels || 0) >= 1, true);

  // v3.3.1 BUG REPRO: clicking a password-reset link opens the app, but
  // no "Set new password" form appears. The PASSWORD_RECOVERY event fires
  // during client init, before init() registers its listener — so the
  // app must spot the recovery token in the URL itself at startup.
  sandbox.location.hash = "#access_token=x&refresh_token=y&token_type=bearer&type=recovery";
  sandbox.pwSetMode = false;
  await doc.listeners["DOMContentLoaded"][0](); // boot again, as the reset link does
  check("reset: recovery link opens the reset form", sandbox.pwSetMode, true);
  check("reset: button becomes Set new password", $("loginBtn").textContent, "Set new password");
  $("authPassword").value = "brandnewpass";
  await sandbox.doLogin();
  check("reset: new password set via recovery", mockSb._lastUpdateUser && mockSb._lastUpdateUser.password, "brandnewpass");
  check("reset: hash cleared after password set", replacedUrl, "/bulk-finder/");
  sandbox.location.hash = "";

  // v3.3.2 — Change password while logged in (no email needed): the
  // bypass when Supabase's 2-emails-per-hour budget is spent.
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  sandbox.renderAuth();
  check("changepw: button visible when logged in", $("changePwBtn").hidden, false);
  $("changePwBtn").listeners.click[0]();
  check("changepw: opens set-new-password form", sandbox.pwSetMode, true);
  check("changepw: button becomes Set new password", $("loginBtn").textContent, "Set new password");
  $("authPassword").value = "computer-set-pass";
  mockSb._lastUpdateUser = null;
  await sandbox.doLogin();
  check("changepw: new password set", mockSb._lastUpdateUser && mockSb._lastUpdateUser.password, "computer-set-pass");
  check("changepw: mode off after set", sandbox.pwSetMode, false);
  check("changepw: button visible again after set", $("changePwBtn").hidden, false);

  // v3.4 — mobile drawer: hamburger toggles body.drawer-open; picking a
  // set, the backdrop, or Escape closes it.
  check("drawer: closed at boot", sandbox.document.body.classList.contains("drawer-open"), false);
  $("menuBtn").listeners.click[0]();
  check("drawer: hamburger opens it", sandbox.document.body.classList.contains("drawer-open"), true);
  check("drawer: aria-expanded true", $("menuBtn").attributes["aria-expanded"], "true");
  $("menuBtn").listeners.click[0]();
  check("drawer: hamburger closes it", sandbox.document.body.classList.contains("drawer-open"), false);
  $("menuBtn").listeners.click[0]();
  $("drawerBackdrop").listeners.click[0]();
  check("drawer: backdrop closes it", sandbox.document.body.classList.contains("drawer-open"), false);
  $("menuBtn").listeners.click[0]();
  sandbox.openSet("8961-1");
  check("drawer: picking a set closes it", sandbox.document.body.classList.contains("drawer-open"), false);
  $("menuBtn").listeners.click[0]();
  sandbox.document.listeners.keydown[0]({ key: "Escape" });
  check("drawer: Escape closes it", sandbox.document.body.classList.contains("drawer-open"), false);

  // v3.7 — sidebar order: Add a set above My sets, account controls
  // in a footer at the very bottom. v3.18 — the Reset all button is
  // gone (nobody uses it; it only risked wiping found pieces).
  const html = fs.readFileSync("index.html", "utf8");
  const appJsEarly = fs.readFileSync("app.js", "utf8");
  const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  check("layout: header holds no account controls", ["syncStatus", "logoutBtn", "changePwBtn", "userChip"].some((id) => header.includes(id)), false);
  check("layout: add-a-set above my sets", html.indexOf('id="addSetResults"') < html.indexOf('id="setList"'), true);
  // v3.50 — Custom builds sit below My sets and above Bulk lists; the
  // CSV upload icon sits next to Add a set.
  check("layout: custom builds between my sets and bulk lists", html.indexOf('id="customBuildList"') > html.indexOf('id="setList"') && html.indexOf('id="customBuildList"') < html.indexOf('id="bulkList"'), true);
  check("layout: csv upload sits next to add a set", html.indexOf('id="csvUploadBtn"') > html.indexOf('id="setNumInput"') && html.indexOf('id="csvUploadBtn"') < html.indexOf('id="addSetResults"'), true);
  check("layout: reset button is gone", html.includes('id="resetBtn"'), false);
  check("layout: no resetAll wiring left", appJsEarly.includes("resetAll"), false);
  check("layout: account footer at the very bottom", html.indexOf('id="setList"') < html.indexOf('sidebar-footer') && html.indexOf('sidebar-footer') < html.indexOf('id="syncStatus"'), true);
  // v3.18 — the sync pill stays in the DOM (hidden) so the status
  // writer keeps working, but nothing shows it in the sidebar.
  check("layout: sync pill is hidden, not removed", html.includes('id="syncStatus"') && html.includes('id="syncStatus" class="sync-status" hidden'), true);
  check("layout: sync still writes status", sandbox.updateSyncStatus(), undefined);
  const css = fs.readFileSync("styles.css", "utf8");
  check("layout: sidebar is a flex column", css.includes("display: flex;\n  flex-direction: column;"), true);
  check("layout: footer pins to the bottom", css.includes(".sidebar-footer") && css.includes("margin-top: auto;"), true);


  // v3.8 — stud-pickup sound: toggle in the header, plays on found only.
  check("sound: on by default", sandbox.soundOn, true);
  check("sound: button shows speaker", $("soundToggleBtn").textContent, "🔊");
  check("sound: clip is the bundled base64 audio", sandbox.studSound && sandbox.studSound.src.indexOf("data:audio/mpeg;base64,") === 0, true);
  const item0 = sandbox.items.find((it) => sandbox.remOf(it) > 0);
  const remBefore = sandbox.remOf(item0);
  const playedBefore = sandbox.studSound.playCount;
  sandbox.changeRemaining(item0, -1);
  check("sound: minus plays the clip", sandbox.studSound.playCount, playedBefore + 1);
  sandbox.changeRemaining(item0, +1);
  check("sound: undo plays nothing", sandbox.studSound.playCount, playedBefore + 1);
  $("soundToggleBtn").listeners.click[0]();
  check("sound: toggle mutes", sandbox.soundOn, false);
  check("sound: button shows muted speaker", $("soundToggleBtn").textContent, "🔇");
  check("sound: choice saved", sandbox.localStorage.getItem("bf:soundOn"), "false");
  sandbox.changeRemaining(item0, -1);
  check("sound: muted minus plays nothing", sandbox.studSound.playCount, playedBefore + 1);
  $("soundToggleBtn").listeners.click[0]();
  check("sound: toggle unmutes", sandbox.soundOn, true);
  sandbox.changeRemaining(item0, +1); // restore the lot to where it was
  check("sound: counts restored", sandbox.remOf(item0), remBefore);

  // v3.43 — the three-tier system is gone: one flat list, one grid,
  // in the chosen sort order (default smallest to largest).
  sandbox.setSelected(["8961-1", "10294-1"]);
  while (sandbox.viewPending.length) sandbox.renderNextChunk(); // v3.30: batches render on scroll, drain them to see every card
  const banners = $("setView").children.filter((n) => n.className && n.className.indexOf("tier-banner") === 0).map((n) => n.textContent);
  check("tiers: no tier banners in the combined view", banners, []);
  check("tiers: no per-set heading in the combined view", $("setView").children.some((n) => n.className === "set-heading"), false);
  const grids = $("setView").children.filter((n) => n.className === "card-grid");
  check("tiers: one grid holds the combined view", grids.length, 1);
  // A merged card (dataset.key "merged|part|colour") spans both sets,
  // or a single-set card belongs to one — either way the one grid must
  // hold pieces from both sets.
  const grid2Sets = {};
  grids[0].children.forEach((c) => {
    const key = c.dataset.key || "";
    if (key.indexOf("merged|") === 0) {
      const m = sandbox.viewList().find((it) => sandbox.partKeyOf(it) === key.slice("merged|".length));
      if (m) m.lots.forEach((l) => { grid2Sets[l.setKey] = true; });
    } else {
      grid2Sets[key.split("|")[0]] = true;
    }
  });
  check("tiers: the one grid holds both sets", grid2Sets["8961-1"] && grid2Sets["10294-1"], true);
  // Single-set view is the same: no banners, no set tags.
  sandbox.setSelected(["8961-1"]);
  const singleBanners = $("setView").children.filter((n) => n.className && n.className.indexOf("tier-banner") === 0).map((n) => n.textContent);
  check("tiers: single set shows no tier banners", singleBanners, []);
  check("tiers: single set cards carry no set tag", $("setView").children.filter((n) => n.className === "card-grid").some((g) => g.children.some((c) => c.children.some((d) => d.className === "set-tag"))), false);

  // v3.9 — the fold follows lots still left: 2+ open lots keeps a section.
  const inv8961 = sandbox.getInventory("8961-1");
  const foldMap = {};
  inv8961.items.forEach((it) => { foldMap[it.id] = it.qty; });
  const wheels = inv8961.items.filter((it) => it.cat === "Wheels and Tyres");
  wheels.slice(1).forEach((it) => { foldMap[it.id] = 0; }); // one lot left
  const plates = inv8961.items.filter((it) => it.cat === "Plates");
  plates.slice(2).forEach((it) => { foldMap[it.id] = 0; }); // two lots left
  inv8961.items.forEach((it) => {
    if (["Small pieces", "Technic Axles", "Technic Bricks", "Technic Pins / Bushes"].indexOf(it.cat) >= 0) foldMap[it.id] = 0;
  });
  sandbox.saveCounts("8961-1", foldMap);
  sandbox.setSelected(["8961-1"]); // reloads counts, rebuilds the fold and dropdowns
  const openWheels = sandbox.items.find((it) => it.cat === "Wheels and Tyres" && sandbox.remOf(it) > 0);
  check("fold: one lot left keeps its own place (v3.88)", sandbox.displayCat(openWheels), "Wheels and Tyres");
  const doors = sandbox.items.filter((it) => it.cat === "Windows and Doors");
  check("fold: three lots left in Windows and Doors keeps its section", doors.every((it) => sandbox.displayCat(it) === "Windows and Doors"), true);
  check("fold: two lots left in Plates keeps its section", sandbox.displayCat(sandbox.items.find((it) => it.cat === "Plates" && sandbox.remOf(it) > 0)), "Plates");
  check("fold: Bricks fully open keeps its section", sandbox.displayCat(sandbox.items.find((it) => it.cat === "Bricks")), "Bricks");
  const typeVals = $("typeSelect").children.map((o) => o.value);
  check("dropdown: fully found raw categories get no entry (v3.89 Small stays via other 1-wide lots)", ["Technic Axles", "Technic Bricks", "Technic Pins / Bushes"].some((c) => typeVals.includes(c)), false);
  check("dropdown: Wheels and Tyres keeps entry (v3.88)", typeVals.includes("Wheels and Tyres"), true);
  check("dropdown: Windows and Doors still listed", typeVals.includes("Windows and Doors"), true);
  check("dropdown: no type shows 0 left", $("typeSelect").children.map((o) => o.textContent).some((t) => t.indexOf(" 0 left") >= 0), false);
  // Live fold: finding one of the three Windows and Doors lots keeps it
  // (two lots left); finding a second (one lot left) folds it.
  const doorLot = sandbox.items.find((it) => it.cat === "Windows and Doors" && sandbox.remOf(it) > 0);
  sandbox.changeRemaining(doorLot, -1);
  check("fold: live tap keeps Windows and Doors at two lots", sandbox.displayCat(doorLot), "Windows and Doors");
  sandbox.rebuildTypeSelect(); // the stub DOM has no card, so updateCardUI returns before rebuilding
  check("dropdown: live tap keeps Windows and Doors", $("typeSelect").children.map((o) => o.value).includes("Windows and Doors"), true);
  const doorLot2 = sandbox.items.find((it) => it.cat === "Windows and Doors" && sandbox.remOf(it) > 0);
  sandbox.changeRemaining(doorLot2, -1);
  check("fold: second live tap keeps Windows and Doors (v3.88)", sandbox.displayCat(doorLot2), "Windows and Doors");
  sandbox.rebuildTypeSelect();
  check("dropdown: second live tap keeps Windows and Doors (v3.88)", $("typeSelect").children.map((o) => o.value).includes("Windows and Doors"), true);
  // Colour dropdown: a family with nothing left gets no entry either.
  const colourMap = {};
  inv8961.items.forEach((it) => { colourMap[it.id] = it.qty; });
  const lastFam = $("colourSelect").children[$("colourSelect").children.length - 1].value;
  inv8961.items.forEach((it) => { if (sandbox.familyOf(it) === lastFam) colourMap[it.id] = 0; });
  sandbox.saveCounts("8961-1", colourMap);
  sandbox.setSelected(["8961-1"]);
  check("dropdown: fully found colour gets no entry", $("colourSelect").children.map((o) => o.value).includes(lastFam), false);
  // v3.9 — a dead photo shows the part number instead of a blank box
  // (Part 85418's plain-http Peeron photo is blocked as mixed content).
  const deadCard = sandbox.buildCard(sandbox.items.find((it) => it.id === "85418-85418-White"));
  const deadPhoto = deadCard.children.find((n) => n.className === "photo");
  const deadImg = deadPhoto.children[0];
  check("photo: no fallback while the image loads", deadPhoto.children.some((n) => n.className === "photo-fallback"), false);
  // v3.53 — the card leads with BrickLink's photo now (the Peeron
  // photo is plain http, blocked as mixed content, so it was dead on
  // arrival): the first error tries the stored photo next.
  check("photo: card leads with the BrickLink photo", deadImg.src, 'https://img.bricklink.com/ItemImage/PN/0/8961stk01.png');
  deadImg.listeners.error[0](); // BrickLink dead: tries the stored photo
  check("photo: dead image tries the stored photo next", deadImg.src, 'http://media.peeron.com/pics/inv/custpics/thumbs/85418.1246725805.jpg');
  check("photo: no part-number text while the fallback loads", deadPhoto.children.some((n) => n.className === "photo-fallback"), false);
  deadImg.listeners.error[0](); // stored dead too: hides + shows the part number
  check("photo: dead image hides", deadImg.style.display, "none");
  check("photo: fallback shows the part number", deadPhoto.children.some((n) => n.className === "photo-fallback" && n.textContent === "Part 85418"), true);
  check("layout: photo fallback styled", css.includes(".photo-fallback"), true);
  // Restore full counts and the combined selection.
  const fullMap = {};
  inv8961.items.forEach((it) => { fullMap[it.id] = it.qty; });
  sandbox.saveCounts("8961-1", fullMap);
  sandbox.setSelected(["8961-1", "10294-1"]);

  // v3.9 — no "Starter set" heading or blurb in the sidebar.
  check("layout: no Starter set heading", html.includes("<h3>Starter set</h3>"), false);
  check("layout: no starter-set blurb", html.includes("The full 139-lot, 430-piece list"), false);
  check("layout: noSetsMsg names no starter set", html.includes("or use the starter set"), false);
  check("layout: empty state names no starter set", html.includes("Add the starter set"), false);
  check("layout: seed button still present", html.includes('id="seedBtn"'), true);
  check("layout: old-progress button still present", html.includes('id="importSeedBtn"'), true);

  // v3.10 — grid columns use minmax(0, 1fr) so a 500px part photo can't
  // stretch its column and run the grid off the right edge (tier 2).
  check("grid: 5 columns use minmax(0, 1fr)", css.includes("repeat(var(--bf-cols, 5), minmax(0, 1fr))"), true);
  check("grid: 3 columns use minmax(0, 1fr)", css.includes("repeat(var(--bf-cols, 3), minmax(0, 1fr))"), true);
  check("grid: 2 columns use minmax(0, 1fr)", css.includes("repeat(var(--bf-cols, 2), minmax(0, 1fr))"), true);
  check("grid: no bare 5-column 1fr left", css.includes("repeat(5, 1fr)"), false);
  check("grid: no bare 3-column 1fr left", css.includes("repeat(3, 1fr)"), false);
  check("grid: no bare 2-column 1fr left", css.includes("repeat(2, 1fr)"), false);
  check("grid: card can shrink below its content", /\.card \{[^}]*min-width: 0/.test(css), true);
  check("grid: photo cap still 110px", css.includes("max-height: 110px"), true);

  // v3.11 — a refresh keeps the view; a new day resets to the defaults.
  // Custom view: Done + one set + a type + a colour, saved.
  sandbox.statusFilter = 'done';
  sandbox.typeFilter = 'Bricks';
  sandbox.colourFilter = 'Black';
  sandbox.setSelected(["8961-1"]);
  sandbox.saveViewState();
  const countsBefore = JSON.stringify(sandbox.loadCounts("8961-1"));
  // "Refresh": wipe the in-memory view, then restore it from storage.
  sandbox.statusFilter = 'needed'; sandbox.typeFilter = 'all'; sandbox.colourFilter = 'all';
  check("view: same-day restore returns true", sandbox.loadViewState(), true);
  check("view: refresh keeps the status", sandbox.statusFilter, 'done');
  check("view: refresh keeps the type", sandbox.typeFilter, 'Bricks');
  check("view: refresh keeps the colour", sandbox.colourFilter, 'Black');
  check("view: selection still saved", sandbox.LS.get('bf:selectedSets'), ["8961-1"]);
  check("view: refresh does not touch the counts", JSON.stringify(sandbox.loadCounts("8961-1")), countsBefore);
  // A new day: stamp the saved view with yesterday's date.
  const d0 = new Date(); d0.setDate(d0.getDate() - 1);
  const p0 = (n) => (n < 10 ? '0' : '') + n;
  const yesterday = d0.getFullYear() + '-' + p0(d0.getMonth() + 1) + '-' + p0(d0.getDate());
  sandbox.LS.set('bf:view', { date: yesterday, status: 'done', type: 'Bricks', colour: 'Black' });
  check("view: new-day restore returns false", sandbox.loadViewState(), false);
  check("view: new day resets the status", sandbox.statusFilter, 'needed');
  check("view: new day resets the type", sandbox.typeFilter, 'all');
  check("view: new day resets the colour", sandbox.colourFilter, 'all');
  check("view: new day does not touch the counts", JSON.stringify(sandbox.loadCounts("8961-1")), countsBefore);
  // The new-day selection reset: every set open, and the fresh view saved.
  sandbox.selectAllSets(true);
  check("view: new day selects all sets", sandbox.selectedKeys, ["8961-1", "10294-1"]);
  check("view: new-day view saved for today", sandbox.LS.get('bf:view').date, sandbox.todayStr());
  check("view: new-day view is the default", sandbox.LS.get('bf:view').status, 'needed');
  // Static: Still needed is the default button.
  check("view: Still needed is the default button", html.includes('<button class="filter-btn active" data-filter="needed">'), true);
  check("view: All is not the default button", html.includes('<button class="filter-btn active" data-filter="all">'), false);

  // v3.12 — dead photos fall back to BrickLink; the set tag is gone.
  // Why the photos were missing: LEGO's CDN has no 192x192 element
  // photo for those element ids (all 404), and 85418's Peeron photo is
  // plain http, blocked as mixed content. The fallback is BrickLink's
  // photo of the same part in the same colour (all verified 200).
  const fb = (setKey, cat, colour, id) => sandbox.fallbackImg({ setKey, cat, colour, id });
  check("photo: 2456 White falls back to BrickLink", fb('8960-1', 'Bricks', 'White', '6552122-2456-White'), 'https://img.bricklink.com/ItemImage/PN/1/2456.png');
  check("photo: 43093 Bright Blue falls back to BrickLink", fb('8960-1', 'Technic Pins', 'Blue', '4309323-43093-Bright_Blue'), 'https://img.bricklink.com/ItemImage/PN/7/43093.png');
  check("photo: 6587 Dark Grey falls back to BrickLink", fb('8960-1', 'Technic Axles', 'Dark Grey', '6587199-6587-Dark_Stone_Grey'), 'https://img.bricklink.com/ItemImage/PN/85/6587.png');
  check("photo: 3749 Tan falls back to BrickLink", fb('8962-1', 'Technic Pins', 'Tan', '65625-3749-Brick_Yellow'), 'https://img.bricklink.com/ItemImage/PN/2/3749.png');
  check("photo: 48183 Light Grey falls back to BrickLink", fb('8962-1', 'Plates', 'Light Grey', '48183-48183-Medium_Stone_Grey'), 'https://img.bricklink.com/ItemImage/PN/86/48183.png');
  check("photo: 84682 sticker sheet falls back to the set sheet", fb('8960-1', 'Stickers', 'No Color Any Color', '4542503-84682-No_Color_Any_Color'), 'https://img.bricklink.com/ItemImage/PN/0/8960stk01.png');
  const item85418 = sandbox.items.find((it) => sandbox.partNumOf(it) === '85418');
  check("photo: 85418 (real lot) falls back to the set sheet", sandbox.fallbackImg(item85418), 'https://img.bricklink.com/ItemImage/PN/0/8961stk01.png');
  check("photo: unknown colour has no fallback", fb('8961-1', 'Bricks', 'Magenta', 'x-1234-Unknown_Colour'), '');
  check("photo: Magenta now resolves via the LEGO colour", fb('8961-1', 'Bricks', 'Magenta', 'x-1234-Magenta'), 'https://img.bricklink.com/ItemImage/PN/71/1234.png');
  check("photo: fallback uses the exact colour, not the family", fb('8961-1', 'Bricks', 'Trans-Red', '3000841-30008-Transparent_Red'), 'https://img.bricklink.com/ItemImage/PN/17/30008.png');
  // The set tag is gone from combined-view cards.
  sandbox.setSelected(["8961-1", "10294-1"]);
  const card0 = sandbox.buildCard(sandbox.items[0]);
  check("tag: no set tag on a combined-view card", card0.children.some((c) => c.className && c.className.split(" ").includes("set-tag")), false);
  check("tag: set-tag code is gone", appJsEarly.includes("set-tag"), false);

  // v3.13 — a sign-in / session restore must not collapse the view.
  // This was the real refresh bug: init() restored the view, then the
  // Supabase session-restore event fired handleAuthChange, which called
  // openSet(activeSetKey) and collapsed a combined view to one set.
  check("auth: view is marked restored after init", sandbox.viewRestored, true);
  sandbox.setSelected(["8961-1", "10294-1"]);
  sandbox.statusFilter = 'done';
  sandbox.saveViewState();
  await sandbox.handleAuthChange('SIGNED_IN', { user: sandbox.user });
  check("auth: session restore keeps all sets open", sandbox.selectedKeys, ["8961-1", "10294-1"]);
  check("auth: session restore keeps the status filter", sandbox.statusFilter, 'done');
  check("auth: session restore does not rewrite the saved selection", sandbox.LS.get('bf:selectedSets'), ["8961-1", "10294-1"]);
  // And when nothing is open, a session restore opens the active set.
  sandbox.selectedKeys = [];
  await sandbox.handleAuthChange('SIGNED_IN', { user: sandbox.user });
  check("auth: session restore opens a set when none is open", sandbox.selectedKeys, [sandbox.activeSetKey]);

  // v3.15 — the popup is a 3D model, not a carousel. Tap a photo and
  // the part pops up as a live LDraw model (Three.js), most of the
  // screen, so a piece he doesn't recognise yet can be spun around
  // and studied. The photo on the card is the reference, the popup is
  // the model. The model itself lives in model3d.js — here the real
  // show3DModel runs (no WebGL in the harness: window is absent, so
  // it resolves the part + colour and stops), and the viewer state is
  // what the checks read.
  // The combined view is rebuilt by setSelected; the v3.13 test above
  // just left it on 8961-1 + 10294-1, so re-select 8961-1 first.
  sandbox.setSelected(["8961-1"]);
  const item2456 = { setKey: '8960-1', cat: 'Bricks', colour: 'White', dim: 'Brick 2 x 6', qty: 3, id: '6552122-2456-White', img: 'https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/6552122.jpg' };
  check("viewer: 2456 is Brick 2 x 6, not 1 x 6 x 5", item2456.dim, 'Brick 2 x 6');
  // Colour codes are LDraw's own (from ldcfgalt.ldr, the file the 3D
  // loader reads) — not the Rebrickable ids: Trans-Orange is 57, not
  // 182; the greys are the bluish greys, 71/72.
  check("viewer: LDraw colour White is 15", sandbox.LDRAW_COLOUR['White'], 15);
  check("viewer: LDraw colour Trans-Blue is 33", sandbox.LDRAW_COLOUR['Trans-Blue'], 33);
  check("viewer: LDraw colour Trans-Orange is 57, not Rebrickable 182", sandbox.LDRAW_COLOUR['Trans-Orange'], 57);
  check("viewer: LDraw colour Dark Grey is 72, the bluish grey", sandbox.LDRAW_COLOUR['Dark Grey'], 72);
  check("viewer: LDraw colour Trans-Brown is 40 (Trans_Black)", sandbox.LDRAW_COLOUR['Trans-Brown'], 40);
  sandbox.openViewer(item2456);
  check("viewer: opens with the part label", sandbox.$('lightboxLabel').textContent, 'Part 2456 — White');
  check("viewer: lightbox unhidden", sandbox.$('lightbox').hidden, false);
  check("viewer: model asked for part 2456", sandbox.viewerPart, '2456');
  check("viewer: model asked for in White (LDraw 15)", sandbox.viewerColourCode, 15);
  sandbox.closeViewer();
  check("viewer: close hides the lightbox", sandbox.$('lightbox').hidden, true);
  check("viewer: close clears the state", sandbox.viewerItem, null);
  check("viewer: close clears the part", sandbox.viewerPart, null);
  // An unknown colour falls back to dark grey (72) — shape, not shade.
  const itemUnknown = { setKey: '8961-1', cat: 'Bricks', colour: 'Magenta', dim: 'Brick 2 x 4', qty: 1, id: 'x-3001-Magenta', img: 'https://example.com/3001.jpg' };
  sandbox.openViewer(itemUnknown);
  check("viewer: unknown colour falls back to dark grey", sandbox.viewerColourCode, 72);
  sandbox.closeViewer();
  // The photo opens the viewer; the counter buttons do not.
  const card2456 = sandbox.buildCard(item2456);
  const photo2456 = card2456.children.find((n) => n.className === 'photo');
  check("viewer: card photo is clickable", photo2456.listeners.click && photo2456.listeners.click.length, 1);
  photo2456.listeners.click[0]();
  check("viewer: tapping the photo opens it", sandbox.$('lightbox').hidden, false);
  check("viewer: tapping the photo asked for part 2456", sandbox.viewerPart, '2456');
  sandbox.closeViewer();
  const counter2456 = card2456.children.find((n) => n.className.split(' ').includes('counter'));
  const minus2456 = counter2456.children[0];
  check("viewer: counter minus still changes the count, not the viewer", sandbox.remOf(item2456), item2456.qty);
  minus2456.listeners.click[0]();
  check("viewer: minus tap did not open the viewer", sandbox.$('lightbox').hidden, true);
  check("viewer: minus tap found one piece", sandbox.remOf(item2456), item2456.qty - 1);
  sandbox.changeRemaining(item2456, +1); // restore

  // v3.16 — background 3D preload: after a set is added, every part's
  // geometry downloads behind the scenes so tapping a photo is instant
  // later. The parts list shows at once; the 3D catches up. A tap
  // while it's still downloading says so in the popup — that line lives
  // in model3d.js (no WebGL in this harness, verified by reading it).
  const preloadCalls = [];
  sandbox.BulkFinder3D = {
    queuePreload(items, cb) { preloadCalls.push({ items, cb }); return items.length; },
    preloadState() { return { running: true, done: 3, total: 10 }; },
  };
  sandbox.INVENTORIES['test-1'] = { items: [
    { id: '300126-3001-Black', qty: 2, colour: 'Black', cat: 'Bricks' },
    { id: '300127-3001-Black', qty: 1, colour: 'Black', cat: 'Bricks' }, // same part+colour: queued once
    { id: '300128-3001-Red', qty: 1, colour: 'Red', cat: 'Bricks' }, // same part, other colour: queued
    { id: '300129-3004-Magenta', qty: 1, colour: 'Magenta', cat: 'Bricks' }, // unknown colour -> 72
  ] };
  sandbox.start3DPreload('test-1');
  check("preload: queues one job per set", preloadCalls.length, 1);
  check("preload: dedupes the same part+colour", preloadCalls[0].items.length, 3);
  check("preload: same part in another colour is a second job", preloadCalls[0].items.filter((i) => i.part === '3001').length, 2);
  check("preload: unknown colour falls back to dark grey", preloadCalls[0].items.find((i) => i.part === '3004').colour, 72);
  // Progress marks the part ready and updates the sidebar line.
  preloadCalls[0].cb(3, 10, true, '3001:0', 'test-1');
  check("preload: progress marks the part ready", sandbox.ready3DKeys('test-1'), ['3001:0']);
  check("preload: sidebar shows the download count", sandbox.$('preloadStatus').textContent, '3D models downloading: 3/10');
  check("preload: sidebar line is visible while downloading", sandbox.$('preloadStatus').hidden, false);
  // A part already marked ready is skipped on the next run.
  preloadCalls.length = 0;
  sandbox.start3DPreload('test-1');
  check("preload: ready parts are not queued again", preloadCalls[0].items.length, 2);
  check("preload: ready part is not in the queue", preloadCalls[0].items.some((i) => i.part === '3001' && i.colour === 0), false);
  // When the 3D module is not loaded yet, the set waits instead of failing.
  delete sandbox.BulkFinder3D;
  preloadCalls.length = 0;
  sandbox.start3DPreload('test-1');
  check("preload: waits for the 3D module instead of failing", preloadCalls.length, 0);
  // Done state: the line says ready, and hides when there is nothing to show.
  sandbox.BulkFinder3D = { queuePreload(items, cb) { preloadCalls.push({ items, cb }); return items.length; }, preloadState() { return { running: false, done: 10, total: 10 }; } };
  sandbox.updatePreloadStatus();
  check("preload: sidebar says ready when done", sandbox.$('preloadStatus').textContent, '3D models ready: 10/10');
  sandbox.BulkFinder3D = { queuePreload(items, cb) { return 0; }, preloadState() { return { running: false, done: 0, total: 0 }; } };
  sandbox.updatePreloadStatus();
  check("preload: sidebar line hides with nothing to show", sandbox.$('preloadStatus').hidden, true);

  // v3.18 — tiers for imported sets: the import function stores
  // tier 2 on every lot, so 8960-1/8962-1 had no Tier 1 or Tier 3.
  // deriveTier re-tiers those sets at load; 8961-1's hand tiers stay.
  check("tiers: crystal 30385 is tier 2 (his audit call)", sandbox.deriveTier({ id: "x-30385-Trans-Blue", cat: "Minifig / Accessories", colour: "Trans-Blue" }), 2);
  check("tiers: rock monster 64786 is tier 3", sandbox.deriveTier({ id: "x-64786-Trans-Blue", cat: "Minifig / Accessories", colour: "Trans-Blue" }), 3);
  check("tiers: minifig head 64881 is tier 3", sandbox.deriveTier({ id: "x-64881-Yellow", cat: "Minifig / Accessories", colour: "Yellow" }), 3);
  check("tiers: drill-arm joint 48169 is tier 3", sandbox.deriveTier({ id: "x-48169-Dark_Stone_Grey", cat: "Technic Bricks", colour: "Dark Grey" }), 3);
  check("tiers: sticker sheet is tier 3", sandbox.deriveTier({ id: "x-84682-White", cat: "Stickers", colour: "" }), 3);
  check("tiers: plain brick in a bulk colour is tier 1", sandbox.deriveTier({ id: "x-3001-Black", cat: "Bricks", colour: "Black" }), 1);
  check("tiers: plate in a bulk colour is tier 1", sandbox.deriveTier({ id: "x-3020-White", cat: "Plates", colour: "White" }), 1);
  check("tiers: odd Technic part stays tier 2", sandbox.deriveTier({ id: "x-32018-Black", cat: "Technic Bricks", colour: "Black" }), 3);
  check("tiers: 8961-1 has real tiers, untouched", sandbox.inventoryHasRealTiers(sandbox.getInventory("8961-1")), true);
  const allTier2 = { set: "test-2", lots: 2, pieces: 3, items: [
    { id: "a-3001-Black", qty: 2, tier: 2, cat: "Bricks", colour: "Black" },
    { id: "b-64786-Trans-Blue", qty: 1, tier: 2, cat: "Minifig / Accessories", colour: "Trans-Blue" },
  ] };
  check("tiers: all-tier-2 set counts as un-tiered", sandbox.inventoryHasRealTiers(allTier2), false);
  sandbox.INVENTORIES["test-2"] = allTier2;
  sandbox.sets.push({ key: "test-2", set_num: "test-2", name: "Test 2", total_parts: 3, total_lots: 2 });
  sandbox.setSelected(["test-2"]);
  check("tiers: imported brick re-tiered to 1", sandbox.items.find((it) => it.id === "a-3001-Black").tier, 1);
  check("tiers: imported rock monster re-tiered to 3", sandbox.items.find((it) => it.id === "b-64786-Trans-Blue").tier, 3);
  sandbox.setSelected(["8961-1"]);
  check("tiers: 8961-1 hand tier kept (3001 stays 1)", sandbox.items.find((it) => it.id === "300126-3001-Black").tier, 1);
  check("tiers: 8961-1 hand tier kept (41669 stays 3)", sandbox.items.find((it) => it.id === "4281515-41669-Bright_Orange").tier, 3);

  // v3.18 — phone back button: opening the viewer pushes a history
  // entry; closing pops it; a popstate with the viewer open closes it.
  // The viewer calls BulkFinder3D.show, so stub it here (the v3.16
  // stubs above only carry queuePreload/preloadState).
  sandbox.BulkFinder3D = { show() {}, hide() {}, queuePreload(items, cb) { return 0; }, preloadState() { return { running: false, done: 0, total: 0 }; } };
  const histCalls = [];
  sandbox.window.history = { pushState(s) { histCalls.push(["push", s]); }, back() { histCalls.push(["back"]); }, replaceState(state, title, url) { replacedUrl = url; } };
  sandbox.openViewer(item2456);
  check("back: opening the viewer pushes a history entry", histCalls.some((c) => c[0] === "push" && c[1] && c[1].bf3d === true), true);
  sandbox.closeViewer();
  check("back: closing the viewer pops the entry", histCalls.some((c) => c[0] === "back"), true);
  sandbox.openViewer(item2456);
  const backsBeforePop = histCalls.filter((c) => c[0] === "back").length;
  sandbox._winListeners.popstate();
  check("back: popstate closes the viewer", sandbox.$("lightbox").hidden, true);
  check("back: popstate clears the viewer state", sandbox.viewerItem, null);
  check("back: popstate does not go back a second time", histCalls.filter((c) => c[0] === "back").length, backsBeforePop);

  // v3.18 — backdrop: a tap on the dark area closes the viewer, but
  // a tap on the model box (orbit) or on a button does not.
  const lb = sandbox.$("lightbox");
  const backdropHandler = lb.listeners.click[0];
  const modelBox = sandbox.$("model3d");
  const canvas = new StubEl("canvas");
  modelBox.children.push(canvas);
  // StubEl has no DOM contains(); the app guards on it, so stub it here.
  modelBox.contains = function (el) { return el === canvas; };
  sandbox.openViewer(item2456);
  backdropHandler({ target: lb });
  check("backdrop: tap on the dark frame closes", sandbox.$("lightbox").hidden, true);
  sandbox.openViewer(item2456);
  backdropHandler({ target: canvas });
  check("backdrop: tap on the model box stays open", sandbox.$("lightbox").hidden, false);
  const presetBtn = new StubEl("button");
  backdropHandler({ target: presetBtn });
  check("backdrop: tap on a preset button stays open", sandbox.$("lightbox").hidden, false);
  sandbox.closeViewer();
  // The X is red now, so it reads as the way out.
  const css2 = fs.readFileSync("styles.css", "utf8");
  check("backdrop: close button is red", css2.includes(".lightbox-close") && css2.includes("background: #d32f2f;"), true);

  // v3.18 — minifig fallback (model3d.js): the Power Miners heads /
  // torso / legs have no .dat of their own, so they render as the
  // standard minifig component in the lot's colour.
  const m3d = fs.readFileSync("model3d.js", "utf8");
  check("minifig: head 64881 falls back to standard head 3626", m3d.includes("'64881': '3626'"), true);
  check("minifig: torso 76382 falls back to standard torso 973", m3d.includes("'76382': '973'"), true);
  check("minifig: legs 85107 fall back to standard legs 970", m3d.includes("'85107': '970'"), true);
  check("minifig: rock monster 64786 has no fallback (no equivalent)", m3d.includes("'64786'"), false);
  check("minifig: jsDelivr-blocked files fall back to GitHub raw", m3d.includes("LIB_RAW"), true);

  // v3.19 — minikit jingle: the tap that finishes a lot (1 left -> 0)
  // plays the jingle instead of the stud tick; undo plays nothing;
  // the same header toggle silences it. Completion is per lot in its
  // own set — the same part need not be finished in the other sets.
  check("minikit: clip is the bundled base64 audio", sandbox.minikitSound && sandbox.minikitSound.src.indexOf("data:audio/mpeg;base64,") === 0, true);
  const lotA = sandbox.items.filter((it) => sandbox.remOf(it) > 1).sort((a, b) => sandbox.remOf(a) - sandbox.remOf(b))[0] || sandbox.items.find((it) => sandbox.remOf(it) === 1);
  check("minikit: a finishable lot exists", !!lotA, true);
  while (sandbox.remOf(lotA) > 1) sandbox.changeRemaining(lotA, -1); // stud ticks on the way down
  const studBefore = sandbox.studSound.playCount;
  const miniBefore = sandbox.minikitSound.playCount;
  sandbox.changeRemaining(lotA, -1); // the finishing tap: 1 -> 0
  check("minikit: finishing a lot plays the jingle", sandbox.minikitSound.playCount, miniBefore + 1);
  check("minikit: finishing tap skips the stud tick", sandbox.studSound.playCount, studBefore);
  check("minikit: lot is done", sandbox.remOf(lotA), 0);
  sandbox.changeRemaining(lotA, +1); // undo: back to 1 left
  check("minikit: undo plays no jingle", sandbox.minikitSound.playCount, miniBefore + 1);
  check("minikit: undo plays no stud either", sandbox.studSound.playCount, studBefore);
  sandbox.changeRemaining(lotA, -1); // finish it again
  check("minikit: finishing again plays the jingle again", sandbox.minikitSound.playCount, miniBefore + 2);
  // Muted: the same toggle silences the jingle too.
  $("soundToggleBtn").listeners.click[0]();
  const lotB = sandbox.items.filter((it) => it !== lotA && sandbox.remOf(it) > 1).sort((a, b) => sandbox.remOf(a) - sandbox.remOf(b))[0] || sandbox.items.find((it) => it !== lotA && sandbox.remOf(it) === 1);
  check("minikit: a second finishable lot exists", !!lotB, true);
  while (sandbox.remOf(lotB) > 1) sandbox.changeRemaining(lotB, -1);
  const miniMutedBefore = sandbox.minikitSound.playCount;
  sandbox.changeRemaining(lotB, -1);
  check("minikit: muted finishing tap plays nothing", sandbox.minikitSound.playCount, miniMutedBefore);
  $("soundToggleBtn").listeners.click[0]();
  check("minikit: toggle back on", sandbox.soundOn, true);

  // v3.20 — the set picker shows titles only; the number stays in
  // the My sets list below (see the v3.6 rows checks).
  sandbox.renderSetPicker();
  const pickerLabels = [...$("setPickerList").children].map((row) => row.children[1].textContent);
  check("picker: rows show their set's title", pickerLabels, sandbox.sets.map((s) => s.set_name || s.set_num));
  check("picker: no row shows a set number", pickerLabels.some((t) => /^\d{4,5}-\d$/.test(t)), false);
  sandbox.setSelected(["8961-1"]);
  check("picker: button shows the title for one set", $("setPickerBtn").textContent, "Sets: Crystal Sweeper");
  sandbox.setSelected(["8961-1", "10294-1", "10305-1", "test-2"]);
  check("picker: button still says All for all sets", $("setPickerBtn").textContent, "Sets: All");

  // v3.21 — no 3D model, no problem: the popup shows the part's photo
  // big instead of the "no model" text. The photo rides along with the
  // show() call (primary photo + BrickLink fallback), and with the
  // pending request when the 3D module hasn't loaded yet. The photo
  // itself lives in model3d.js (no WebGL in the harness), so the CSS
  // rule it relies on is asserted here and the module is syntax-
  // checked separately with node --check.
  let lastShow = null;
  sandbox.BulkFinder3D = { show(p, c, img, fb) { lastShow = [p, c, img, fb]; }, hide() {}, queuePreload(items, cb) { return 0; }, preloadState() { return { running: false, done: 0, total: 0 }; } };
  sandbox.openViewer(item2456);
  check("photo: show gets the part photo", lastShow, ["2456", 15, item2456.img, sandbox.fallbackImg(item2456)]);
  sandbox.closeViewer();
  sandbox.BulkFinder3D = undefined;
  sandbox.openViewer(item2456);
  check("photo: pending request carries the photo", [sandbox.__bfPending3D.img, sandbox.__bfPending3D.fallback], [item2456.img, sandbox.fallbackImg(item2456)]);
  sandbox.closeViewer();
  const css3 = fs.readFileSync("styles.css", "utf8");
  check("photo: big-photo CSS keeps the picture inside the box", css3.includes(".model3d-photo") && css3.includes("object-fit: contain"), true);

  // v3.22 — Instructions button on every My sets row; tapping it opens
  // the set's booklets in the viewer (pdf.js, one long scroll, resume).
  // The rendering itself lives in instructions.js (no pdf.js in the
  // harness) — here the button, the open call, the pending path, and
  // the URL/key helpers are asserted; the module is syntax-checked
  // separately with node --check, and the Edge Function's parser is
  // tested against real Brickset HTML with Deno.
  sandbox.renderSets();
  const row8961b = $("setList").children.filter((li) => li.children[1].children[1].textContent === "8961-1")[0];
  check("instr: no button on the row (v3.84)", row8961b.children[1].children.some((c) => c.className === "instr-btn"), false);
  sandbox.setSelected(["8961-1"]);
  check("instr: single set resolves for header button", sandbox.singleInstrSet().set_num, "8961-1");
  sandbox.setSelected(["8961-1", "10294-1"]);
  check("instr: two sets hides header button", sandbox.singleInstrSet(), null);
  sandbox.setSelected(["8961-1"]);
  let lastInstr = null;
  sandbox.BulkFinderInstructions = { open(s, n) { lastInstr = [s, n]; }, close() {} };
  sandbox.openInstructions("8961-1", "Crystal Sweeper");
  check("instr: tap opens the viewer for that set", lastInstr, ["8961-1", "Crystal Sweeper"]);
  check("instr: viewer button says Bricks", sandbox.buildToggleBtn.textContent, "Bricks");
  sandbox.BulkFinderInstructions = undefined;
  sandbox.__bfPendingInstr = null;
  sandbox.openInstructions("8961-1", "Crystal Sweeper");
  check("instr: pending request carries the set", [sandbox.__bfPendingInstr.set, sandbox.__bfPendingInstr.name], ["8961-1", "Crystal Sweeper"]);
  check("instr: resume key is per set", sandbox.instrPosKey("8961-1"), "bf:instrPos:8961-1");
  check("instr: PDF goes through the proxy", sandbox.instrPdfUrl("https://www.lego.com/cdn/product-assets/product.bi.core.pdf/4549565.pdf"), "https://xwekulsnfarjibawqqih.supabase.co/functions/v1/get-instructions?pdf=" + encodeURIComponent("https://www.lego.com/cdn/product-assets/product.bi.core.pdf/4549565.pdf"));
  check("instr: LEGO page fallback URL", sandbox.legoInstructionsUrl("8961-1"), "https://www.lego.com/en-us/service/building-instructions/8961-1");

  // v3.23 — printed minifig torsos: the print belongs to the element,
  // not the design number, so the element rides along to the 3D module
  // (show + pending + background preload). Rex (4542545) wears
  // 973pau, Brains (4542547) wears 973pas — both mirror 200, verified
  // by curl. The heads, legs and rock-monster body have no printed
  // LDraw file anywhere (full-library greps), so they keep the plain
  // component / photo. The printed-file lookup itself lives in
  // model3d.js (no WebGL in the harness) — here the element
  // passthrough is asserted; the module is syntax-checked separately.
  const torsoRex = sandbox.INVENTORY_8961.items.find((it) => it.id.indexOf('4542545-') === 0);
  const torsoBrains = sandbox.INVENTORY_8961.items.find((it) => it.id.indexOf('4542547-') === 0);
  check("prints: Rex torso is design 76382", torsoRex.id.split('-')[1], '76382');
  check("prints: Brains torso is design 76382 too", torsoBrains.id.split('-')[1], '76382');
  let lastShow3 = null;
  sandbox.BulkFinder3D = { show(p, c, img, fb, el) { lastShow3 = [p, c, img, fb, el]; }, hide() {}, queuePreload(items, cb) { return 0; }, preloadState() { return { running: false, done: 0, total: 0 }; } };
  sandbox.show3DModel(torsoRex);
  check("prints: show gets the element for the print lookup", lastShow3[4], '4542545');
  check("prints: show still asks for design 76382", lastShow3[0], '76382');
  check("prints: show asks for the lot colour", lastShow3[1], sandbox.LDRAW_COLOUR[torsoRex.colour]);
  sandbox.BulkFinder3D = undefined;
  sandbox.__bfPending3D = null;
  sandbox.show3DModel(torsoBrains);
  check("prints: pending request carries the element", sandbox.__bfPending3D.element, '4542547');
  sandbox.closeViewer();
  // Background preload fetches the printed file, not the plain one.
  const preloadCalls3 = [];
  sandbox.BulkFinder3D = { queuePreload(items, cb) { preloadCalls3.push(items); return items.length; }, preloadState() { return { running: false, done: 0, total: 0 }; } };
  sandbox.INVENTORIES['test-3'] = { items: [
    { id: '4542545-76382-Medium_Stone_Grey', qty: 1, colour: 'Light Grey', cat: 'Minifig / Accessories' },
    { id: '4542547-76382-White', qty: 1, colour: 'White', cat: 'Minifig / Accessories' },
  ] };
  sandbox.start3DPreload('test-3');
  check("prints: preload carries the element", preloadCalls3[0].map((i) => i.element), ['4542545', '4542547']);

  // v3.28 — confirm modal, assign finds, small-connector rule,
  // build-needs panel, delete-a-set, email-link fixes. (The Supabase
  // dashboard was audited live 2026-11-20: Site URL and redirect URLs
  // were already correct, so the email fix is app-side.)

  // Shared Yes/Cancel confirm modal: show, Cancel, confirm, Escape.
  let confirmFired = false;
  sandbox.showConfirm({ title: "Sure?", message: "Just checking.", confirmLabel: "Do it", onConfirm: function () { confirmFired = true; } });
  check("confirm: modal opens", sandbox.confirmModal.hidden, false);
  check("confirm: title + message + label", [sandbox.confirmTitleEl.textContent, sandbox.confirmMsgEl.textContent, sandbox.confirmYesEl.textContent], ["Sure?", "Just checking.", "Do it"]);
  sandbox.confirmModal.children[0].children[2].children[0].listeners.click[0](); // Cancel
  check("confirm: Cancel hides it", sandbox.confirmModal.hidden, true);
  check("confirm: Cancel does not fire", confirmFired, false);
  sandbox.showConfirm({ title: "Sure?", message: "Just checking.", confirmLabel: "Do it", onConfirm: function () { confirmFired = true; } });
  sandbox.confirmYesEl.listeners.click[0]();
  check("confirm: Yes hides it", sandbox.confirmModal.hidden, true);
  check("confirm: Yes fires", confirmFired, true);
  sandbox.showConfirm({ title: "Sure?", message: "Just checking.", onConfirm: function () {} });
  sandbox.document.listeners.keydown[0]({ key: "Escape" });
  check("confirm: Escape hides it", sandbox.confirmModal.hidden, true);

  // Assign finds in the All view: one set needing the piece -> direct;
  // two sets -> chooser with a hunting preference that sticks, then
  // clears once that set's need is complete.
  const fullCountsFor = (setNum) => { const m = {}; sandbox.getInventory(setNum).items.forEach((it) => { m[it.id] = it.qty; }); return m; };
  const counts8961a = fullCountsFor("8961-1"); counts8961a["300126-3001-Black"] = 3;
  sandbox.LS.set("bf:counts:8961-1", counts8961a);
  sandbox.LS.set("bf:counts:10305-1", fullCountsFor("10305-1"));
  sandbox.LS.set("bf:huntPrefs", {});
  // 10305-1 was pushed to the in-memory list by the fetch test without
  // saving, so a later sets = localSets() (logout / second boot) dropped
  // it; its inventory stayed registered. Re-add it, persisted, so the
  // assign test has a real second set with a unique part.
  if (!sandbox.findSet("10305-1")) {
    sandbox.sets.push({ key: "10305-1", set_num: "10305-1", set_name: "Test Set 2", total_parts: 5, total_lots: 2, user_set_id: "us-10305" });
    sandbox.saveLocalSets(sandbox.sets);
  }
  sandbox.setSelected(["8961-1", "10305-1"]);
  const shared10305 = sandbox.items.find((it) => it.id === "300126-3001-Black" && it.setKey === "10305-1");
  const shared8961 = sandbox.items.find((it) => it.id === "300126-3001-Black" && it.setKey === "8961-1");
  const only10305 = sandbox.items.find((it) => it.id === "614126-6141-White");
  check("assign: shared lot needs 3 in 8961-1", sandbox.remOf(shared8961), 3);
  check("assign: shared lot needs 3 in 10305-1", sandbox.remOf(shared10305), 3);
  sandbox.onFoundTap(only10305); // single-set-only part: no chooser, straight down
  check("assign: single-set part credits directly", sandbox.remOf(only10305), 1);
  check("assign: no chooser for a single-set part", !sandbox.huntChooser || sandbox.huntChooser.hidden, true);
  sandbox.onFoundTap(shared10305); // shared part: chooser with both candidates
  check("assign: chooser opens for a shared part", sandbox.huntChooser.hidden, false);
  const choiceBtns = [...sandbox.huntChoiceList.children];
  check("assign: chooser lists both sets", choiceBtns.map((b) => b.textContent), ["Crystal Sweeper", "Test Set 2"]);
  check("assign: chooser shows each need", choiceBtns.map((b) => b.children[0].textContent), ["needs 3", "needs 3"]);
  choiceBtns[0].listeners.click[0](); // pick Crystal Sweeper
  check("assign: chooser closes after a pick", sandbox.huntChooser.hidden, true);
  check("assign: preference saved", sandbox.LS.get("bf:huntPrefs", {}), { "3001|Black": "8961-1" });
  check("assign: find credited to the picked set", sandbox.remOf(shared8961), 2);
  check("assign: other set untouched", sandbox.remOf(shared10305), 3);
  sandbox.onFoundTap(shared10305); // next tap auto-applies the preference
  check("assign: preference auto-applies (no chooser)", sandbox.huntChooser.hidden, true);
  check("assign: second find goes to the same set", sandbox.remOf(shared8961), 1);
  sandbox.onFoundTap(shared10305); // completing that set's need clears it
  check("assign: third find finishes the set's need", sandbox.remOf(shared8961), 0);
  check("assign: preference cleared when the need is complete", sandbox.LS.get("bf:huntPrefs", {}), {});
  sandbox.onFoundTap(shared10305); // one set left needing it: straight down
  check("assign: last set needing it credits directly", sandbox.remOf(shared10305), 2);
  check("assign: still no chooser", sandbox.huntChooser.hidden, true);
  sandbox.setSelected(["10305-1"]); // single-set view: straight down, no chooser
  sandbox.onFoundTap(shared10305);
  check("assign: single-set view credits directly", sandbox.remOf(shared10305), 1);
  check("assign: single-set view shows no chooser", sandbox.huntChooser.hidden, true);

  // Small-connector rule (v3.28): Technic pins, bushes and connectors
  // — plus the tooth part and the mini antenna — are Small pieces, at
  // import time and at display time, so existing sets move too.
  const lotByPart = (p) => sandbox.INVENTORY_8961.items.find((it) => it.id.split("-")[1] === p);
  ["6590", "73587", "41669", "62462", "4274"].forEach((p) => {
    check("small: part " + p + " displays as Small pieces", sandbox.itemCat(lotByPart(p)), "Small pieces");
  });
  check("small: 73587 stored cat moved", lotByPart("73587").cat, "Small pieces");
  check("small: 41669 stored cat moved", lotByPart("41669").cat, "Small pieces");
  const pins62462 = sandbox.INVENTORY_8961.items.filter((it) => it.id.split("-")[1] === "62462");
  check("small: both 62462 lots stored as Small pieces", pins62462.map((it) => it.cat), ["Small pieces", "Small pieces"]);
  check("small: both 62462 lots are black and orange", pins62462.map((it) => it.id.split("-")[2]).sort(), ["Black", "Bright_Orange"]);
  check("small: Small pieces keeps its section", sandbox.displayCat({ setKey: "8961-1", cat: "Small pieces" }), "Small pieces");
  check("small: no Technic Pins / Bushes or Connectors lots left", sandbox.INVENTORY_8961.items.some((it) => it.cat === "Technic Pins / Bushes" || it.cat === "Technic Connectors"), false);

  // Build-needs panel inside the instructions viewer: grouped by type
  // then colour, +/- steps on the tracker's own remaining counts,
  // Mark all complete behind a confirm, and the close hook re-renders
  // the main view only when something changed.
  const counts8961b = fullCountsFor("8961-1"); counts8961b["300126-3001-Black"] = 0; // one lot already found, so + can raise it
  sandbox.LS.set("bf:counts:8961-1", counts8961b);
  sandbox.setSelected(["8961-1"]);
  sandbox.openBuildPanel("8961-1", "Crystal Sweeper");
  check("build: panel opens", sandbox.buildPanel.hidden, false);
  check("build: viewer gets the dock class", $("instrViewer").classList.contains("build-open"), true);
  const panelText = (cls) => [...sandbox.buildPanel.children].filter((c) => c.className === cls).map((c) => c.textContent);
  check("build: title", panelText("build-panel-title"), ["Build list — Crystal Sweeper"]);
  check("build: total need", panelText("build-panel-need"), ["Need 414 pieces"]);
  check("build: type groups include Small pieces", panelText("build-type").includes("Small pieces"), true);
  check("build: colour groups include Black", panelText("build-colour").includes("Black"), true);
  const buildRows = [...sandbox.buildPanel.children].filter((c) => c.className.indexOf("build-row") === 0);
  check("build: one row per lot", buildRows.length, 139);
  const zeroRow = buildRows.find((r) => [...r.children].some((c) => c.className === "build-row-need" && c.textContent === "Need 0"));
  check("build: the found lot shows Need 0", !!zeroRow, true);
  const zeroSteps = []; (function walk66(r){ (r.children||[]).forEach((c)=>{ if(c.className==="build-step-btn") zeroSteps.push(c); walk66(c); }); })(zeroRow);
  check("build: minus disabled at 0", zeroSteps[0].disabled, true);
  zeroSteps[1].listeners.click[0](); // +
  check("build: + raises the need", sandbox.remOf({ setKey: "8961-1", id: "300126-3001-Black", qty: 16 }), 1);
  check("build: tap marks the panel dirty", sandbox.buildDirty, true);
  check("build: total updates", panelText("build-panel-need"), ["Need 415 pieces"]);
  sandbox.renderSetView();
  const markBtn = () => [...$("setView").children].find((c) => c.textContent === "Mark all complete");
  check("build: mark-all sits in main view (v3.84)", !!markBtn(), true);
  check("build: mark-all gone from panel", [...sandbox.buildPanel.children].some((c) => c.textContent === "Mark all complete"), false);
  markBtn().listeners.click[0]();
  check("build: mark-all asks first", [sandbox.confirmModal.hidden, sandbox.confirmTitleEl.textContent, sandbox.confirmYesEl.textContent], [false, "Mark everything complete?", "Mark all complete"]);
  sandbox.confirmModal.children[0].children[2].children[0].listeners.click[0](); // Cancel
  check("build: mark-all Cancel leaves counts", sandbox.remOf({ setKey: "8961-1", id: "300126-3001-Black", qty: 16 }), 1);
  markBtn().listeners.click[0]();
  sandbox.confirmYesEl.listeners.click[0]();
  check("build: mark-all zeroes every lot", Object.values(sandbox.LS.get("bf:counts:8961-1", {})).every((v) => v === 0), true);
  const bulkOps = sandbox.outbox().filter((o) => o.kind === "bulk" && o.user_set_id === "us-8961-1");
  check("build: mark-all queues one bulk sync", bulkOps.length, 1);
  check("build: bulk sync carries all lots", bulkOps[0].rows.length, 139);
  check("build: panel shows everything complete", panelText("build-panel-need"), ["Nothing needed — everything is complete."]);
  check("build: close hook sees the dirty panel", sandbox.buildDirty, true);
  sandbox.__bfOnInstrClose();
  check("build: close hook re-renders and clears dirty", sandbox.buildDirty, false);
  sandbox.__bfOnInstrClose();
  check("build: close hook is a no-op when clean", sandbox.buildDirty, false);

  // Delete a set: the X asks first; Delete wipes local + cloud, and
  // the selection falls back; a failed cloud wipe leaves a tombstone
  // that the next sync retries.
  sandbox.openSet("10294-1");
  sandbox.LS.set("bf:huntPrefs", { "3001|Black": "10294-1" });
  sandbox.LS.set("bf:instrPos:10294-1", 123);
  check("delete: cloud id known before delete", sandbox.LS.get("bf:cloudIds", {})["10294-1"], "us-10294-1");
  sandbox.renderSets();
  const row10294 = $("setList").children.filter((li) => li.children[1].children[1].textContent === "10294-1")[0];
  const delBtn10294 = row10294.children.find((c) => c.className === "set-del-btn");
  check("delete: X on the row", !!delBtn10294 && delBtn10294.textContent, "×");
  delBtn10294.listeners.click[0]({ stopPropagation() {} });
  check("delete: confirm asks first", [sandbox.confirmModal.hidden, sandbox.confirmTitleEl.textContent, sandbox.confirmYesEl.textContent], [false, "Delete this set?", "Delete"]);
  sandbox.confirmModal.children[0].children[2].children[0].listeners.click[0](); // Cancel
  check("delete: Cancel keeps the set", sandbox.sets.some((s) => s.key === "10294-1"), true);
  delBtn10294.listeners.click[0]({ stopPropagation() {} });
  sandbox.confirmYesEl.listeners.click[0]();
  await sleep(10);
  check("delete: set gone from the list", sandbox.sets.some((s) => s.key === "10294-1"), false);
  check("delete: counts wiped", sandbox.LS.get("bf:counts:10294-1", null), null);
  check("delete: instructions position wiped", sandbox.LS.get("bf:instrPos:10294-1", null), null);
  check("delete: hunting prefs for the set wiped", sandbox.LS.get("bf:huntPrefs", {}), {});
  check("delete: cloud id wiped", sandbox.LS.get("bf:cloudIds", {})["10294-1"], undefined);
  check("delete: set_parts delete ran", dbCalls.filter((c) => c.table === "set_parts" && c.op === "delete" && c.filters && c.filters.user_set_id === "us-10294-1").length, 1);
  check("delete: user_sets delete ran", dbCalls.filter((c) => c.table === "user_sets" && c.op === "delete" && c.filters && c.filters.id === "us-10294-1").length, 1);
  check("delete62: user_sets delete is scoped to the account", dbCalls.filter((c) => c.table === "user_sets" && c.op === "delete" && c.filters && c.filters.id === "us-10294-1").map((c) => c.filters.user_id), ["u-1"]);
  check("delete: selection falls back off the deleted set", sandbox.selectedKeys.includes("10294-1"), false);
  check("delete: active set falls back", sandbox.activeSetKey, "8961-1");
  mockSb._deleteError = { message: "boom" }; // failed cloud wipe: tombstone
  sandbox.renderSets();
  const row10305 = $("setList").children.filter((li) => li.children[1].children[1].textContent === "10305-1")[0];
  row10305.children.find((c) => c.className === "set-del-btn").listeners.click[0]({ stopPropagation() {} });
  sandbox.confirmYesEl.listeners.click[0]();
  await sleep(10);
  check("delete: failed wipe still removes the set locally", sandbox.sets.some((s) => s.key === "10305-1"), false);
  check("delete: tombstone saved", sandbox.LS.get("bf:deletedSets", {}), { "us-10305": { set_num: "10305-1" } });
  check("delete: failed wipe stops at set_parts", dbCalls.filter((c) => c.table === "user_sets" && c.op === "delete" && c.filters && c.filters.id === "us-10305").length, 0);
  mockSb._deleteError = null;
  await sandbox.retryDeletedSets();
  check("delete: retry clears the tombstone", sandbox.LS.get("bf:deletedSets", {}), {});
  check("delete: retry finishes the user_sets delete", dbCalls.filter((c) => c.table === "user_sets" && c.op === "delete" && c.filters && c.filters.id === "us-10305").length, 1);

  // Email links (v3.28): signup passes an explicit redirect back to
  // this app, and a confirm landing clears the token from the URL —
  // but never on a recovery landing, and never without a session.
  $("authEmail").value = "josephvand@gmail.com";
  $("authPassword").value = "secret123";
  await sandbox.doSignup();
  check("email: signup passes this app as the redirect", mockSb._lastSignUp.options.emailRedirectTo, "https://josephvand-del.github.io/bulk-finder/");
  replacedUrl = null;
  sandbox.location.hash = "#access_token=abc&type=signup";
  sandbox.clearAuthHashIfLanded();
  check("email: confirm landing clears the token", replacedUrl, "/bulk-finder/");
  replacedUrl = null;
  sandbox.location.hash = "#access_token=abc&type=recovery";
  sandbox.clearAuthHashIfLanded();
  check("email: recovery landing keeps the hash", replacedUrl, null);
  replacedUrl = null;
  const savedUser = sandbox.user;
  sandbox.user = null;
  sandbox.location.hash = "#access_token=abc&type=signup";
  sandbox.clearAuthHashIfLanded();
  check("email: no session, no clear", replacedUrl, null);
  sandbox.user = savedUser;
  sandbox.location.hash = "";

  // v3.29 — panel filters, combined All-view totals, floored sidebar %.

  // Sidebar % is floored: 100% only when truly complete. Start from
  // the marked-all-complete state (every count 0): one piece back on
  // the need list must drop the sidebar to 99%, nine pieces to 97%.
  const zeroCounts8961 = {}; sandbox.getInventory("8961-1").items.forEach((it) => { zeroCounts8961[it.id] = 0; });
  sandbox.LS.set("bf:counts:8961-1", zeroCounts8961);
  sandbox.setSelected(["8961-1"]);
  check("percent: marked all complete reads 100%", sandbox.setPercent(sandbox.findSet("8961-1")), "100%");
  sandbox.changeRemaining(sandbox.items[0], +1);
  check("percent: one piece needed drops to 99%", sandbox.setPercent(sandbox.findSet("8961-1")), "99%");
  for (let i = 1; i < 9; i++) sandbox.changeRemaining(sandbox.items[i], +1);
  check("percent: nine pieces needed reads 97%", sandbox.setPercent(sandbox.findSet("8961-1")), "97%");

  // Build panel filters: the All colors / All types dropdowns inside
  // the panel filter its rows, like the main view's.
  const fullCounts8961 = {}; sandbox.getInventory("8961-1").items.forEach((it) => { fullCounts8961[it.id] = it.qty; });
  sandbox.LS.set("bf:counts:8961-1", fullCounts8961);
  sandbox.setSelected(["8961-1"]);
  sandbox.openBuildPanel("8961-1", "Crystal Sweeper");
  const buildColourSel = () => sandbox.buildColourSelectEl;
  const buildTypeSel = () => sandbox.buildTypeSelectEl;
  const buildRowCount = () => [...sandbox.buildPanel.children].filter((c) => c.className.indexOf("build-row") === 0).length;
  check("buildfilter: colour options", buildColourSel().children.map((o) => o.value), ["all", "Black", "Dark Grey", "Light Grey", "White", "Clear", "Blue", "Yellow", "Lime Green", "Orange", "Trans-Red", "Red", "Trans-Orange", "Trans-Blue", "Trans-Green", "Trans-Brown", "Tan"]);
  check("buildfilter: type options", buildTypeSel().children.map((o) => o.value), ["all", "Bricks", "2 studs wide", "Small pieces", "Technic", "Technic Pins / Bushes", "Plates", "Plates Round Curved and Dishes", "Plates Special", "Bars, Ladders and Fences", "Technic Axles", "Technic Connectors", "Hinges, Arms and Turntables", "Sloped Bricks", "Miscellaneous", "Bricks Curved", "Bricks Wedged", "Wheels and Tyres", "Technic Bricks", "Technic Special", "Minifig / Accessories", "Technic Beams", "Transportation - Land", "String, Bands and Reels", "Technic Steering, Suspension and Engine", "Bricks Round and Cones", "Flags, Banners and Signs", "Windows and Doors", "Plants & Trees", "Rock", "Stickers"]);
  check("buildfilter: all rows at first", buildRowCount(), 139);
  buildColourSel().value = "Black";
  buildColourSel().listeners.change[0]();
  check("buildfilter: Black shows its 28 lots incl any-colour pictured Black (v3.67)", buildRowCount(), 28);
  check("buildfilter: colour selection sticks", sandbox.buildColourFilter, "Black");
  buildTypeSel().value = "Small pieces";
  buildTypeSel().listeners.change[0]();
  check("buildfilter: Black + Small pieces shows 15 lots (v3.92 nameless-name fallback)", buildRowCount(), 15);
  buildTypeSel().value = "Wheels and Tyres";
  buildTypeSel().listeners.change[0]();
  buildColourSel().value = "Tan";
  buildColourSel().listeners.change[0]();
  check("buildfilter: no-match note shows", [...sandbox.buildPanel.children].some((c) => c.className === "build-no-match"), true);
  buildTypeSel().value = "Small pieces";
  buildTypeSel().listeners.change[0]();
  buildColourSel().value = "Black";
  buildColourSel().listeners.change[0]();
  check("buildfilter: Black + Small pieces again shows 15 lots", buildRowCount(), 15);
  buildColourSel().value = "all";
  buildColourSel().listeners.change[0]();
  check("buildfilter: Small pieces alone shows 74 lots (v3.92 nameless-name fallback)", buildRowCount(), 74);
  buildTypeSel().value = "all";
  buildTypeSel().listeners.change[0]();
  check("buildfilter: back to all rows", buildRowCount(), 139);
  buildColourSel().value = "Black";
  buildColourSel().listeners.change[0]();
  sandbox.openBuildPanel("10305-1", "Test Set 2");
  check("buildfilter: a different set resets the filters", [sandbox.buildColourFilter, sandbox.buildTypeFilter], ["all", "all"]);
  check("buildfilter: new set shows its own lots", buildRowCount(), 2);

  // v3.32 — merged cards: one card per like piece in a multi-set view,
  // with the grand total; the buttons still route per set. Show every
  // card for the DOM checks (earlier tests can leave a 'done' filter).
  const prevMStatus = sandbox.statusFilter, prevMType = sandbox.typeFilter, prevMColour = sandbox.colourFilter;
  sandbox.statusFilter = "all"; sandbox.typeFilter = "all"; sandbox.colourFilter = "all";
  const counts8961c = fullCountsFor("8961-1"); counts8961c["300126-3001-Black"] = 3;
  sandbox.LS.set("bf:counts:8961-1", counts8961c);
  sandbox.LS.set("bf:counts:10305-1", fullCountsFor("10305-1"));
  sandbox.LS.set("bf:huntPrefs", {});
  if (!sandbox.findSet("10305-1")) {
    sandbox.sets.push({ key: "10305-1", set_num: "10305-1", set_name: "Test Set 2", total_parts: 5, total_lots: 2, user_set_id: "us-10305" });
    sandbox.saveLocalSets(sandbox.sets);
  }
  sandbox.setSelected(["8961-1", "10305-1"]);
  const lot8961c = (id) => sandbox.items.find((it) => it.id === id && it.setKey === "8961-1");
  check("merge: raw lots are still per-set", sandbox.items.length, 141);
  // 141 lots, two merges: the shared 3001 brick, and the two 62462 lots
  // inside 8961-1 (same part, any colour) that merge with each other.
  check("merge: the view merges the shared piece", sandbox.viewList().length, 139);
  const merged3001 = sandbox.viewList().find((it) => sandbox.partKeyOf(it) === "3001|Black");
  check("merge: one card for the shared piece", sandbox.viewList().filter((it) => sandbox.partKeyOf(it) === "3001|Black").length, 1);
  check("merge: grand total on the merged card", sandbox.leftText(merged3001), "6 of 19 left");
  check("merge: merged card carries the summed quantity", merged3001.qty, 19);
  const merged6141 = sandbox.viewList().find((it) => sandbox.partKeyOf(it) === "6141|White");
  check("merge: single-set piece is unchanged", sandbox.leftText(merged6141), "2 of 2 left");
  // The merged card itself: one card, grand total, summed quantity.
  while (sandbox.viewPending.length) sandbox.renderNextChunk();
  const findCard = (key) => {
    let found = null;
    const walk = (el) => {
      if (el.dataset && el.dataset.key === key) { found = el; return; }
      for (const c of el.children) walk(c);
    };
    walk($("setView"));
    return found;
  };
  const mergedCard = findCard("merged|3001|Black");
  check("merge: merged card exists in the view", !!mergedCard, true);
  const countCardsWithKey = (key) => {
    let n = 0;
    const w = (el) => { if (el.dataset && el.dataset.key === key) n++; for (const c of el.children) w(c); };
    w($("setView"));
    return n;
  };
  check("merge: no second card for the shared piece", countCardsWithKey("merged|3001|Black"), 1);
  check("merge: merged card shows the grand total", mergedCard.children.find((d) => d.className.split(" ").includes("counter")).children.find((s) => s.className === "left").textContent, "6 of 19 left");
  check("merge: merged card shows the summed quantity", mergedCard.children.some((d) => d.className === "qty" && d.textContent === "×19"), true);
  // Minus on a shared piece pops the chooser (no preference yet); picking
  // a set credits it there, and the next minus goes straight there.
  sandbox.onFoundTap(merged3001);
  check("merge: minus with two sets pops the chooser", sandbox.huntChooser.hidden, false);
  check("merge: chooser lists one row per set", sandbox.huntChoiceList.children.length, 2);
  check("merge: chooser shows each set's need", sandbox.huntChoiceList.children.map((b) => b.children[0].textContent), ["needs 3", "needs 3"]);
  sandbox.huntChoiceList.children[0].listeners.click[0](); // pick Crystal Sweeper
  check("merge: chooser pick credits the first set", sandbox.remOf(lot8961c("300126-3001-Black")), 2);
  check("merge: grand total moves with the find", sandbox.leftText(merged3001), "5 of 19 left");
  check("merge: chooser is closed after the pick", sandbox.huntChooser.hidden, true);
  sandbox.onFoundTap(merged3001); // preference routes straight to 8961-1
  check("merge: preference routes the next find", sandbox.remOf(lot8961c("300126-3001-Black")), 1);
  check("merge: grand total moves again", sandbox.leftText(merged3001), "4 of 19 left");
  // Plus undoes the most recent find (8961-1), not the first set's lot.
  sandbox.changeRemaining(merged3001, +1);
  check("merge: plus undoes into the last set", sandbox.remOf(lot8961c("300126-3001-Black")), 2);
  check("merge: grand total moves back", sandbox.leftText(merged3001), "5 of 19 left");
  check("merge: plus does not clear the preference", sandbox.LS.get("bf:huntPrefs", {}), { "3001|Black": "8961-1" });
  // A set holding the same part in two lots gets one chooser row.
  const c62462 = sandbox.setsNeedingPart(sandbox.items.find((it) => sandbox.partKeyOf(it) === "62462|"));
  check("merge: two lots in one set give one chooser row", c62462.length, 1);
  check("merge: that row carries the set's whole need", c62462[0].rem, sandbox.items.filter((it) => sandbox.partKeyOf(it) === "62462|").reduce((a, it) => a + sandbox.remOf(it), 0));
  // Done everywhere reads done on the grand total.
  counts8961c["300126-3001-Black"] = 0;
  sandbox.LS.set("bf:counts:8961-1", counts8961c);
  const counts10305c = fullCountsFor("10305-1"); counts10305c["300126-3001-Black"] = 0;
  sandbox.LS.set("bf:counts:10305-1", counts10305c);
  sandbox.setSelected(["8961-1", "10305-1"]);
  check("merge: done everywhere reads done on the grand total", sandbox.leftText(sandbox.viewList().find((it) => sandbox.partKeyOf(it) === "3001|Black")), "✓ 0 of 19 — done");
  // Single-set view is unchanged: no merging inside one set.
  sandbox.setSelected(["8961-1"]);
  check("merge: single set shows every lot", sandbox.viewList().length, 139);
  check("merge: the two 62462 lots stay separate in one set", sandbox.viewList().filter((it) => sandbox.partKeyOf(it) === "62462|").length, 2);
  sandbox.statusFilter = prevMStatus; sandbox.typeFilter = prevMType; sandbox.colourFilter = prevMColour;

  // v3.61 — an any-colour lot folds onto the colour card it pictures:
  // 8961-1 needs 4x 6141 any colour (pictured Black); Test Set 3 needs
  // 11x 6141 Black. One card, grand total 15, colour Black, and the
  // name from the lot that has one. The mixed 62462 pair still merges
  // into its own card, and its colour line is no longer blank.
  const prev61Status = sandbox.statusFilter, prev61Type = sandbox.typeFilter, prev61Colour = sandbox.colourFilter;
  sandbox.statusFilter = "all"; sandbox.typeFilter = "all"; sandbox.colourFilter = "all";
  check("fold61: any lot groups under its pictured colour", sandbox.effectiveColour({ id: "614126-6141-Black", colour: "", any: true }), "Black");
  check("fold61: colour lot groups under its own colour", sandbox.effectiveColour({ id: "614126-6141-Black", colour: "Black", any: false }), "Black");
  sandbox.INVENTORIES["10307-1"] = fixtureInv10307;
  if (!sandbox.findSet("10307-1")) {
    sandbox.sets.push({ key: "10307-1", set_num: "10307-1", set_name: "Test Set 3", total_parts: 11, total_lots: 1, user_set_id: "us-10307" });
    sandbox.saveLocalSets(sandbox.sets);
  }
  const counts8961d = fullCountsFor("8961-1"); counts8961d["614126-6141-Black"] = 1;
  sandbox.LS.set("bf:counts:8961-1", counts8961d);
  const counts10307 = fullCountsFor("10307-1"); counts10307["614126-6141-Black"] = 1;
  sandbox.LS.set("bf:counts:10307-1", counts10307);
  sandbox.LS.set("bf:huntPrefs", {});
  sandbox.setSelected(["8961-1", "10307-1"]);
  check("fold61: raw lots are still per-set", sandbox.items.length, 140);
  const folded6141 = sandbox.viewList().find((it) => sandbox.partKeyOf(it) === "6141|Black");
  check("fold61: one card for the folded piece", sandbox.viewList().filter((it) => sandbox.partKeyOf(it) === "6141|Black").length, 1);
  check("fold61: grand total on the folded card", sandbox.leftText(folded6141), "2 of 15 left");
  check("fold61: folded card carries the summed quantity", folded6141.qty, 15);
  check("fold61: folded card shows the pictured colour", sandbox.displayColour(folded6141), "Black");
  check("fold61: folded card takes the name", folded6141.name, "Plate Round 1 x 1 with Solid Stud");
  const folded62462 = sandbox.viewList().find((it) => sandbox.partKeyOf(it) === "62462|Black");
  check("fold61: mixed any pair still merges into one card", sandbox.viewList().filter((it) => sandbox.partKeyOf(it).indexOf("62462|") === 0).length, 1);
  check("fold61: mixed any card shows a colour, not blank", sandbox.displayColour(folded62462), "Black");
  check("fold61: mixed any card carries the summed quantity", folded62462.qty, 3);
  // DOM: the folded card shows Black, the name, x15 and "2 of 15 left".
  while (sandbox.viewPending.length) sandbox.renderNextChunk();
  const foldedCard = findCard("merged|6141|Black");
  check("fold61: folded card exists in the view", !!foldedCard, true);
  check("fold61: folded card shows the colour", foldedCard.children.some((d) => d.className === "colour" && d.textContent === "Black"), true);
  check("fold61: folded card shows the name", foldedCard.children.some((d) => d.className === "partname" && d.textContent === "Plate Round 1 x 1 with Solid Stud"), true);
  check("fold61: folded card shows the summed quantity", foldedCard.children.some((d) => d.className === "qty" && d.textContent === "×15"), true);
  check("fold61: folded card shows the grand total", foldedCard.children.find((d) => d.className.split(" ").includes("counter")).children.find((s) => s.className === "left").textContent, "2 of 15 left");
  // Minus pops the chooser (both sets need it); the colour-constrained
  // set lists first. Picking it completes that set's need, so the
  // preference is spent at once.
  sandbox.onFoundTap(folded6141);
  check("fold61: minus with two sets pops the chooser", sandbox.huntChooser.hidden, false);
  check("fold61: chooser lists one row per set", sandbox.huntChoiceList.children.length, 2);
  check("fold61: chooser lists the colour set first", sandbox.huntChoiceList.children.map((b) => b.textContent), ["Test Set 3", "Crystal Sweeper"]);
  check("fold61: chooser shows each set's need", sandbox.huntChoiceList.children.map((b) => b.children[0].textContent), ["needs 1", "needs 1"]);
  sandbox.huntChoiceList.children[0].listeners.click[0](); // pick Test Set 3
  check("fold61: chooser pick credits the first set", sandbox.remOf(sandbox.items.find((it) => it.id === "614126-6141-Black" && it.setKey === "10307-1")), 0);
  check("fold61: preference spent once the set's need is complete", sandbox.LS.get("bf:huntPrefs", {}), {});
  check("fold61: grand total moves with the find", sandbox.leftText(folded6141), "1 of 15 left");
  // One set left needing it: the next minus goes straight there.
  sandbox.onFoundTap(folded6141);
  check("fold61: last set needing it credits directly", sandbox.huntChooser.hidden, true);
  check("fold61: second find finishes the card", sandbox.leftText(folded6141), "✓ 0 of 15 — done");
  // Plus undoes into the last set (Crystal Sweeper), not the first lot.
  sandbox.changeRemaining(folded6141, +1);
  check("fold61: plus undoes into the last set", sandbox.remOf(sandbox.items.find((it) => it.id === "614126-6141-Black" && it.setKey === "8961-1")), 1);
  check("fold61: grand total moves back", sandbox.leftText(folded6141), "1 of 15 left");
  // Leave no trace: later tests count the sets.
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "10307-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["10307-1"];
  sandbox.LS.remove("bf:counts:10307-1");
  sandbox.LS.set("bf:huntPrefs", {});
  sandbox.setSelected(["8961-1"]);
  sandbox.statusFilter = prev61Status; sandbox.typeFilter = prev61Type; sandbox.colourFilter = prev61Colour;

  // v3.30 batch: edge swipe, batched rendering, fast startup, first-set
  // start, long-press reorder.

  // --- Batched rendering: the All view builds cards in batches and
  // loads more as it scrolls, instead of every card + image up front.
  const prevChunk = sandbox.CARD_CHUNK;
  const prevStatus = sandbox.statusFilter, prevType = sandbox.typeFilter, prevColour = sandbox.colourFilter;
  sandbox.statusFilter = "all"; sandbox.typeFilter = "all"; sandbox.colourFilter = "all";
  sandbox.LS.set("bf:counts:8961-1", fullCountsFor("8961-1"));
  sandbox.LS.set("bf:counts:10305-1", fullCountsFor("10305-1"));
  sandbox.INVENTORIES["10305-1"] = fixtureInv10305;
  sandbox.CARD_CHUNK = 10;
  sandbox.setSelected(["8961-1", "10305-1"]);
  const countCards = (el) => {
    let n = (el.className || "").split(" ").includes("card") ? 1 : 0;
    for (const c of el.children) n += countCards(c);
    return n;
  };
  const setViewEl = () => sandbox.document.getElementById("setView");
  check("batch: first batch is 10 cards, not all 139", countCards(setViewEl()), 10);
  check("batch: 129 still pending", sandbox.viewPending.length, 129);
  check("batch: button names the remainder", sandbox.viewMoreBtn.textContent, "Show more (129 left)");
  sandbox.viewMoreBtn.listeners.click[0]();
  check("batch: Show more renders the next 10", countCards(setViewEl()), 20);
  check("batch: pending drops to 119", sandbox.viewPending.length, 119);
  while (sandbox.viewPending.length) sandbox.renderNextChunk();
  check("batch: draining renders all 139", countCards(setViewEl()), 139);
  check("batch: nothing pending after drain", sandbox.viewPending.length, 0);
  check("batch: marker hides when done", sandbox.viewSentinel.hidden, true);
  // v3.43 — no tier banners at all after a full drain.
  const tierBanners = [];
  const walkH3 = (el) => {
    if (el.tagName === "H3") tierBanners.push(el.className);
    for (const c of el.children) walkH3(c);
  };
  walkH3(setViewEl());
  check("batch: no tier banners", tierBanners, []);
  // Default chunk: 8961-1 alone renders 120 of 139, then the rest.
  sandbox.CARD_CHUNK = 120;
  sandbox.setSelected(["8961-1"]);
  check("batch: default chunk renders 120 of 139", countCards(setViewEl()), 120);
  check("batch: 19 pending at default chunk", sandbox.viewPending.length, 19);
  sandbox.renderNextChunk();
  check("batch: second chunk finishes the set", countCards(setViewEl()), 139);
  check("batch: marker hides at the end", sandbox.viewSentinel.hidden, true);
  sandbox.CARD_CHUNK = prevChunk;
  sandbox.statusFilter = prevStatus; sandbox.typeFilter = prevType; sandbox.colourFilter = prevColour;

  // --- Edge swipe: a right swipe from the left edge opens the drawer.
  sandbox.setDrawer(false);
  check("swipe: drawer starts closed", sandbox.document.body.classList.contains("drawer-open"), false);
  doc.listeners.touchstart[0]({ touches: [{ clientX: 8, clientY: 300 }] });
  doc.listeners.touchmove[0]({ touches: [{ clientX: 70, clientY: 305 }] });
  check("swipe: edge swipe opens the drawer", sandbox.document.body.classList.contains("drawer-open"), true);
  doc.listeners.touchend[0]();
  // Left swipe closes it.
  doc.listeners.touchstart[0]({ touches: [{ clientX: 250, clientY: 300 }] });
  doc.listeners.touchmove[0]({ touches: [{ clientX: 180, clientY: 300 }] });
  check("swipe: left swipe closes the drawer", sandbox.document.body.classList.contains("drawer-open"), false);
  doc.listeners.touchend[0]();
  // A mostly-vertical drag is a scroll, not a swipe.
  doc.listeners.touchstart[0]({ touches: [{ clientX: 8, clientY: 300 }] });
  doc.listeners.touchmove[0]({ touches: [{ clientX: 12, clientY: 420 }] });
  check("swipe: vertical drag does not open", sandbox.document.body.classList.contains("drawer-open"), false);
  doc.listeners.touchend[0]();
  // A swipe starting away from the edge does not open.
  doc.listeners.touchstart[0]({ touches: [{ clientX: 120, clientY: 300 }] });
  doc.listeners.touchmove[0]({ touches: [{ clientX: 220, clientY: 300 }] });
  check("swipe: mid-screen swipe does not open", sandbox.document.body.classList.contains("drawer-open"), false);
  doc.listeners.touchend[0]();

  // --- Fast startup: the first set opens, never All.
  const allKeys = () => sandbox.sets.map((s) => s.key);
  sandbox.LS.set("bf:view", { date: "2026-11-20", status: "needed", type: "all", colour: "all" });
  sandbox.LS.set("bf:selectedSets", allKeys());
  sandbox.LS.set("bf:activeSet", allKeys()[1]);
  sandbox.restoreStartupView();
  check("startup: new day opens the first set only", sandbox.selectedKeys, [allKeys()[0]]);
  sandbox.LS.set("bf:view", { date: sandbox.todayStr(), status: "needed", type: "all", colour: "all" });
  sandbox.LS.set("bf:selectedSets", allKeys());
  sandbox.restoreStartupView();
  check("startup: saved All is clamped to the first set", sandbox.selectedKeys, [allKeys()[0]]);
  sandbox.LS.set("bf:selectedSets", [allKeys()[1]]);
  sandbox.restoreStartupView();
  check("startup: a saved single set is kept", sandbox.selectedKeys, [allKeys()[1]]);

  // --- Grip drag (v3.33): press the ⋮⋮ grip, move it, release — the
  // ranking follows, and the tap right after is not an open. The
  // 400ms long-press is gone: the grip lifts the row at once.
  if (!sandbox.findSet("10294-1")) {
    sandbox.INVENTORIES["10294-1"] = fixtureInv10294;
    sandbox.sets.push({ key: "10294-1", set_num: "10294-1", set_name: "Test Ship", total_parts: 10, total_lots: 3, user_set_id: "us-10294" });
    sandbox.saveLocalSets(sandbox.sets);
  }
  sandbox.setSelected(["8961-1"]);
  sandbox.renderSets();
  const setListEl = () => sandbox.document.getElementById("setList");
  const startOrder = setListEl().children.map((li) => li.dataset.key);
  check("reorder: rows in the sidebar", startOrder.length, sandbox.sets.length);
  const dragRow = setListEl().children[1];
  const dragKey = dragRow.dataset.key;
  const grip = dragRow.children[0];
  check("reorder: first child is the drag grip", grip.className, "set-drag-handle");
  check("reorder: the row itself has no drag press", dragRow.listeners.pointerdown, undefined);
  grip.listeners.pointerdown[0]({ preventDefault() {} });
  check("reorder: grip press lifts the row at once", sandbox.dragActive, true);
  check("reorder: row shows the dragging style", dragRow.classList.contains("dragging"), true);
  // Drop it at the top: move the row in the DOM, release.
  const listChildren = setListEl().children;
  listChildren.splice(1, 1);
  listChildren.unshift(dragRow);
  sandbox.endSetDrag();
  const droppedOrder = [dragKey].concat(startOrder.filter((k) => k !== dragKey));
  check("reorder: sets follow the dropped order", sandbox.sets.map((s) => s.key), droppedOrder);
  check("reorder: order is saved locally", JSON.parse(sandbox.localStorage.getItem("bf:sets")).map((s) => s.key), droppedOrder);
  check("reorder: sidebar rebuilds in the new order", setListEl().children.map((li) => li.dataset.key), droppedOrder);
  check("reorder: release arms the click guard", sandbox.suppressNextRowClick, true);
  // The tap right after the drag is swallowed, not an open.
  const selBefore = sandbox.selectedKeys.slice();
  setListEl().children[0].listeners.click[0]();
  check("reorder: tap after drag does not open the set", sandbox.selectedKeys, selBefore);
  check("reorder: guard is consumed by that tap", sandbox.suppressNextRowClick, false);
  // A tap on the grip itself is swallowed, not an open.
  const selBeforeGrip = sandbox.selectedKeys.slice();
  setListEl().children[0].children[0].listeners.click[0]({ stopPropagation() {} });
  check("reorder: tapping the grip does not open the set", sandbox.selectedKeys, selBeforeGrip);

  // --- Cloud refresh keeps the user's order (v3.30 merge).
  sandbox.LS.set("bf:deletedSets", {});
  setPartsRows = [];
  cloudSetRows = [
    { set_num: "8961-1", set_name: "Crystal Sweeper", total_parts: 430, total_lots: 139, id: "us-8961-1" },
    { set_num: "10305-1", set_name: "Test Set 2", total_parts: 5, total_lots: 2, id: "us-10305" },
    { set_num: "10294-1", set_name: "Test Ship", total_parts: 10, total_lots: 3, id: "us-10294" },
    { set_num: "75419-1", set_name: "Death Star", total_parts: 9023, total_lots: 1135, id: "us-75419" },
  ];
  const orderBeforeCloud = sandbox.sets.map((s) => s.key);
  await sandbox.refreshSetsFromCloud();
  check("cloud: refresh keeps the local order", sandbox.sets.map((s) => s.key), orderBeforeCloud.concat(["75419-1"]));
  const cloudIdsByNum = {};
  cloudSetRows.forEach((r) => { cloudIdsByNum[r.set_num] = r.id; });
  check("cloud: cloud data still lands on each set", sandbox.sets.map((s) => s.user_set_id), orderBeforeCloud.concat(["75419-1"]).map((k) => cloudIdsByNum[k] || "us-" + k));
  check("cloud: cloud-only set appends at the end", sandbox.sets[sandbox.sets.length - 1].key, "75419-1");
  cloudSetRows = null;

  // v3.62 — store isolation: the cloud pulls filter by the signed-in
  // account, so a second account can never be served Joseph's rows.
  // (RLS is the real isolation — see supabase/migrations/
  // 20261210_store_isolation.sql — this is the belt-and-braces
  // client-side filter; anonymous queries were verified live to
  // return empty on all four user tables.)
  const isoBefore = dbCalls.length;
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  await sandbox.fetchCloudSets();
  const isoSetCalls = dbCalls.slice(isoBefore).filter((c) => c.table === "user_sets" && c.op === "select");
  check("iso62: user_sets pull filters by the account", isoSetCalls.map((c) => c.filters && c.filters.user_id), ["u-1"]);
  const isoBulkBefore = dbCalls.length;
  await sandbox.fetchCloudBulkLists();
  const isoBulkCalls = dbCalls.slice(isoBulkBefore).filter((c) => c.table === "bulk_lists" && c.op === "select");
  check("iso62: bulk_lists pull filters by the account", isoBulkCalls.map((c) => c.filters && c.filters.user_id), ["u-1"]);
  sandbox.user = null;
  await sandbox.fetchCloudSets();
  check("iso62: logged out, no cloud pull at all", dbCalls.slice(isoBefore).filter((c) => c.table === "user_sets" && c.op === "select").length, 1);
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };

  // v3.62 audit follow-ups (G5/G6): parent deletes carry the account
  // filter, and the live subscriptions filter the two parent tables to
  // the caller — the child tables have no user_id column, so their
  // live feed stays unfiltered here and relies on RLS.
  const isoDelBefore = dbCalls.length;
  await sandbox.deleteCloudBulkList("blc-x");
  const isoBulkDel = dbCalls.slice(isoDelBefore).filter((c) => c.table === "bulk_lists" && c.op === "delete");
  check("iso62: bulk_lists delete filters by the account", isoBulkDel.map((c) => c.filters.user_id), ["u-1"]);
  sandbox.unsubscribeLive();
  sandbox.subscribeLive();
  const liveCh = mockChannels[mockChannels.length - 1];
  const liveFilter = {};
  liveCh.handlers.forEach((h) => { liveFilter[h.filter.table] = h.filter.filter || null; });
  check("iso62: live user_sets subscription filters by the account", liveFilter["user_sets"], "user_id=eq.u-1");
  check("iso62: live bulk_lists subscription filters by the account", liveFilter["bulk_lists"], "user_id=eq.u-1");
  check("iso62: live set_parts subscription has no account filter (no column)", liveFilter["set_parts"], null);
  check("iso62: live bulk_list_items subscription has no account filter (no column)", liveFilter["bulk_list_items"], null);

  // --- v3.33: BrickLink colour ids come from the LEGO colour in the
  // lot id, not the display colour (Trans-Green covers two LEGO
  // colours with different BrickLink ids).
  check("bl-colour: fluorescent trans-green is 16, not 20", sandbox.brickLinkColourId({ id: "4114505-30153-Transparent_Fluorescent_Green", colour: "Trans-Green" }), 16);
  check("bl-colour: plain trans-green is 20", sandbox.brickLinkColourId({ id: "x-30153-Transparent_Green", colour: "Trans-Green" }), 20);
  check("bl-colour: dark stone grey is 85", sandbox.brickLinkColourId({ id: "4211064-3747-Dark_Stone_Grey", colour: "Dark Grey" }), 85);
  check("bl-colour: trans-brown is 13", sandbox.brickLinkColourId({ id: "4552036-86209-Transparent_Brown", colour: "Trans-Brown" }), 13);
  check("bl-colour: not-specified has no id", sandbox.brickLinkColourId({ id: "4508647-2634-{Not_Specified}", colour: "White" }), undefined);
  check("bl-colour: unknown segment has no id", sandbox.brickLinkColourId({ id: "x-3001-Unknown_Colour", colour: "Black" }), undefined);
  check("fallback: fluorescent lot uses BrickLink 16", sandbox.fallbackImg({ id: "4114505-30153-Transparent_Fluorescent_Green", colour: "Trans-Green", cat: "Minifig / Accessories", setKey: "8961-1" }), "https://img.bricklink.com/ItemImage/PN/16/30153.png");

  // --- v3.33: Order remaining — BrickLink XML wanted list.
  // Reset 8961-1 counts to full, then: 3001 Black 6 left of 16,
  // 6141 fully found, sticker + not-specified lots left at full.
  const inv8961b = sandbox.getInventory("8961-1");
  const full8961b = {};
  inv8961b.items.forEach((it) => { full8961b[it.id] = it.qty; });
  full8961b["300126-3001-Black"] = 6;
  full8961b["614126-6141-Black"] = 0;
  sandbox.saveCounts("8961-1", full8961b);
  sandbox.setSelected(["8961-1"]);
  let r = sandbox.remainingXml();
  check("order-xml: 136 lines (139 lots - 1 done - 2 skipped)", r.lines, 136);
  check("order-xml: 416 pieces left", r.pieces, 416);
  check("order-xml: wraps in INVENTORY", r.xml.startsWith("<INVENTORY>") && r.xml.endsWith("</INVENTORY>"), true);
  check("order-xml: condition is new", r.xml.includes("<CONDITION>N</CONDITION>"), true);
  check("order-xml: item type is P", r.xml.includes("<ITEMTYPE>P</ITEMTYPE>"), true);
  const xml3001 = r.xml.slice(r.xml.indexOf("<ITEMID>3001</ITEMID>"), r.xml.indexOf("</ITEM>", r.xml.indexOf("<ITEMID>3001</ITEMID>")));
  check("order-xml: 3001 black remaining 6", xml3001.includes("<MINQTY>6</MINQTY>") && xml3001.includes("<COLOR>11</COLOR>"), true);
  check("order-xml: done lot is out", r.xml.includes("<ITEMID>6141</ITEMID>"), false);
  check("order-xml: sticker is out", r.xml.includes("85418"), false);
  check("order-xml: not-specified colour is out", r.xml.includes("2634"), false);
  check("order-xml: skipped lists both lots", r.skipped.map((s) => s.part).sort(), ["2634", "85418"]);
  // Multi-set: the same part+colour sums across sets.
  if (!sandbox.findSet("10305-1")) {
    sandbox.INVENTORIES["10305-1"] = fixtureInv10305;
    sandbox.sets.push({ key: "10305-1", set_num: "10305-1", set_name: "Test Set 2", total_parts: 5, total_lots: 2, user_set_id: "us-10305" });
    sandbox.saveLocalSets(sandbox.sets);
  }
  sandbox.INVENTORIES["10305-1"] = fixtureInv10305;
  const full94 = {};
  fixtureInv10294.items.forEach((it) => { full94[it.id] = it.qty; });
  sandbox.saveCounts("10294-1", full94);
  sandbox.setSelected(["8961-1", "10294-1"]);
  r = sandbox.remainingXml();
  check("order-xml: multi-set still 136 lines", r.lines, 136);
  check("order-xml: multi-set 426 pieces", r.pieces, 426);
  const xml3001b = r.xml.slice(r.xml.indexOf("<ITEMID>3001</ITEMID>"), r.xml.indexOf("</ITEM>", r.xml.indexOf("<ITEMID>3001</ITEMID>")));
  check("order-xml: 3001 sums to 12 across both sets", xml3001b.includes("<MINQTY>12</MINQTY>"), true);

  // --- v3.34: Order remaining — BrickStore .bsx for BrickLink's
  // file picker (the .xml is "not supported" there — Joseph, live
  // 2026-11-25). Same remaining set as the XML, same lines.
  sandbox.setSelected(["8961-1"]);
  const x = sandbox.remainingXml();
  const b = sandbox.remainingBsx();
  check("order-bsx: 136 lines", b.lines, 136);
  check("order-bsx: 416 pieces left", b.pieces, 416);
  check("order-bsx: wraps in BrickStoreXML", b.bsx.startsWith('<?xml version="1.0" encoding="UTF-8"?>') && b.bsx.includes("<BrickStoreXML>") && b.bsx.endsWith("</BrickStoreXML>"), true);
  check("order-bsx: has an Inventory", b.bsx.includes("<Inventory>") && b.bsx.includes("</Inventory>"), true);
  check("order-bsx: no DOCTYPE", b.bsx.includes("DOCTYPE"), false);
  check("order-bsx: item type is P", b.bsx.includes("<ItemTypeID>P</ItemTypeID>"), true);
  check("order-bsx: condition is new", b.bsx.includes("<Condition>N</Condition>"), true);
  const bsx3001 = b.bsx.slice(b.bsx.indexOf("<ItemID>3001</ItemID>"), b.bsx.indexOf("</Item>", b.bsx.indexOf("<ItemID>3001</ItemID>")));
  check("order-bsx: 3001 black remaining 6", bsx3001.includes("<Qty>6</Qty>") && bsx3001.includes("<ColorID>11</ColorID>"), true);
  check("order-bsx: done lot is out", b.bsx.includes("<ItemID>6141</ItemID>"), false);
  check("order-bsx: sticker is out", b.bsx.includes("85418"), false);
  check("order-bsx: not-specified colour is out", b.bsx.includes("2634"), false);
  check("order-bsx: skipped matches the XML", b.skipped, x.skipped);
  // Parse both formats back and compare part+colour+qty line by line.
  function parseBlXml(xml) {
    const out = [];
    const re = /<ITEM>([\s\S]*?)<\/ITEM>/g;
    let m;
    while ((m = re.exec(xml))) {
      const body = m[1];
      out.push({ part: /<ITEMID>([^<]+)<\/ITEMID>/.exec(body)[1], colour: Number(/<COLOR>(\d+)<\/COLOR>/.exec(body)[1]), qty: Number(/<MINQTY>(\d+)<\/MINQTY>/.exec(body)[1]) });
    }
    return out;
  }
  function parseBsx(bsx) {
    const out = [];
    const re = /<Item>([\s\S]*?)<\/Item>/g;
    let m;
    while ((m = re.exec(bsx))) {
      const body = m[1];
      out.push({ part: /<ItemID>([^<]+)<\/ItemID>/.exec(body)[1], colour: Number(/<ColorID>(\d+)<\/ColorID>/.exec(body)[1]), qty: Number(/<Qty>(\d+)<\/Qty>/.exec(body)[1]) });
    }
    return out;
  }
  check("order-bsx: parses back to the same lines as the XML", parseBsx(b.bsx), parseBlXml(x.xml));

  // --- v3.35: Rebrickable → BrickLink part numbers. Joseph hit the
  // bad numbers live 2026-11-25: BrickLink rejected 18 lines from a
  // pasted XML export. The 8961-1 export above (full counts, 3001
  // Black at 6, 6141 done) must contain none of the 14 bad numbers
  // as exact item ids — 3747b and 60470b contain "3747"/"60470" as
  // substrings, so the check runs on parsed item ids, not raw text —
  // and must contain the mapped numbers instead.
  const bad14 = ["30367", "30385", "30499", "3747", "41669", "54196", "60169", "60470", "60779", "6143", "64786", "73587", "86209", "88072"];
  const xmlById = {};
  parseBlXml(x.xml).forEach((l) => { (xmlById[l.part] = xmlById[l.part] || []).push(l); });
  check("bl-map: none of the 14 bad Rebrickable numbers is exported", bad14.some((p) => xmlById[p]), false);
  check("bl-map: 30367 is BrickLink 553 in both colours", xmlById["553"], [{ part: "553", colour: 11, qty: 2 }, { part: "553", colour: 85, qty: 2 }]);
  check("bl-map: 30385 is BrickLink 52 in three colours", xmlById["52"], [{ part: "52", colour: 14, qty: 2 }, { part: "52", colour: 17, qty: 2 }, { part: "52", colour: 98, qty: 2 }]);
  check("bl-map: 30499 is BrickLink 3684a, not the bare family number", xmlById["3684a"], [{ part: "3684a", colour: 34, qty: 1 }]);
  check("bl-map: 3747 is BrickLink 3747b", xmlById["3747b"], [{ part: "3747b", colour: 85, qty: 8 }]);
  check("bl-map: 41669 is BrickLink x346", xmlById["x346"], [{ part: "x346", colour: 4, qty: 24 }]);
  check("bl-map: 54196 is BrickLink 2654", xmlById["2654"], [{ part: "2654", colour: 12, qty: 2 }]);
  check("bl-map: 60169 orders 21 links of BrickLink 3711 per chain", xmlById["3711"], [{ part: "3711", colour: 85, qty: 21 }]);
  check("bl-map: 60470 is BrickLink 60470b", xmlById["60470b"], [{ part: "60470b", colour: 11, qty: 4 }]);
  check("bl-map: 60779 is BrickLink 2335", xmlById["2335"], [{ part: "2335", colour: 1, qty: 2 }]);
  check("bl-map: 6143 is BrickLink 3941", xmlById["3941"], [{ part: "3941", colour: 86, qty: 1 }]);
  check("bl-map: 64786 Trans-Red is Meltrox pm003", xmlById["pm003"], [{ part: "pm003", colour: 0, qty: 1 }]);
  check("bl-map: 64786 Trans-Blue is Glaciator pm004", xmlById["pm004"], [{ part: "pm004", colour: 0, qty: 1 }]);
  check("bl-map: 73587 is BrickLink 4592c02 (black lever)", xmlById["4592c02"], [{ part: "4592c02", colour: 1, qty: 4 }]);
  check("bl-map: 86209 is BrickLink 60601", xmlById["60601"], [{ part: "60601", colour: 13, qty: 1 }]);
  check("bl-map: 88072 is BrickLink 4623a", xmlById["4623a"], [{ part: "4623a", colour: 11, qty: 2 }]);
  // The minifig lines carry ITEMTYPE M (ItemTypeID M in the .bsx).
  const pm003Start = x.xml.lastIndexOf("<ITEM>", x.xml.indexOf("<ITEMID>pm003</ITEMID>"));
  const pm003Block = x.xml.slice(pm003Start, x.xml.indexOf("</ITEM>", pm003Start));
  check("bl-map: pm003 line is a minifig, colour 0", pm003Block.includes("<ITEMTYPE>M</ITEMTYPE>") && pm003Block.includes("<COLOR>0</COLOR>") && pm003Block.includes("<MINQTY>1</MINQTY>"), true);
  const pm004Start = x.xml.lastIndexOf("<ITEM>", x.xml.indexOf("<ITEMID>pm004</ITEMID>"));
  const pm004Block = x.xml.slice(pm004Start, x.xml.indexOf("</ITEM>", pm004Start));
  check("bl-map: pm004 line is a minifig, colour 0", pm004Block.includes("<ITEMTYPE>M</ITEMTYPE>") && pm004Block.includes("<COLOR>0</COLOR>") && pm004Block.includes("<MINQTY>1</MINQTY>"), true);
  const bsxPm003 = b.bsx.slice(b.bsx.indexOf("<ItemID>pm003</ItemID>"), b.bsx.indexOf("</Item>", b.bsx.indexOf("<ItemID>pm003</ItemID>")));
  check("bl-map: .bsx pm003 line is a minifig, colour 0", bsxPm003.includes("<ItemTypeID>M</ItemTypeID>") && bsxPm003.includes("<ColorID>0</ColorID>"), true);
  // The resolver itself, one line per bad number, plus the
  // pass-through and skip cases.
  check("bl-map: resolver 30367 → 553", sandbox.brickLinkPartFor({ id: "4161674-30367-Dark_Stone_Grey", colour: "Dark Grey" }, 2), { id: "553", type: "P", colour: 85, qty: 2 });
  check("bl-map: resolver 30385 → 52", sandbox.brickLinkPartFor({ id: "4541538-30385-Transparent_Blue", colour: "Trans-Blue" }, 2), { id: "52", type: "P", colour: 14, qty: 2 });
  check("bl-map: resolver 30499 → 3684a (bare 3684 is not a BrickLink item)", sandbox.brickLinkPartFor({ id: "4537923-30499-Bright_Yellowish_Green", colour: "Lime Green" }, 1), { id: "3684a", type: "P", colour: 34, qty: 1 });
  check("bl-map: resolver 3747 → 3747b", sandbox.brickLinkPartFor({ id: "4211064-3747-Dark_Stone_Grey", colour: "Dark Grey" }, 8), { id: "3747b", type: "P", colour: 85, qty: 8 });
  check("bl-map: resolver 41669 → x346", sandbox.brickLinkPartFor({ id: "4281515-41669-Bright_Orange", colour: "Orange" }, 24), { id: "x346", type: "P", colour: 4, qty: 24 });
  check("bl-map: resolver 54196 → 2654", sandbox.brickLinkPartFor({ id: "4278412-54196-Transparent", colour: "Clear" }, 2), { id: "2654", type: "P", colour: 12, qty: 2 });
  check("bl-map: resolver 60169 → 3711 ×21", sandbox.brickLinkPartFor({ id: "4516456-60169-Dark_Stone_Grey", colour: "Dark Grey" }, 1), { id: "3711", type: "P", colour: 85, qty: 21 });
  check("bl-map: resolver 60470 → 60470b", sandbox.brickLinkPartFor({ id: "4556158-60470-Black", colour: "" }, 4), { id: "60470b", type: "P", colour: 11, qty: 4 });
  check("bl-map: resolver 60779 → 2335", sandbox.brickLinkPartFor({ id: "4523403-60779-White", colour: "White" }, 2), { id: "2335", type: "P", colour: 1, qty: 2 });
  check("bl-map: resolver 6143 → 3941", sandbox.brickLinkPartFor({ id: "4211526-6143-Medium_Stone_Grey", colour: "Light Grey" }, 1), { id: "3941", type: "P", colour: 86, qty: 1 });
  check("bl-map: resolver 64786 Trans-Red → pm003", sandbox.brickLinkPartFor({ id: "4538017-64786-Transparent_Red", colour: "Trans-Red" }, 1), { id: "pm003", type: "M", colour: 0, qty: 1 });
  check("bl-map: resolver 64786 Trans-Blue → pm004", sandbox.brickLinkPartFor({ id: "4541465-64786-Transparent_Blue", colour: "Trans-Blue" }, 1), { id: "pm004", type: "M", colour: 0, qty: 1 });
  check("bl-map: resolver 64786 Trans-Orange → pm002", sandbox.brickLinkPartFor({ id: "4541468-64786-Transparent_Bright_Orange", colour: "Trans-Orange" }, 1), { id: "pm002", type: "M", colour: 0, qty: 1 });
  check("bl-map: resolver 64786 Trans-Neon-Green → pm005", sandbox.brickLinkPartFor({ id: "4541475-64786-Transparent_Fluorescent_Green", colour: "Trans-Green" }, 1), { id: "pm005", type: "M", colour: 0, qty: 1 });
  check("bl-map: resolver 73587 → 4592c02", sandbox.brickLinkPartFor({ id: "73737-73587-White", colour: "White" }, 4), { id: "4592c02", type: "P", colour: 1, qty: 4 });
  check("bl-map: resolver 86209 → 60601", sandbox.brickLinkPartFor({ id: "4552036-86209-Transparent_Brown", colour: "Trans-Brown" }, 1), { id: "60601", type: "P", colour: 13, qty: 1 });
  check("bl-map: resolver 88072 → 4623a", sandbox.brickLinkPartFor({ id: "4569733-88072-Black", colour: "" }, 2), { id: "4623a", type: "P", colour: 11, qty: 2 });
  // v3.43 — the seven numbers BrickLink rejected on Nov 27, 2026.
  check("bl-map: resolver 30367b → 553", sandbox.brickLinkPartFor({ id: "4158779-30367b-Black", colour: "Black" }, 2), { id: "553", type: "P", colour: 11, qty: 2 });
  check("bl-map: resolver 3062b → 3062", sandbox.brickLinkPartFor({ id: "6003001-3062b-White", colour: "White" }, 1), { id: "3062", type: "P", colour: 1, qty: 1 });
  check("bl-map: resolver 3650c → 3650b", sandbox.brickLinkPartFor({ id: "4211059-3650c-Dark_Stone_Grey", colour: "Dark Grey" }, 1), { id: "3650b", type: "P", colour: 85, qty: 1 });
  check("bl-map: resolver 4623 → 4623a", sandbox.brickLinkPartFor({ id: "462326-4623-Black", colour: "Black" }, 2), { id: "4623a", type: "P", colour: 11, qty: 2 });
  check("bl-map: resolver 59900 → 4589b", sandbox.brickLinkPartFor({ id: "4518029-59900-Bright_Orange", colour: "Orange" }, 1), { id: "4589b", type: "P", colour: 4, qty: 1 });
  check("bl-map: resolver 6126a → 6126", sandbox.brickLinkPartFor({ id: "6153407-6126a-Transparent_Fluorescent_Red_Orange", colour: "Trans-Neon Orange" }, 1), { id: "6126", type: "P", colour: 18, qty: 1 });
  check("bl-map: resolver 6141 → 4073", sandbox.brickLinkPartFor({ id: "614126-6141-Black", colour: "Black" }, 4), { id: "4073", type: "P", colour: 11, qty: 4 });
  check("bl-map: resolver passes a shared number through", sandbox.brickLinkPartFor({ id: "300126-3001-Black", colour: "Black" }, 6), { id: "3001", type: "P", colour: 11, qty: 6 });
  check("bl-map: resolver skips a rock monster in an unknown colour", sandbox.brickLinkPartFor({ id: "4578028-64786-Transparent_Yellow", colour: "Trans-Yellow" }, 1), { skip: "rock monster in Trans-Yellow — no known BrickLink minifig number" });

  // v3.43 — Sorting: volume is a stud-area proxy; price sorts read
  // the BrickOwl cache, unpriced last in both directions.
  check("sort: volume of a 2x4 is 8", sandbox.lotVolume("2 × 4 studs"), 8);
  check("sort: volume of a 12-long bar is 12", sandbox.lotVolume("12 studs long"), 12);
  check("sort: half-stud fractions parse", sandbox.lotVolume("5½ studs long"), 5.5);
  check("sort: a single stud is 1", sandbox.lotVolume("1 stud"), 1);
  check("sort: a minifig is 1", sandbox.lotVolume("minifig"), 1);
  check("sort: an unknown dim is 1", sandbox.lotVolume(""), 1);
  const sortLots = [
    { id: "300126-3001-Black", qty: 1, dim: "2 × 4 studs", colour: "Black" },
    { id: "614126-6141-Black", qty: 1, dim: "1 × 1 studs", colour: "Black" },
    { id: "602026-6020-Black", qty: 1, dim: "7 × 3 studs", colour: "Black" },
  ];
  sandbox.viewSort = "volAsc";
  check("sort: smallest to largest by default", sandbox.sortViewList(sortLots).map((l) => l.id), ["614126-6141-Black", "300126-3001-Black", "602026-6020-Black"]);
  sandbox.viewSort = "volDesc";
  check("sort: largest to smallest", sandbox.sortViewList(sortLots).map((l) => l.id), ["602026-6020-Black", "300126-3001-Black", "614126-6141-Black"]);
  sandbox.LS.set("bf:prices", {
    "3001|11": { usd: 0.5, at: Date.now() },
    "6020|11": { usd: 0.1, at: Date.now() },
  });
  sandbox.viewSort = "priceAsc";
  check("sort: cheapest first, unpriced last", sandbox.sortViewList(sortLots).map((l) => l.id), ["602026-6020-Black", "300126-3001-Black", "614126-6141-Black"]);
  sandbox.viewSort = "priceDesc";
  check("sort: most expensive first, unpriced last", sandbox.sortViewList(sortLots).map((l) => l.id), ["300126-3001-Black", "602026-6020-Black", "614126-6141-Black"]);
  sandbox.viewSort = "volAsc";
  sandbox.LS.set("bf:prices", {});

  // v3.46 — size from the name when the dim carries none: a big
  // part with no dim used to sort as size 1, ahead of the 1-studs.
  check("sort: propeller diameter reads from the name", sandbox.cardVolume({ id: "247926-2479-Black", dim: "", name: "Propeller 4 Blade 5 Diameter with Rounded Ends, Open Hub", colour: "Black" }), 5);
  check("sort: turntable teeth read from the name", sandbox.cardVolume({ id: "4490248-2856-Black", dim: "", name: "Technic Turntable Large Type 1 Base, 56 Tooth", colour: "Black" }), 7);
  check("sort: bar length reads from the name", sandbox.cardVolume({ id: "x-123-Black", dim: "", name: "Bar 4L (Lightsaber Blade / Wand)", colour: "Black" }), 4);
  check("sort: half pin reads from the name", sandbox.cardVolume({ id: "x-124-Black", dim: "", name: "Technic Pin 1/2 without Friction Ridges", colour: "Black" }), 0.5);
  check("sort: gear teeth read from the name", sandbox.cardVolume({ id: "x-125-Black", dim: "", name: "Technic Gear 12 Tooth Double Bevel", colour: "Black" }), 1.5);
  check("sort: millimetre diameter reads from the dim", sandbox.lotVolume("Ø62 mm"), 7.75);
  check("sort: a stored dim still wins over the name", sandbox.cardVolume({ id: "300126-3001-Black", dim: "2 × 4 studs", name: "Brick 2 x 4", colour: "Black" }), 8);
  check("sort: a nameless small part is still 1", sandbox.cardVolume({ id: "x-126-Black", dim: "", name: "Lever Small Base with Black Lever", colour: "Black" }), 1);
  const sortBigLots = [
    { id: "4490248-2856-Black", qty: 1, dim: "", name: "Technic Turntable Large Type 1 Base, 56 Tooth", colour: "Black" },
    { id: "614126-6141-Black", qty: 1, dim: "1 × 1 studs", name: "Tile 1 x 1", colour: "Black" },
    { id: "300126-3001-Black", qty: 1, dim: "2 × 4 studs", name: "Brick 2 x 4", colour: "Black" },
    { id: "247926-2479-Black", qty: 1, dim: "", name: "Propeller 4 Blade 5 Diameter with Rounded Ends, Open Hub", colour: "Black" },
  ];
  sandbox.viewSort = "volAsc";
  check("sort: turntable and propeller sort after the 2x4, not first", sandbox.sortViewList(sortBigLots).map((l) => l.id), ["614126-6141-Black", "247926-2479-Black", "4490248-2856-Black", "300126-3001-Black"]);

  // v3.64 — equal-area shapes group by footprint (Joseph's Dec 11
  // screenshot): every card below is area 6, and the scalar-only key
  // tied them all and fell back to part number, landing the 6×1
  // curved brick (42022) between the 3×2 sloped brick (3747b) and
  // the 3×2 wedge plates (43722/43723). The size tuple [area,
  // longest, shortest] groups every 2×3/3×2 ahead of the 6×1.
  check("sort64: 3x2 size key", sandbox.cardSizeKey({ id: "x-3747b-White", dim: "3 × 2 studs", colour: "White" }), [6, 3, 2]);
  check("sort64: 2x3 is the same footprint as 3x2", sandbox.cardSizeKey({ id: "x-3021-White", dim: "2 × 3 studs", colour: "White" }), [6, 3, 2]);
  check("sort64: 6x1 size key", sandbox.cardSizeKey({ id: "x-42022-White", dim: "6 × 1 studs", colour: "White" }), [6, 6, 1]);
  check("sort64: bar length keys as a 6x1 footprint", sandbox.cardSizeKey({ id: "x-123-Black", dim: "", name: "Bar 6L", colour: "Black" }), [6, 6, 1]);
  check("sort64: diameter keys as a square footprint", sandbox.cardSizeKey({ id: "247926-2479-Black", dim: "", name: "Propeller 4 Blade 5 Diameter with Rounded Ends, Open Hub", colour: "Black" }), [5, 5, 5]);
  const shotLots = [
    { id: "x-43723-Black", qty: 1, dim: "3 × 2 studs", colour: "Black", name: "Wedge Plate 3 x 2 Left" },
    { id: "x-42022-White", qty: 2, dim: "6 × 1 studs", colour: "White", name: "Brick Curved 6 x 1" },
    { id: "x-43722-Black", qty: 1, dim: "3 × 2 studs", colour: "Black", name: "Wedge Plate 3 x 2 Right" },
    { id: "x-3747b-White", qty: 1, dim: "3 × 2 studs", colour: "White", name: "Brick Sloped Inverted 33 3 x 2" },
    { id: "x-3021-White", qty: 4, dim: "2 × 3 studs", colour: "White", name: "Plate 2 x 3" },
    { id: "x-1111-White", qty: 2, dim: "2 × 3 studs", colour: "White", name: "Tile Special 2 x 3 with 2 Clips" },
  ];
  sandbox.viewSort = "volAsc";
  const shotAsc = sandbox.sortViewList(shotLots).map((l) => l.id);
  check("sort64: screenshot 3x2 cards group ahead of the 6x1", shotAsc, ["x-1111-White", "x-3021-White", "x-3747b-White", "x-43722-Black", "x-43723-Black", "x-42022-White"]);
  check("sort64: order is input-order independent", sandbox.sortViewList(shotLots.slice().reverse()).map((l) => l.id), shotAsc);
  sandbox.viewSort = "volDesc";
  check("sort64: largest to smallest is the exact reverse", sandbox.sortViewList(shotLots).map((l) => l.id), shotAsc.slice().reverse());
  // General monotonic order over a mixed set: areas rise, and equal
  // areas run compact footprint first, then longer/thinner.
  const mixLots = [
    { id: "x-9008-Black", qty: 1, dim: "2 × 8 studs", colour: "Black", name: "Plate 2 x 8" },
    { id: "x-9006-Black", qty: 1, dim: "6 × 1 studs", colour: "Black", name: "Brick Curved 6 x 1" },
    { id: "x-9012-Black", qty: 1, dim: "12 studs long", colour: "Black", name: "Technic Axle 12" },
    { id: "x-9001-Black", qty: 1, dim: "1 × 1 studs", colour: "Black", name: "Plate 1 x 1" },
    { id: "x-9016-Black", qty: 1, dim: "4 × 4 studs", colour: "Black", name: "Plate 4 x 4" },
    { id: "x-9004-Black", qty: 1, dim: "1 × 4 studs", colour: "Black", name: "Plate 1 x 4" },
    { id: "x-9003-Black", qty: 1, dim: "2 × 3 studs", colour: "Black", name: "Plate 2 x 3" },
    { id: "x-9002-Black", qty: 1, dim: "1 × 2 studs", colour: "Black", name: "Plate 1 x 2" },
    { id: "x-9009-Black", qty: 1, dim: "1 × 8 studs", colour: "Black", name: "Plate 1 x 8" },
    { id: "x-9007-Black", qty: 1, dim: "2 × 2 studs", colour: "Black", name: "Plate 2 x 2" },
    { id: "x-9010-Black", qty: 1, dim: "2 × 4 studs", colour: "Black", name: "Plate 2 x 4" },
  ];
  sandbox.viewSort = "volAsc";
  const mixSorted = sandbox.sortViewList(mixLots);
  check("sort64: mixed set orders smallest to largest", mixSorted.map((l) => l.id),
    ["x-9001-Black", "x-9002-Black", "x-9007-Black", "x-9004-Black", "x-9003-Black", "x-9006-Black", "x-9010-Black", "x-9009-Black", "x-9012-Black", "x-9016-Black", "x-9008-Black"]);
  check("sort64: size keys are monotonic across the mixed set",
    mixSorted.every((l, i) => i === 0 || sandbox.compareCardSize(mixSorted[i - 1], l) <= 0), true);
  sandbox.viewSort = "volDesc";
  check("sort64: mixed largest to smallest is the exact reverse",
    sandbox.sortViewList(mixLots).map((l) => l.id), mixSorted.map((l) => l.id).reverse());
  sandbox.viewSort = "volAsc";

  // v3.43 — Find later section at the bottom of the list.
  // (v3.71: bottomed pieces obey ALL filters — see v3.71 block.)
  const prevStatus43 = sandbox.statusFilter, prevColour43 = sandbox.colourFilter, prevType43 = sandbox.typeFilter;
  sandbox.LS.set("bf:bottom", []);
  check("bottom: starts unbottomed", sandbox.isBottomed("3001|Black"), false);
  sandbox.setBottomed("3001|Black", true);
  check("bottom: set sticks", sandbox.isBottomed("3001|Black"), true);
  check("bottom: saved to localStorage", sandbox.LS.get("bf:bottom", []), ["3001|Black"]);
  sandbox.setBottomed("3001|Black", false);
  check("bottom: unset sticks", sandbox.isBottomed("3001|Black"), false);
  sandbox.saveCounts("10294-1", { "300126-3001-Black": 6, "4211064-3747-Dark_Stone_Grey": 2, "4541538-30385-Transparent_Blue": 2 });
  sandbox.setBottomed("3001|Black", true);
  // v3.71: a colour filter that excludes the bottomed piece hides
  // it from Find later too, heading and all.
  sandbox.statusFilter = "needed"; sandbox.colourFilter = "Dark Grey"; sandbox.typeFilter = "all";
  sandbox.setSelected(["10294-1"]);
  while (sandbox.viewPending.length || sandbox.bottomPending.length) sandbox.renderNextChunk();
  check("bottom: no Find later banner when colour filter excludes it",
    $("setView").children.filter((n) => n.className === "find-later-banner").length, 0);
  const flOnlyGrids = $("setView").children.filter((n) => n.className === "card-grid");
  check("bottom: no Find later grid when colour filter excludes it",
    flOnlyGrids.some((g) => g.dataset.section === "bottom"), false);
  // Unfiltered: the main list holds the other pieces, Find later
  // holds the bottomed one, after the main list.
  sandbox.colourFilter = "all"; sandbox.statusFilter = "needed";
  sandbox.setSelected(["10294-1"]);
  while (sandbox.viewPending.length || sandbox.bottomPending.length) sandbox.renderNextChunk();
  const flGrids = $("setView").children.filter((n) => n.className === "card-grid");
  check("bottom: two grids unfiltered", flGrids.length, 2);
  check("bottom: the bottomed card is not in the main list", flGrids[0].children.some((c) => (c.dataset.key || "").indexOf("3001-Black") >= 0), false);
  check("bottom: the bottomed card is in Find later", flGrids[1].children.some((c) => (c.dataset.key || "").indexOf("3001-Black") >= 0), true);
  const flBannerEl = $("setView").children.find((n) => n.className === "find-later-banner");
  check("bottom: Find later sits after the main list", $("setView").children.indexOf(flBannerEl) > $("setView").children.indexOf(flGrids[0]), true);
  // Long-press: hold a card, the Bottom? confirm appears; cancel
  // leaves the piece where it was, confirming bottoms it.
  sandbox.setBottomed("3001|Black", false);
  sandbox.setSelected(["10294-1"]);
  while (sandbox.viewPending.length || sandbox.bottomPending.length) sandbox.renderNextChunk();
  const lpGrid = $("setView").children.filter((n) => n.className === "card-grid")[0];
  const lpCard = lpGrid.children[0]; // smallest first: the 1x1 crystal
  lpCard.listeners.pointerdown[0]({ clientX: 10, clientY: 10, button: 0, target: lpCard });
  await sleep(650);
  check("bottom: long-press opens the Bottom? confirm", sandbox.confirmModal.hidden, false);
  check("bottom: confirm asks Bottom?", sandbox.confirmTitleEl.textContent, "Bottom?");
  await sleep(300); // the overlay-click guard from the hold has expired
  sandbox.confirmModal.listeners.click[0]({ target: sandbox.confirmModal });
  check("bottom: cancel closes the confirm", sandbox.confirmModal.hidden, true);
  check("bottom: cancel bottoms nothing", sandbox.isBottomed("30385|Trans-Blue"), false);
  lpCard.listeners.pointerdown[0]({ clientX: 10, clientY: 10, button: 0, target: lpCard });
  await sleep(650);
  sandbox.confirmYesEl.listeners.click[0]();
  check("bottom: confirming Bottom? bottoms the piece", sandbox.isBottomed("30385|Trans-Blue"), true);
  check("bottom: confirming re-renders into Find later", $("setView").children.filter((n) => n.className === "find-later-banner").length, 1);
  sandbox.setBottomed("30385|Trans-Blue", false);
  sandbox.statusFilter = prevStatus43; sandbox.colourFilter = prevColour43; sandbox.typeFilter = prevType43;
  sandbox.setSelected(["8961-1"]);

  // v3.43 — bulk lists sync: first login uploads local lists, a qty
  // change on this phone queues a bulk_list_items upsert, and a
  // remote change arrives over Realtime without a refresh.
  const prevUser = sandbox.user;
  const prevBulkLists = sandbox.bulkLists.slice();
  const prevBulkIds = sandbox.LS.get("bf:bulkCloudIds", {});
  const prevBulkTombs = sandbox.LS.get("bf:deletedBulkLists", {});
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  sandbox.bulkLists = [];
  sandbox.saveBulkLists();
  sandbox.LS.set("bf:bulkCloudIds", {});
  sandbox.LS.set("bf:deletedBulkLists", {});
  sandbox.bulkMergedThisSession = {};
  const syncBl = sandbox.createBulkList("Sync test");
  sandbox.addScannedPart(syncBl.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(syncBl.id, "3001", "Brick 2 x 4", "Black");
  const bulkUpBefore = dbCalls.filter((c) => c.table === "bulk_list_items" && c.op === "upsert").length;
  await sandbox.ensureCloudBulkList(syncBl);
  check("bulk-sync: first login creates the cloud list", sandbox.bulkCloudIds()[syncBl.id], "blc-Sync-test");
  check("bulk-sync: first login uploads the parts", dbCalls.filter((c) => c.table === "bulk_list_items" && c.op === "upsert").length - bulkUpBefore, 1);
  check("bulk-sync: uploaded rows carry part, colour, qty", dbCalls.filter((c) => c.table === "bulk_list_items" && c.op === "upsert").pop().rows, [{ list_id: "blc-Sync-test", part: "3001", colour: "Black", qty: 2, kinda_qty: 0 }]);
  const qBefore = dbCalls.filter((c) => c.table === "bulk_list_items" && c.op === "upsert").length;
  sandbox.setScannedQty(syncBl.id, "3001", "Black", 5);
  await sleep(20); // the queued upsert flushes async
  check("bulk-sync: qty change queues an upsert", dbCalls.filter((c) => c.table === "bulk_list_items" && c.op === "upsert").length - qBefore, 1);
  cloudBulkItemsRows = [{ part: "3001", colour: "Black", qty: 9 }];
  fireBulkItems({ new: { list_id: "blc-Sync-test", part: "3001", colour: "Black", qty: 9 } });
  await sleep(20);
  check("bulk-sync: remote qty lands without a refresh", sandbox.bulkListQty(syncBl, "3001", "Black"), 9);
  cloudBulkItemsRows = null;
  // Deleting the list wipes the cloud rows; a failed wipe leaves a
  // tombstone, and the retry finishes it.
  const delBefore = dbCalls.filter((c) => c.table === "bulk_lists" && c.op === "delete").length;
  mockSb._deleteError = { message: "boom" };
  sandbox.deleteBulkList(syncBl.id);
  await sleep(20);
  check("bulk-sync: failed wipe leaves a tombstone", !!sandbox.deletedBulkLists()["blc-Sync-test"], true);
  mockSb._deleteError = null;
  await sandbox.retryDeletedBulkLists();
  check("bulk-sync: retry finishes the cloud delete", dbCalls.filter((c) => c.table === "bulk_lists" && c.op === "delete").length - delBefore, 1);
  check("bulk-sync: retry clears the tombstone", !!sandbox.deletedBulkLists()["blc-Sync-test"], false);
  sandbox.bulkLists = prevBulkLists;
  sandbox.saveBulkLists();
  sandbox.LS.set("bf:bulkCloudIds", prevBulkIds);
  sandbox.LS.set("bf:deletedBulkLists", prevBulkTombs);
  sandbox.bulkMergedThisSession = {};
  sandbox.user = prevUser;

  // v3.44 — Group like parts: one run per piece type, smallest to
  // largest inside each run, runs smallest to largest by their
  // average piece (v3.53: the smallest-piece key tied at volume 1
  // in a merged view and fell back to the type name).
  const prevSort44 = sandbox.viewSort;
  const prevStatus44 = sandbox.statusFilter, prevColour44 = sandbox.colourFilter, prevType44 = sandbox.typeFilter;
  sandbox.statusFilter = "needed"; sandbox.colourFilter = "all"; sandbox.typeFilter = "all";
  sandbox.viewSort = "groupAsc";
  sandbox.setSelected(["8961-1"]);
  const grouped = sandbox.sortViewList(sandbox.viewList());
  const gItems = grouped.map((it) => ({ cat: sandbox.displayCat(it), vol: sandbox.lotVolume(it.dim) }));
  const gRuns = [];
  gItems.forEach((g) => { if (!gRuns.length || gRuns[gRuns.length - 1].cat !== g.cat) gRuns.push({ cat: g.cat, vols: [] }); gRuns[gRuns.length - 1].vols.push(g.vol); });
  check("group: more than one type run (the test discriminates)", gRuns.length >= 3, true);
  check("group: no type reappears after another type", gRuns.length, new Set(gRuns.map((r) => r.cat)).size);
  check("group: smallest to largest inside each run", gRuns.every((r) => r.vols.every((v, i) => i === 0 || v >= r.vols[i - 1])), true);
  // v3.53 — the runs are ordered by their AVERAGE piece volume, not
  // their smallest piece: in a merged view nearly every type holds a
  // 1×1 piece, so smallest-piece ordering tied at volume 1 and fell
  // back to the type name, and the small Technic pieces sat near the
  // bottom instead of the top. Recompute each run's volumes with
  // cardVolume (the sort's own measure) and check the averages rise.
  const gRunsByCard = [];
  grouped.forEach((it) => { const c = sandbox.displayCat(it); if (!gRunsByCard.length || gRunsByCard[gRunsByCard.length - 1].cat !== c) gRunsByCard.push({ cat: c, vols: [] }); gRunsByCard[gRunsByCard.length - 1].vols.push(sandbox.cardVolume(it)); });
  const gAvgs = gRunsByCard.map((r) => r.vols.reduce((a, b) => a + b, 0) / r.vols.length);
  check("group: runs smallest to largest by average piece volume", gAvgs.every((v, i) => i === 0 || v >= gAvgs[i - 1] - 1e-9), true);

  // v3.44 — price sort audit: with an empty cache the sort is just
  // volume order, because nothing in the set view ever loaded prices.
  // Picking a price sort now fetches them on demand and says so.
  sandbox.LS.set("bf:prices", {});
  sandbox.viewPriceState = {};
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  const prevInvoke44 = invokeHandler;
  let viewPriceCalls = 0;
  invokeHandler = async (name, opts) => {
    if (name === "get-prices") {
      viewPriceCalls++;
      return { data: { ok: true, prices: (opts.body.items || []).map((it) => ({ key: it.key, usd: it.design_id === "3001" ? 0.05 : 0.1 })) }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.viewSort = "priceAsc";
  sandbox.saveCounts("10294-1", { "300126-3001-Black": 6, "4211064-3747-Dark_Stone_Grey": 2, "4541538-30385-Transparent_Blue": 2 });
  sandbox.setSelected(["10294-1"]);
  check("price44: picking a price sort with no prices says Loading prices…", $("setView").children.some((n) => n.className === "muted" && n.textContent === "Loading prices…"), true);
  await sleep(50);
  check("price44: the view fetched the set's prices", viewPriceCalls, 1);
  check("price44: prices landed in the cache", Object.keys(sandbox.loadPriceCache()).length > 0, true);
  const priceFirst = $("setView").children.filter((n) => n.className === "card-grid")[0].children.map((c) => c.dataset.key);
  check("price44: cheapest first after the fetch", priceFirst[0].indexOf("3001-Black") >= 0, true);
  check("price44: the note is gone once prices land", $("setView").children.some((n) => n.className === "muted" && n.textContent === "Loading prices…"), false);
  // Logged out: no fetch, and the note says so.
  sandbox.viewPriceState = {};
  sandbox.LS.set("bf:prices", {});
  sandbox.user = null;
  sandbox.setSelected(["10294-1"]);
  check("price44: logged out, the note says to log in", $("setView").children.some((n) => n.className === "muted" && n.textContent.indexOf("Log in first") === 0), true);
  check("price44: logged out, no fetch attempted", viewPriceCalls, 1);
  // A bad BrickOwl key: the note names the key instead of a silent $0.
  sandbox.viewPriceState = {};
  sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
  invokeHandler = async (name) => (name === "get-prices" ? { data: { ok: false, error: "no_api_key" }, error: null } : { data: null, error: { message: "no handler" } });
  sandbox.setSelected(["10294-1"]);
  await sleep(50);
  check("price44: a bad key shows the setup message", $("setView").children.some((n) => n.className === "muted" && n.textContent.indexOf("API4BRICKS_API_KEY") >= 0), true);
  invokeHandler = prevInvoke44;
  sandbox.user = prevUser;
  sandbox.viewPriceState = {};
  sandbox.LS.set("bf:prices", {});
  sandbox.viewSort = prevSort44;
  sandbox.statusFilter = prevStatus44; sandbox.colourFilter = prevColour44; sandbox.typeFilter = prevType44;
  sandbox.setSelected(["8961-1"]);
  // End to end: a rock monster in a colour with no known minifig is
  // skipped and reported, never exported blindly.
  sandbox.INVENTORIES["10306-1"] = { set: "10306-1 Test Monster", lots: 1, pieces: 1, tiers: { 1: "MOST LIKELY IN BULK", 2: "MEDIUM — WORTH A DIG", 3: "LEAST LIKELY IN BULK" }, items: [{ id: "4578028-64786-Transparent_Yellow", qty: 1, dim: "1 stud", colour: "Trans-Yellow", any: false, tier: 3, cat: "Minifig / Accessories", img: "https://example.test/4578028.jpg", name: "Rock Monster Mini Assemb." }] };
  sandbox.sets.push({ key: "10306-1", set_num: "10306-1", set_name: "Test Monster", total_parts: 1, total_lots: 1, user_set_id: "us-10306" });
  sandbox.saveLocalSets(sandbox.sets);
  sandbox.saveCounts("10306-1", { "4578028-64786-Transparent_Yellow": 1 });
  sandbox.setSelected(["10306-1"]);
  const rSkip = sandbox.remainingXml();
  check("bl-map: unmapped rock-monster colour exports zero lines", rSkip.lines, 0);
  check("bl-map: unmapped rock-monster colour is skipped and reported", rSkip.skipped, [{ part: "64786", colour: "Trans-Yellow", qty: 1, reason: "rock monster in Trans-Yellow — no known BrickLink minifig number" }]);
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "10306-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["10306-1"];
  sandbox.setSelected(["8961-1"]);
  // Multi-set: the same part+colour sums across sets, in both formats.
  sandbox.setSelected(["8961-1", "10294-1"]);
  const bm = sandbox.remainingBsx();
  const bsx3001m = bm.bsx.slice(bm.bsx.indexOf("<ItemID>3001</ItemID>"), bm.bsx.indexOf("</Item>", bm.bsx.indexOf("<ItemID>3001</ItemID>")));
  check("order-bsx: multi-set 3001 sums to 12", bsx3001m.includes("<Qty>12</Qty>"), true);
  check("order-bsx: multi-set parses to the same lines as the XML", parseBsx(bm.bsx), parseBlXml(sandbox.remainingXml().xml));

  // --- v3.33: bulk lists are local-only, parts stack by part+colour.
  const bl = sandbox.createBulkList("Test bin");
  check("bulk: created with an id", bl.id.slice(0, 3), "bl-");
  sandbox.addScannedPart(bl.id, "3001", "Brick 2 x 4", "Black");
  check("bulk: one scanned part", sandbox.findBulkList(bl.id).parts, [{ part: "3001", name: "Brick 2 x 4", colour: "Black", qty: 1, kinda: 0, img: "https://img.bricklink.com/ItemImage/PN/11/3001.png" }]);
  sandbox.addScannedPart(bl.id, "3001", "Brick 2 x 4", "Black");
  check("bulk: same part+colour stacks", sandbox.findBulkList(bl.id).parts[0].qty, 2);
  sandbox.addScannedPart(bl.id, "3001", "Brick 2 x 4", "Red");
  check("bulk: same part, other colour is a second row", sandbox.findBulkList(bl.id).parts.length, 2);
  check("bulk: saved to localStorage", JSON.parse(sandbox.localStorage.getItem("bf:bulkLists")).length, 1);
  sandbox.setScannedQty(bl.id, "3001", "Black", 1);
  check("bulk: stepper down", sandbox.findBulkList(bl.id).parts[0].qty, 1);
  sandbox.setScannedQty(bl.id, "3001", "Red", 0);
  check("bulk: stepper to zero removes the row", sandbox.findBulkList(bl.id).parts.length, 1);
  sandbox.deleteBulkList(bl.id);
  check("bulk: delete removes the list", sandbox.findBulkList(bl.id), null);

  // --- v3.33: Brickognize response parsing (live shape verified
  // 2026-11-25: { items: [{ id, name, score }] }, empty when nothing).
  check("brickognize: parses the best match", sandbox.parseBrickognizeResponse({ items: [{ id: "3001", name: "Brick 2 x 4", score: 0.97 }] }), { part: "3001", name: "Brick 2 x 4", score: 0.97, box: null });
  check("brickognize: empty items is null", sandbox.parseBrickognizeResponse({ items: [] }), null);
  check("brickognize: missing items is null", sandbox.parseBrickognizeResponse({}), null);
  check("brickognize: match without an id is null", sandbox.parseBrickognizeResponse({ items: [{ name: "Brick 2 x 4" }] }), null);
  // v3.36: the top-level bounding_box rides along (live shape verified
  // 2026-11-26: pixel coords in the submitted image).
  check("brickognize: bounding_box is kept", sandbox.parseBrickognizeResponse({ items: [{ id: "3001", name: "Brick 2 x 4", score: 0.74 }], bounding_box: { left: 1.6, upper: 25.2, right: 191.8, lower: 165.8, image_width: 192, image_height: 192, score: 0.98 } }), { part: "3001", name: "Brick 2 x 4", score: 0.74, box: { left: 1.6, upper: 25.2, right: 191.8, lower: 165.8, image_width: 192, image_height: 192 } });
  check("brickognize: a partial box is dropped", sandbox.parseBrickognizeResponse({ items: [{ id: "3001", name: "Brick 2 x 4", score: 0.74 }], bounding_box: { left: 1, upper: 2 } }), { part: "3001", name: "Brick 2 x 4", score: 0.74, box: null });

  // --- v3.33: scan confirm card — added on identify, Cancel undoes it.
  const scanList = sandbox.createBulkList("Scan test");
  sandbox.handleIdentified(scanList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,xxx");
  check("scan: piece added on identify", sandbox.findBulkList(scanList.id).parts, [{ part: "3001", name: "Brick 2 x 4", colour: "Black", qty: 1, kinda: 0, img: "https://img.bricklink.com/ItemImage/PN/11/3001.png" }]);
  check("scan: confirm card shows the part number", sandbox.scanPartNumEl.textContent, "3001");
  check("scan: confirm card shows the name", sandbox.scanPartNameEl.textContent, "Brick 2 x 4");
  check("scan: confirm card shows confidence", sandbox.scanScoreEl.textContent, "Confidence 97%");
  sandbox.scanColourSel.value = "Red";
  sandbox.scanColourSel.listeners.change[0]({ target: sandbox.scanColourSel });
  check("scan: colour change moves the piece", sandbox.findBulkList(scanList.id).parts, [{ part: "3001", name: "Brick 2 x 4", colour: "Red", qty: 1, kinda: 0, img: "https://img.bricklink.com/ItemImage/PN/5/3001.png" }]);
  sandbox.scanCancelBtn.listeners.click[0]();
  check("scan: Cancel removes the piece", sandbox.findBulkList(scanList.id).parts, []);
  check("scan: Cancel hides the confirm card", sandbox.scanConfirmEl.hidden, true);
  sandbox.handleIdentified(scanList.id, "3001", "Brick 2 x 4", 0.4, "data:image/jpeg;base64,yyy");
  check("scan: low confidence is flagged", sandbox.scanScoreEl.textContent.includes("Low confidence"), true);
  sandbox.scanDoneBtn.listeners.click[0]();
  check("scan: Done keeps the piece", sandbox.findBulkList(scanList.id).parts.length, 1);
  check("scan: Done hides the confirm card", sandbox.scanConfirmEl.hidden, true);

  // --- v3.35: scan assignment popup — Done asks where the piece
  // goes. The scan test above left the popup open; close it first.
  sandbox.closeScanAssign();
  sandbox.scanState.lastColour = "Black";
  const inv8961d = sandbox.getInventory("8961-1");
  const full8961d = {};
  inv8961d.items.forEach((it) => { full8961d[it.id] = it.qty; });
  full8961d["300126-3001-Black"] = 6;
  full8961d["614126-6141-Black"] = 0;
  sandbox.saveCounts("8961-1", full8961d);
  const full94d = {};
  fixtureInv10294.items.forEach((it) => { full94d[it.id] = it.qty; });
  sandbox.saveCounts("10294-1", full94d);
  const full05d = {};
  fixtureInv10305.items.forEach((it) => { full05d[it.id] = it.qty; });
  sandbox.saveCounts("10305-1", full05d);
  const assignList = sandbox.createBulkList("Assign test");
  sandbox.handleIdentified(assignList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,zzz");
  sandbox.scanDoneBtn.listeners.click[0]();
  check("assign: Done opens the popup", sandbox.scanAssignModal.hidden, false);
  check("assign: bulk list is the first row", sandbox.scanAssignList.children[0].textContent, "Keep 1 in bulk list");
  const assignRows = sandbox.scanAssignList.children.slice(1).filter((b) => !b.children[0].textContent.startsWith("≈"));
  check("assign: every set needing the piece is listed", assignRows.map((b) => b.children[0].textContent).sort(), ["Crystal Sweeper", "Test Set 2", "Test Ship", "test-2"]);
  const assignRow8961 = assignRows.find((b) => b.children[0].textContent === "Crystal Sweeper");
  const assignRow10294 = assignRows.find((b) => b.children[0].textContent === "Test Ship");
  const assignRow10305 = assignRows.find((b) => b.children[0].textContent === "Test Set 2");
  const assignRowTest2 = assignRows.find((b) => b.children[0].textContent === "test-2");
  check("assign: 8961-1 row shows its need and progress", assignRow8961.children[1].children[2].textContent, "6 of 16 left");
  check("assign: 10294-1 row shows its need and progress", assignRow10294.children[1].children[2].textContent, "6 of 6 left");
  check("assign: 10305-1 row shows its need and progress", assignRow10305.children[1].children[2].textContent, "3 of 3 left");
  check("assign: test-2 row shows its need and progress", assignRowTest2.children[1].children[2].textContent, "2 of 2 left");
  assignRow8961.children[1].children[1].listeners.click[0]();
  check("assign: tapping 8961-1 credits the piece there", JSON.parse(sandbox.localStorage.getItem("bf:counts:8961-1"))["300126-3001-Black"], 5);
  check("assign: piece leaves the bulk list", sandbox.findBulkList(assignList.id).parts, []);
  check("assign77: popup stays open after assigning", sandbox.scanAssignModal.hidden, false);
  sandbox.closeScanAssign();
  // The bulk row keeps the piece where it is.
  sandbox.handleIdentified(assignList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,zzz2");
  sandbox.scanDoneBtn.listeners.click[0]();
  sandbox.scanAssignList.children[0].listeners.click[0]();
  check("assign: bulk row keeps the piece in the list", sandbox.findBulkList(assignList.id).parts.length, 1);
  check("assign: bulk row closes the popup", sandbox.scanAssignModal.hidden, true);
  // A piece no tracked set needs exact but kinda works for (red 3001,
  // sets need it black): v3.75 popup offers the kinda rows.
  sandbox.handleIdentified(assignList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,zzz3");
  sandbox.scanColourSel.value = "Red";
  sandbox.scanColourSel.listeners.change[0]({ target: sandbox.scanColourSel });
  sandbox.scanDoneBtn.listeners.click[0]();
  check("assign75: red piece opens kinda popup", sandbox.scanAssignModal.hidden, false);
  check("assign75: kinda row for Crystal Sweeper",
    sandbox.scanAssignList.children.some((b) => b.children[0] && b.children[0].textContent.startsWith("≈ Kinda for Crystal Sweeper")), true);
  sandbox.closeScanAssign();
  check("assign75: closing returns to scanning", sandbox.scanControlsEl.hidden, false);
  check("assign: red piece stays in the bulk list", sandbox.findBulkList(assignList.id).parts.length, 2);
  // Cancel still closes the popup and keeps the piece, when a set
  // does need it and the popup opens.
  sandbox.scanState.lastColour = "Black";
  sandbox.handleIdentified(assignList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,zzz3b");
  sandbox.scanDoneBtn.listeners.click[0]();
  check("assign: popup opens for a needed piece", sandbox.scanAssignModal.hidden, false);
  const assignBox = sandbox.scanAssignModal.children[0];
  const assignCancel = assignBox.children.find((c) => c.textContent === "Cancel");
  assignCancel.listeners.click[0]();
  check("assign: Cancel keeps the pieces in the bulk list", sandbox.bulkListPieces(sandbox.findBulkList(assignList.id)), 3);
  check("assign: Cancel closes the popup", sandbox.scanAssignModal.hidden, true);
  // Escape closes the popup and keeps the piece, too.
  sandbox.scanState.lastColour = "Black";
  sandbox.handleIdentified(assignList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,zzz4");
  sandbox.scanDoneBtn.listeners.click[0]();
  check("assign: popup opens again for the next piece", sandbox.scanAssignModal.hidden, false);
  sandbox.document.listeners.keydown[0]({ key: "Escape" });
  check("assign: Escape closes the popup", sandbox.scanAssignModal.hidden, true);
  check("assign: Escape keeps the piece in the bulk list", sandbox.bulkListPieces(sandbox.findBulkList(assignList.id)), 4);

  // --- v3.33: scan picker — create a list, no camera here.
  sandbox.openScanPicker();
  check("scan: picker opens", sandbox.scanPickerModal.hidden, false);
  sandbox.scanNewNameInput.value = "  Picker list  ";
  sandbox.scanCreateBtn.listeners.click[0]();
  await sleep(10);
  check("scan: creating a list opens the scanner for it", sandbox.scanOverlay.hidden, false);
  check("scan: the new list exists", sandbox.bulkLists.some((l) => l.name === "Picker list"), true);
  check("scan: no camera in this environment is reported", sandbox.scanStatusEl.textContent, "This browser can't open the camera — pick a photo below instead.");
  sandbox.closeScan();
  check("scan: closing hides the overlay", sandbox.scanOverlay.hidden, true);

  // --- v3.33: Order remaining button + modal (copy/download fallbacks
  // in this environment have no clipboard or Blob).
  sandbox.setSelected(["8961-1"]);
  sandbox.renderSetView();
  const setView = sandbox.document.getElementById("setView");
  const orderBtn = setView.children.find((c) => c.textContent === "Order remaining");
  check("order: button is under the title", !!orderBtn, true);
  orderBtn.listeners.click[0]();
  check("order: modal opens", sandbox.orderModal.hidden, false);
  check("order: modal holds the XML", sandbox.orderXmlText.value.startsWith("<INVENTORY>"), true);
  check("order: modal XML has the 3001 line", sandbox.orderXmlText.value.includes("<ITEMID>3001</ITEMID>"), true);
  check("order: .bsx button names the BrickLink file picker", sandbox.orderBsxBtn.textContent.includes("BrickLink") && sandbox.orderBsxBtn.textContent.includes("upload picker"), true);
  check("order: .xml button names Rebrickable", sandbox.orderXmlBtn.textContent.includes("Rebrickable"), true);
  check("order: copy button names the XML-format tab", sandbox.orderCopyBtn.textContent.includes("Upload BrickLink XML format"), true);
  check("order: summary names both routes", sandbox.orderSummaryEl.textContent.includes("file picker") && sandbox.orderSummaryEl.textContent.includes("Upload BrickLink XML format"), true);
  sandbox.downloadRemainingBsx();
  check("order: .bsx download fallback tells the user", sandbox.orderStatusEl.textContent, "Download didn't work here — use Copy instead.");
  sandbox.copyRemainingXml();
  check("order: copy fallback tells the user", sandbox.orderStatusEl.textContent, "Text selected — copy it by hand.");
  sandbox.downloadRemainingXml();
  check("order: download fallback tells the user", sandbox.orderStatusEl.textContent, "Download didn't work here — use Copy instead.");
  sandbox.hideOrderModal();
  check("order: modal closes", sandbox.orderModal.hidden, true);

  // --- v3.56: Order remaining modal scrolls (Joseph, live 2026-11-30:
  // the centred box ran past the fold on a long skipped list and the
  // downloads were unreachable — no scroll at all). Same shape as the
  // optimizer apply popup: the box caps at the viewport, the middle
  // scrolls, the download buttons stay put. The skipped list is a
  // collapsed <details> with the count in the summary, so sixty
  // unmapped lots no longer bury the buttons.
  sandbox.setSelected(["8961-1"]);
  sandbox.renderSetView();
  const orderBtn56 = setView.children.find((c) => c.textContent === "Order remaining");
  orderBtn56.listeners.click[0]();
  const orderBox56 = sandbox.orderModal.children[0];
  const orderScroll56 = orderBox56.children.find((c) => c.className.includes("order-scroll"));
  check("order56: middle is the scrolling element", !!orderScroll56, true);
  check("order56: summary, skipped, XML and status live inside the scroll", [orderScroll56.children.indexOf(sandbox.orderSummaryEl) >= 0, orderScroll56.children.indexOf(sandbox.orderSkippedEl) >= 0, orderScroll56.children.indexOf(sandbox.orderXmlText) >= 0, orderScroll56.children.indexOf(sandbox.orderStatusEl) >= 0], [true, true, true, true]);
  const orderRow56 = orderBox56.children.find((c) => c.className.includes("confirm-buttons"));
  check("order56: button row is outside the scroll, under it", [!!orderRow56, orderRow56.children.indexOf(sandbox.orderBsxBtn) >= 0, orderRow56.children.indexOf(sandbox.orderXmlBtn) >= 0, orderRow56.children.indexOf(sandbox.orderCopyBtn) >= 0], [true, true, true, true]);
  check("order56: skipped list is a collapsed details", sandbox.orderSkippedEl.tagName, "DETAILS");
  check("order56: summary names the skipped count", sandbox.orderSkippedSummary.textContent.includes("2 lots"), true);
  check("order56: full skipped list is inside the details", sandbox.orderSkippedList.textContent.includes("85418") && sandbox.orderSkippedList.textContent.includes("2634"), true);
  check("order56: modal still holds the .bsx too", sandbox.lastRemainingBsx.includes("<BrickStoreXML>"), true);
  // Helpers, at Joseph's scale: sixty skipped lots.
  const fakeSkipped = [];
  for (let i = 0; i < 60; i++) fakeSkipped.push({ part: "3024", colour: "Dark Tan", qty: 1, reason: "no BrickLink colour id for this colour" });
  check("order56: summary counts sixty lots", sandbox.skippedSummaryText(fakeSkipped).includes("60 lots"), true);
  check("order56: empty skipped list is the any-colour note", sandbox.skippedSummaryText([]), "Any-colour lots are ordered in the colour pictured.");
  // The empty case in the modal: nothing selected, details hidden,
  // the any-colour note moves into the summary paragraph.
  const selSave56 = sandbox.selectedKeys.slice();
  sandbox.selectedKeys = [];
  sandbox.showOrderModal();
  check("order56: empty case hides the details", sandbox.orderSkippedEl.hidden, true);
  check("order56: empty case keeps the any-colour note", sandbox.orderSummaryEl.textContent.includes("Any-colour lots are ordered in the colour pictured."), true);
  check("order56: empty case says nothing is left", sandbox.orderSummaryEl.textContent.includes("Nothing left to order"), true);
  sandbox.selectedKeys = selSave56;
  sandbox.hideOrderModal();
  check("order56: modal closes again", sandbox.orderModal.hidden, true);

  // --- v3.57: Order remaining chunks (Joseph, live 2026-11-30: the
  // full ~6,000-line / ~860KB export never reached BrickLink intact
  // — the paste came back cut off mid-file, "MINQTY must be
  // terminated" + "structures must start and end within the same
  // entity". The export itself parses clean at that scale; the
  // failure is the size of one document). Each chunk is a complete
  // document of at most ORDER_CHUNK_LINES lines; import one chunk
  // at a time into the same wanted list (BrickLink adds quantities).
  // Small chunk size here so the 135-line fixture actually splits.
  sandbox.setSelected(["8961-1"]);
  const full57 = sandbox.remainingXml();
  sandbox.ORDER_CHUNK_LINES = 5;
  const c5 = sandbox.remainingChunks();
  check("order57: 136 lines split into 28 chunks of 5", c5.chunks.length, 28);
  check("order57: every chunk is at most 5 lines", c5.chunks.every((c) => c.lines <= 5), true);
  check("order57: chunks hold exactly the full line count", c5.chunks.reduce((a, c) => a + c.lines, 0), full57.lines);
  const fullQty57 = parseBlXml(full57.xml).reduce((a, l) => a + l.qty, 0);
  check("order57: chunk pieces sum to the full export's quantities", c5.chunks.reduce((a, c) => a + c.pieces, 0), fullQty57);
  const allChunkLines = [];
  c5.chunks.forEach((c) => parseBlXml(c.xml).forEach((l) => allChunkLines.push(l)));
  check("order57: chunk XMLs together parse back to the full export", allChunkLines, parseBlXml(full57.xml));
  check("order57: a chunk's .bsx parses to the same lines as its XML", parseBsx(c5.chunks[1].bsx), parseBlXml(c5.chunks[1].xml));
  check("order57: chunk 2 holds lines 6-10 of the full export", parseBlXml(c5.chunks[1].xml), parseBlXml(full57.xml).slice(5, 10));
  // XML-escaping: one stray & or < must not break the document.
  check("order57: xmlEsc escapes all five", sandbox.xmlEsc("A&B<C>\"D'E"), "A&amp;B&lt;C&gt;&quot;D&apos;E");
  check("order57: a part id with & exports escaped", sandbox.xmlForItems([{ part: "12&34", type: "P", colour: 11, qty: 2 }]).includes("<ITEMID>12&amp;34</ITEMID>"), true);
  // The modal: chunk picker appears, defaults to chunk 1, the three
  // actions follow the selected chunk, All restores the full file.
  sandbox.renderSetView();
  const orderBtn57 = setView.children.find((c) => c.textContent === "Order remaining");
  orderBtn57.listeners.click[0]();
  check("order57: chunk row shows for a split list", sandbox.orderChunkRow.hidden, false);
  check("order57: All + 28 chunk buttons", sandbox.orderChunkBtns.length, 29);
  check("order57: chunk 1 is active on open", sandbox.orderChunkBtns[1].className.includes(" on"), true);
  check("order57: modal opens on chunk 1", sandbox.orderXmlText.value, sandbox.orderChunks[0].xml);
  check("order57: summary names the chunk", sandbox.orderSummaryEl.textContent.includes("Chunk 1 of 28"), true);
  sandbox.orderChunkBtns[2].listeners.click[0]();
  check("order57: tapping chunk 2 loads its XML", sandbox.orderXmlText.value, sandbox.orderChunks[1].xml);
  check("order57: chunk 2 is active after the tap", sandbox.orderChunkBtns[2].className.includes(" on"), true);
  check("order57: chunk 2 file is named for the chunk", sandbox.remainingFileName("xml"), "bulk-finder-remaining-8961-1-chunk2of28.xml");
  sandbox.orderChunkBtns[0].listeners.click[0]();
  check("order57: All restores the full XML", sandbox.orderXmlText.value, full57.xml);
  check("order57: All file has no chunk suffix", sandbox.remainingFileName("xml"), "bulk-finder-remaining-8961-1.xml");
  sandbox.hideOrderModal();
  // Back to the real chunk size: 136 lines is one chunk, the picker
  // hides and the modal looks exactly as before.
  sandbox.ORDER_CHUNK_LINES = 1000;
  orderBtn57.listeners.click[0]();
  check("order57: one chunk hides the picker", sandbox.orderChunkRow.hidden, true);
  check("order57: one chunk shows the full list", sandbox.orderSummaryEl.textContent.includes(full57.lines + " lines"), true);
  sandbox.hideOrderModal();

  // --- v3.58: the .bsx download must not carry an XML MIME type
  // (Joseph, live 2026-11-30: tapping "Download .bsx" saved an .xml
  // file on his Android — the Blob was labelled 'application/xml',
  // so Android renamed it to .xml and BrickLink's file picker
  // rejected it as "not supported"). A Blob with no type keeps the
  // .bsx name from the download attribute; the content is still the
  // BrickStoreXML the picker accepts. The harness has no Blob or
  // URL, so stub both here (URL stays stubbed: app.js never does
  // `new URL(`, only createObjectURL/revokeObjectURL).
  let blob58 = null, anchor58 = null;
  const realBlob58 = sandbox.Blob;
  const realCreate58 = doc.createElement.bind(doc);
  sandbox.Blob = function (parts, opts) { blob58 = { parts: parts, type: (opts && opts.type) || "" }; };
  sandbox.URL = { createObjectURL: function () { return "blob:stub58"; }, revokeObjectURL: function () {} };
  doc.createElement = function (tag) { const el = realCreate58(tag); if (tag === "a") anchor58 = el; return el; };
  sandbox.setSelected(["8961-1"]);
  sandbox.renderSetView();
  const orderBtn58 = setView.children.find((c) => c.textContent === "Order remaining");
  orderBtn58.listeners.click[0]();
  anchor58 = null;
  sandbox.downloadRemainingBsx();
  check("order58: .bsx Blob carries no MIME type", blob58 && blob58.type, "");
  check("order58: .bsx Blob holds the BrickStoreXML", blob58 && blob58.parts[0].startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<BrickStoreXML>"), true);
  check("order58: download filename ends in .bsx", anchor58 && anchor58.download.endsWith(".bsx"), true);
  check("order58: download filename is the remaining file", anchor58 && anchor58.download, "bulk-finder-remaining-8961-1.bsx");
  check("order58: the anchor was clicked", anchor58 && anchor58._clicked, true);
  check("order58: download reports success", sandbox.orderStatusEl.textContent.includes("Downloaded bulk-finder-remaining-8961-1.bsx"), true);
  sandbox.Blob = realBlob58; doc.createElement = realCreate58;
  sandbox.hideOrderModal();

  // --- v3.59: the 23 part numbers BrickLink rejected on Joseph's
  // Nov 30 upload (36 lines) now map to their BrickLink numbers.
  // Verified Nov 30, 2026 (BrickLink's own pages for 2429c01/92946/
  // 553; Brick Architect, Brick Explorer, LDraw keywords, ToyPro).
  var map59 = [
    ["54657", "44302"], ["11153", "61678"], ["14226c11", "x127c10pb01"],
    ["4032a", "4032"], ["1927", "2429c01"], ["85045c01pr0001", "85045c01pb01"],
    ["3069b", "3069"], ["973c01h12pr1432", "973pb0536c01"],
    ["3070b", "3070"], ["61406pat0004", "61406pb03"], ["6223", "3003"],
    ["42135", "32039"], ["3262", "553"], ["3484", "48729b"], ["60897", "4085d"],
    ["64867pr0003", "64867pb01"], ["3040b", "3040"], ["15672", "92946"],
    ["298c02", "4592c02"], ["72206", "72206pb01"], ["970c28pr0122", "970c07pb03"],
    ["61332", "2780"],
  ];
  for (var i59 = 0; i59 < map59.length; i59++) {
    check("map59: " + map59[i59][0] + " -> " + map59[i59][1], sandbox.brickLinkPartNum(map59[i59][0]), map59[i59][1]);
  }
  // v3.60 — the printed head has NO verified BrickLink number:
  // 3626bpb0367 was Bricker's construction and BrickLink's uploader
  // rejected it, so the lot is skipped and reported, never exported
  // with a guessed number.
  var head60 = sandbox.brickLinkPartFor({ id: "4542173-3626bpr0558-Bright_Yellow" }, 1);
  check("map60: printed head is skipped", !!head60.skip, true);
  check("map60: printed head skip names the rejected number", head60.skip.indexOf("3626bpb0367") >= 0, true);
  check("map60: printed head has no export id", head60.id, undefined);
  // The string counts 10L on BrickLink, 11L on Rebrickable.
  var str59 = sandbox.brickLinkPartFor({ id: "6096955-14226c11-Black" }, 1);
  check("map59: string id", str59.id, "x127c10pb01");
  check("map59: string colour is Black", str59.colour, 11);
  // The hinge assembly stays one line, not two parts.
  var hinge59 = sandbox.brickLinkPartFor({ id: "6672302-1927-Black" }, 4);
  check("map59: hinge assembly id", hinge59.id, "2429c01");
  check("map59: hinge assembly qty", hinge59.qty, 4);
  // Transparent_Fluorescent_Green already maps to BrickLink 16
  // (Trans-Neon Green) — the Trans-Green display name covers both
  // 20 and 16, so the 64867pb01 / 3040b lines need no colour change.
  check("map59: fluorescent green is BrickLink 16", sandbox.LEGO_TO_BRICKLINK["Transparent_Fluorescent_Green"], 16);

  // --- v3.33: optimizer — pieces covered, newest by year, price off.
  // Bulk: 3001 Black x6, 3747 Dark Grey x2, 30385 Trans-Blue x1,
  // 6141 White x2. 8961-1 covers 11 pieces in 4 lots (6141 is an
  // any-colour lot there), 10294-1 covers 9 in 3, 10305-1 covers 5 in 2.
  sandbox.sets.forEach((s) => { if (s.key === "10294-1") s.year = 2021; if (s.key === "10305-1") s.year = 2022; });
  const optList = sandbox.createBulkList("Optimizer test");
  [["3001", "Brick 2 x 4", "Black", 6], ["3747", "Slope 45 2 x 1", "Dark Grey", 2], ["30385", "Rock 1 x 1 Crystal 5 Point", "Trans-Blue", 1], ["6141", "Tile 1 x 1", "White", 2]].forEach(([part, name, colour, qty]) => { for (let i = 0; i < qty; i++) sandbox.addScannedPart(optList.id, part, name, colour); });
  const rankedByPieces = sandbox.rankBulkListSets(optList, "pieces");
  const byKey = {};
  rankedByPieces.forEach((r) => { byKey[r.setKey] = r; });
  check("opt: 8961-1 ranks above 10294-1 above 10305-1", rankedByPieces.map((r) => r.setKey).indexOf("8961-1") < rankedByPieces.map((r) => r.setKey).indexOf("10294-1") && rankedByPieces.map((r) => r.setKey).indexOf("10294-1") < rankedByPieces.map((r) => r.setKey).indexOf("10305-1"), true);
  check("opt: 8961-1 covers 11 pieces, 4 lots", [byKey["8961-1"].piecesCovered, byKey["8961-1"].lotsCovered], [11, 4]);
  check("opt: 10294-1 covers 9 pieces, 3 lots", [byKey["10294-1"].piecesCovered, byKey["10294-1"].lotsCovered], [9, 3]);
  check("opt: 10305-1 covers 5 pieces, 2 lots", [byKey["10305-1"].piecesCovered, byKey["10305-1"].lotsCovered], [5, 2]);
  const rankedByNewest = sandbox.rankBulkListSets(optList, "newest").map((r) => r.setKey);
  check("opt: newest puts 2022 first, then 2021, year-less last", rankedByNewest.indexOf("10305-1") < rankedByNewest.indexOf("10294-1") && rankedByNewest.indexOf("10294-1") < rankedByNewest.indexOf("8961-1"), true);
  check("opt: price mode is BrickOwl", sandbox.OPTIMIZER_PRICE_MODE, "brickowl");
  sandbox.openBulkList(optList.id);
  sandbox.runOptimizer(optList.id, "pieces");
  check("opt: price button is enabled", sandbox.bulkOptPriceBtn.disabled, false);

  // --- v3.36: quantity stepper, blind toggle, fewest ranking,
  // price mode, suggestions, exclude-minifigures, colour sampling.
  // Reset the counts the earlier sections moved, so every check
  // below starts from full sets.
  const fullCounts = (inv) => { const m = {}; inv.items.forEach((it) => { m[it.id] = it.qty; }); return m; };
  sandbox.saveCounts("8961-1", fullCounts(sandbox.getInventory("8961-1")));
  sandbox.saveCounts("10294-1", fullCounts(fixtureInv10294));
  sandbox.saveCounts("10305-1", fullCounts(fixtureInv10305));
  sandbox.bulkOptBlind = false;
  sandbox.bulkOptExcludeMinifig = false;
  sandbox.localStorage.removeItem("bf:prices");
  sandbox.localStorage.removeItem("bf:suggest");
  sandbox.closeScanAssign();
  sandbox.scanState.lastColour = "Black";
  sandbox.scanCanvas = null;

  // Quantity stepper: default 1, floor 1, moves the bulk list live.
  const qtyList = sandbox.createBulkList("Qty test");
  sandbox.handleIdentified(qtyList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,q1");
  check("qty: default 1", sandbox.scanState.pending.qty, 1);
  check("qty: number shows 1", sandbox.scanQtyEl.textContent, "1");
  check("qty: minus disabled at 1", sandbox.scanQtyMinusBtn.disabled, true);
  sandbox.scanQtyPlusBtn.listeners.click[0]();
  sandbox.scanQtyPlusBtn.listeners.click[0]();
  check("qty: plus twice is 3", sandbox.scanState.pending.qty, 3);
  check("qty: bulk list holds 3", sandbox.findBulkList(qtyList.id).parts[0].qty, 3);
  check("qty: minus enabled above 1", sandbox.scanQtyMinusBtn.disabled, false);
  sandbox.scanQtyMinusBtn.listeners.click[0]();
  check("qty: minus back to 2", sandbox.scanState.pending.qty, 2);
  sandbox.scanQtyMinusBtn.listeners.click[0]();
  sandbox.scanQtyMinusBtn.listeners.click[0]();
  check("qty: minus never goes below 1", sandbox.scanState.pending.qty, 1);
  check("qty: bulk list back to 1", sandbox.findBulkList(qtyList.id).parts[0].qty, 1);
  // Colour change moves the whole quantity, not one copy.
  sandbox.scanQtyPlusBtn.listeners.click[0]();
  sandbox.scanColourSel.value = "Red";
  sandbox.scanColourSel.listeners.change[0]({ target: sandbox.scanColourSel });
  check("qty: colour change moves both copies", sandbox.findBulkList(qtyList.id).parts, [{ part: "3001", name: "Brick 2 x 4", colour: "Red", qty: 2, kinda: 0, img: "https://img.bricklink.com/ItemImage/PN/5/3001.png" }]);
  // Cancel restores the base the scan started from.
  const cancelList = sandbox.createBulkList("Cancel qty test");
  for (let i = 0; i < 5; i++) sandbox.addScannedPart(cancelList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.scanState.lastColour = "Black";
  sandbox.handleIdentified(cancelList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,q2");
  sandbox.scanQtyPlusBtn.listeners.click[0]();
  check("qty: base 5 plus scan 2 is 7", sandbox.findBulkList(cancelList.id).parts[0].qty, 7);
  sandbox.scanCancelBtn.listeners.click[0]();
  check("qty: Cancel leaves the base 5", sandbox.findBulkList(cancelList.id).parts[0].qty, 5);
  // Assigning N credits up to the set's need; the rest stays in bulk.
  sandbox.saveCounts("10305-1", { "300126-3001-Black": 2, "614126-6141-White": 2 });
  const assignQtyList = sandbox.createBulkList("Assign qty test");
  sandbox.scanState.lastColour = "Black";
  sandbox.handleIdentified(assignQtyList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,q3");
  sandbox.scanQtyPlusBtn.listeners.click[0]();
  sandbox.scanQtyPlusBtn.listeners.click[0]();
  sandbox.scanDoneBtn.listeners.click[0]();
  check("qty-assign: popup opens", sandbox.scanAssignModal.hidden, false);
  const assignQtyRow = sandbox.scanAssignList.children.slice(1).find((b) => b.children[0].textContent === "Test Set 2");
  check("qty-assign: Test Set 2 row shows its need of 2", assignQtyRow.children[1].children[2].textContent, "2 of 3 left");
  assignQtyRow.children[1].children[1].listeners.click[0]();
  sandbox.scanAssignList.children.slice(1).find((b) => b.children[0].textContent === "Test Set 2").children[1].children[1].listeners.click[0]();
  check("qty-assign: set credited up to its need of 2", JSON.parse(sandbox.localStorage.getItem("bf:counts:10305-1"))["300126-3001-Black"], 0);
  check("qty-assign: remainder 1 stays in the bulk list", sandbox.findBulkList(assignQtyList.id).parts, [{ part: "3001", name: "Brick 2 x 4", colour: "Black", qty: 1, kinda: 0, img: "https://img.bricklink.com/ItemImage/PN/11/3001.png" }]);
  check("qty-assign77: popup stays open, pool drawn down", sandbox.scanAssignModal.hidden, false);
  sandbox.closeScanAssign();
  sandbox.saveCounts("10305-1", fullCounts(fixtureInv10305));

  // Colour-doesn't-matter toggle: a blue 2x4 covers a red need
  // only when it is on. Temporary fixture set, removed afterwards.
  sandbox.INVENTORIES["red-1"] = { set: "red-1 Test Red", lots: 1, pieces: 2, items: [{ id: "x-3001-Red", qty: 2, dim: "2 × 4 studs", colour: "Red", any: false, tier: 1, cat: "Bricks", img: "https://example.test/x.jpg", name: "Brick 2 x 4" }] };
  sandbox.sets.push({ key: "red-1", set_num: "red-1", set_name: "Test Red", total_parts: 2, total_lots: 1 });
  sandbox.saveCounts("red-1", { "x-3001-Red": 2 });
  const blueList = sandbox.createBulkList("Blue test");
  sandbox.addScannedPart(blueList.id, "3001", "Brick 2 x 4", "Blue");
  sandbox.addScannedPart(blueList.id, "3001", "Brick 2 x 4", "Blue");
  const redOff = sandbox.rankBulkListSets(blueList, "pieces", false).find((r) => r.setKey === "red-1");
  check("blind: off, blue 2x4 does not cover a red need", [redOff.piecesCovered, redOff.lotsCovered], [0, 0]);
  const redOn = sandbox.rankBulkListSets(blueList, "pieces", true).find((r) => r.setKey === "red-1");
  check("blind: on, blue 2x4 covers the red need", [redOn.piecesCovered, redOn.lotsCovered], [2, 1]);
  sandbox.runOptimizer(optList.id, "pieces");
  sandbox.bulkOptBlindBtn.listeners.click[0]();
  check("blind: toggle button shows on", sandbox.bulkOptBlindBtn.className.includes("on") && sandbox.bulkOptBlindBtn.attributes["aria-pressed"] === "true", true);
  sandbox.bulkOptBlindBtn.listeners.click[0]();
  check("blind: toggle button shows off again", !sandbox.bulkOptBlindBtn.className.includes("on") && sandbox.bulkOptBlindBtn.attributes["aria-pressed"] === "false", true);
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "red-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["red-1"];

  // Fewest-missing ranking: fewest pieces left first.
  sandbox.saveCounts("10305-1", { "300126-3001-Black": 1, "614126-6141-White": 0 });
  const rankedFewest = sandbox.rankBulkListSets(optList, "fewest").map((r) => r.setKey);
  check("fewest: one piece left ranks first, then 3, 10, 430", rankedFewest, ["10305-1", "test-2", "10294-1", "8961-1"]);
  sandbox.saveCounts("10305-1", fullCounts(fixtureInv10305));

  // Price mode: mocked get-prices, $0.05 / $0.50 / $1.00 / $0.10
  // per part, $0.10 default for everything else.
  const PRICE_BY_DESIGN = { "3001": 0.05, "3747": 0.5, "30385": 1.0, "6141": 0.1 };
  let priceCalls = 0;
  const priceHandler = async (name, opts) => {
    if (name === "get-prices") {
      priceCalls++;
      return { data: { ok: true, prices: (opts.body.items || []).map((it) => ({ key: it.key, usd: PRICE_BY_DESIGN[it.design_id] === undefined ? 0.1 : PRICE_BY_DESIGN[it.design_id] })) }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  invokeHandler = priceHandler;
  const usd = (n) => Math.round(n * 100) / 100;
  const price10294 = await sandbox.fetchSetPrices("10294-1", false);
  check("price: 10294-1 costs $3.30 to complete", usd(price10294.totalUsd), 3.3);
  check("price: 10294-1 has no unpriced lots", price10294.unpricedLots, 0);
  const price10305 = await sandbox.fetchSetPrices("10305-1", false);
  check("price: 10305-1 costs $0.35 to complete", usd(price10305.totalUsd), 0.35);
  const priceTest2 = await sandbox.fetchSetPrices("test-2", false);
  check("price: test-2 costs $0.10, rock monster unpriced", [usd(priceTest2.totalUsd), priceTest2.unpricedLots], [0.1, 1]);
  // The cache is shared across sets: 3001's price, fetched for
  // 10294-1, is reused by 10305-1 and test-2, so only two invokes.
  check("price: two invokes cover three sets (shared cache)", priceCalls, 2);
  // Optimizer rows carry a thumbnail first when the set has a
  // picture (v3.45), so the text div is found by class, not by
  // position.
  const optRowTextEl = (r) => r.children.find((c) => (c.className || "").includes("set-text"));
  sandbox.runOptimizer(optList.id, "price");
  await sleep(50);
  const priceRows = sandbox.bulkOptWrap.children[2].children.map((r) => optRowTextEl(r).children[0].textContent);
  check("price: rows sort cheapest first", priceRows, ["test-2", "Test Set 2 (2022)", "Test Ship (2021)", "Crystal Sweeper"]);
  const priceSub = sandbox.bulkOptWrap.children[2].children.map((r) => optRowTextEl(r).children[1].textContent);
  check("price: test-2 row shows cost and the unpriced lot", priceSub[0], "Cost to complete $0.10 · 3 pieces left · 1 lot unpriced");
  check("price: 10305-1 row shows $0.35", priceSub[1], "Cost to complete $0.35 · 5 pieces left");
  check("price: 8961-1 row counts its unpriced lots", priceSub[3].includes("unpriced"), true);
  check("price: render adds one invoke, for 8961-1's uncached lines", priceCalls, 3);
  // Cache reuse: a failing handler still returns the cached total.
  invokeHandler = async () => { throw new Error("must not be called"); };
  const priceCached = await sandbox.fetchSetPrices("10294-1", false);
  check("price: cached total survives a dead handler", usd(priceCached.totalUsd), 3.3);
  check("price: no new invoke while cached", priceCalls, 3);
  // No-key error surfaces as a setup message, not a silent zero.
  sandbox.localStorage.removeItem("bf:prices");
  invokeHandler = async (name) => (name === "get-prices" ? { data: { ok: false, error: "no_api_key" }, error: null } : { data: null, error: { message: "no handler" } });
  const priceNoKey = await sandbox.fetchSetPrices("10305-1", false);
  check("price: no-key returns the error, no total", [priceNoKey.error, priceNoKey.totalUsd], ["no_api_key", null]);
  check("price: no-key message names the secret", sandbox.priceErrorText("no_api_key").includes("API4BRICKS_API_KEY"), true);
  // v3.62 — eBay fallback reasons map to eBay errors, not BrickOwl's.
  check("price62: eBay no-listing maps to its own code", sandbox.priceReasonCode({ "eBay has no listing for this part": 3 }), "ebay_no_listing");
  check("price62: eBay key rejection maps to its own code", sandbox.priceReasonCode({ "eBay error: eBay rejected the App ID": 2 }), "ebay_key");
  check("price62: eBay missing cert maps to its own code", sandbox.priceReasonCode({ "eBay App ID is set but the cert is missing — add EBAY_CERT_ID in the Supabase dashboard (Edge Functions > Secrets)": 2 }), "ebay_no_cert");
  check("price62: eBay busy maps to its own code", sandbox.priceReasonCode({ "eBay is busy — try again in a bit": 2 }), "ebay_busy");
  check("price62: eBay key message names both secrets", sandbox.priceErrorText("ebay_key").includes("EBAY_CERT_ID"), true);
  check("price62: no-key message names the eBay option", sandbox.priceErrorText("no_api_key").includes("APISH_API_KEY"), true);
  check("price62: BrickOwl 403 still maps to the BrickOwl key", sandbox.priceReasonCode({ "BrickOwl error: BrickOwl answered 403 on /catalog/color_list": 2 }), "brickowl_key");
  // Blind mode prices by part alone: keys are design|any.
  invokeHandler = priceHandler;
  sandbox.localStorage.removeItem("bf:prices");
  const priceBlind = await sandbox.fetchSetPrices("10305-1", true);
  check("price: blind total is the same $0.35", usd(priceBlind.totalUsd), 0.35);
  check("price: blind cache keys drop the colour", Object.keys(sandbox.loadPriceCache()).sort(), ["3001|any", "6141|any"]);
  // Minifigures excluded from pricing: the 30385 crystal drops out.
  const priceNoMini = await sandbox.fetchSetPrices("10294-1", false, true);
  check("price: minifigures excluded, 10294-1 is $1.30", [priceNoMini.totalUsd, priceNoMini.unpricedLots], [1.3, 0]);

  // All-sets suggestions: mocked suggest-sets + import-set.
  invokeHandler = async (name, opts) => {
    if (name === "suggest-sets") {
      return { data: { ok: true, candidates: [
        { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "https://cdn.rebrickable.com/media/sets/99999-1.jpg", lotsCovered: 3, missingUpper: 47 },
        { set_num: "99998-1", name: "Fake Set B", year: 2020, num_parts: 20, set_img_url: "https://cdn.rebrickable.com/media/sets/99998-1.jpg", lotsCovered: 2, missingUpper: 18 },
        { set_num: "10294-1", name: "Test Ship", year: 2021, num_parts: 10, set_img_url: "https://cdn.rebrickable.com/media/sets/10294-1.jpg", lotsCovered: 3, missingUpper: 7 },
      ], queried: ["3001|Black"], partial: false, unmapped: [] }, error: null };
    }
    if (name === "import-set") {
      return { data: { ok: true, cached: false, set: { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "" }, inventory: { set: "99999-1", lots: 1, pieces: 50, items: [{ id: "z-3001-Black", qty: 50, colour: "Black", any: false, tier: 2, cat: "Bricks", img: "", name: "Brick 2 x 4" }] }, lots: 1, pieces: 50 }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.runOptimizer(optList.id, "pieces");
  await sandbox.findSuggestions(optList.id, false);
  check("sugg: state is done with 3 candidates", [sandbox.bulkSuggState.status, sandbox.bulkSuggState.candidates.length], ["done", 3]);
  const suggRows = sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row"));
  check("sugg: tracked sets are filtered out of the rows", suggRows.map((r) => r.children[1].children[0].textContent), ["Fake Set A (2023)", "Fake Set B (2020)"]);
  check("sugg: row shows lots, total and missing", suggRows[0].children[1].children[1].textContent, "Shares 3 lots · 50 pieces total · up to 47 missing");
  check("sugg: local ranking puts fewest missing first", sandbox.rankSuggestionsLocal(sandbox.bulkSuggState.candidates, "fewest").map((c) => c.set_num), ["10294-1", "99998-1", "99999-1"]);
  check("sugg: cache key changes with the minifig toggle", sandbox.suggestCacheKeyFor(sandbox.distinctBulkParts(optList), false, false) !== sandbox.suggestCacheKeyFor(sandbox.distinctBulkParts(optList), false, true), true);
  const origOpenSet = sandbox.openSet;
  let openedKeys = [];
  sandbox.openSet = (k) => { openedKeys.push(k); };
  suggRows[0].children[2].listeners.click[0]({ stopPropagation() {} });
  await sleep(50);
  check("sugg: Add imports without opening the set", openedKeys, []);
  check("sugg: set is in My sets", sandbox.findSet("99999-1") && sandbox.findSet("99999-1").set_num, "99999-1");
  check("sugg: imported set leaves the suggestions", sandbox.bulkSuggState.candidates.some((c) => c.set_num === "99999-1"), false);
  sandbox.openSet = origOpenSet;
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "99999-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["99999-1"];

  // Exclude minifigures: the toggle drops minifig lots on both sides.
  check("minifig: rock monster lot is a minifig lot", sandbox.isMinifigLot({ id: "b-64786-Trans-Blue", cat: "Minifig / Accessories", colour: "Trans-Blue" }), true);
  check("minifig: minifig-category lot is a minifig lot", sandbox.isMinifigLot({ id: "4541538-30385-Transparent_Blue", cat: "Minifig Accessories", colour: "Trans-Blue" }), true);
  check("minifig: plain brick is not", sandbox.isMinifigLot({ id: "300126-3001-Black", cat: "Bricks", colour: "Black" }), false);
  const rankedMiniOff = sandbox.rankBulkListSets(optList, "pieces", false, false).find((r) => r.setKey === "10294-1");
  const rankedMiniOn = sandbox.rankBulkListSets(optList, "pieces", false, true).find((r) => r.setKey === "10294-1");
  check("minifig: off, 10294-1 covers 9 pieces in 3 lots", [rankedMiniOff.piecesCovered, rankedMiniOff.lotsCovered], [9, 3]);
  check("minifig: on, coverage ignores the minifig lot", [rankedMiniOn.piecesCovered, rankedMiniOn.lotsCovered], [8, 2]);
  check("minifig: off, 10 pieces left", rankedMiniOff.remainingPieces, 10);
  check("minifig: on, missing drops by the 2 minifig pieces", rankedMiniOn.remainingPieces, 8);
  check("minifig: on, total drops to the 8 non-minifig pieces", rankedMiniOn.totalPieces, 8);
  check("minifig: off, the crystal is queried for suggestions", sandbox.distinctBulkParts(optList, false, false).map((p) => p.part), ["3001", "3747", "6141", "30385"]);
  check("minifig: on, the crystal is not queried", sandbox.distinctBulkParts(optList, true, false).map((p) => p.part), ["3001", "3747", "6141"]);
  const miniList = sandbox.createBulkList("Minifig test");
  sandbox.addScannedPart(miniList.id, "64786", "Rock Monster", "Trans-Blue");
  sandbox.addScannedPart(miniList.id, "3001", "Brick 2 x 4", "Black");
  check("minifig: on, a rock monster never drives a suggestion", sandbox.distinctBulkParts(miniList, true, false).map((p) => p.part), ["3001"]);
  // v3.45: blind mode queries one entry per part number, not one
  // per colour — the function checks the part's other colours
  // itself, so a part in two colours must not eat two of the four
  // blind batch slots.
  const blindDupList = sandbox.createBulkList("Blind dedupe test");
  sandbox.addScannedPart(blindDupList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(blindDupList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(blindDupList.id, "3001", "Brick 2 x 4", "Red");
  sandbox.addScannedPart(blindDupList.id, "3001", "Brick 2 x 4", "Red");
  sandbox.addScannedPart(blindDupList.id, "3001", "Brick 2 x 4", "Red");
  sandbox.addScannedPart(blindDupList.id, "6141", "Tile 1 x 1", "White");
  const blindDup = sandbox.distinctBulkParts(blindDupList, false, true);
  check("blind: same part in two colours is one query entry", blindDup.map((p) => p.part).sort(), ["3001", "6141"]);
  check("blind: representative colour is the biggest", blindDup.find((p) => p.part === "3001").colour, "Red");
  check("blind: quantities sum across colours", blindDup.find((p) => p.part === "3001").qty, 5);
  check("blind: no scratch fields leak into the entry", blindDup.find((p) => p.part === "3001")._cq, undefined);
  const exactDup = sandbox.distinctBulkParts(blindDupList, false, false);
  check("exact: same part in two colours stays two entries", exactDup.map((p) => p.part + "|" + p.colour).sort(), ["3001|Black", "3001|Red", "6141|White"]);
  sandbox.runOptimizer(optList.id, "pieces");
  check("minifig: toggle button starts off", sandbox.bulkOptMinifigBtn.textContent, "Exclude minifigures");
  sandbox.bulkOptMinifigBtn.listeners.click[0]();
  check("minifig: toggle button shows on", sandbox.bulkOptMinifigBtn.className.includes("on") && sandbox.bulkOptMinifigBtn.attributes["aria-pressed"] === "true", true);
  check("minifig: footer says minifigures were excluded", sandbox.bulkOptWrap.children[4].textContent.includes("Minifigures excluded from the match."), true);
  check("minifig: suggestions note the exclusion", sandbox.bulkSuggWrap.children.some((c) => c.textContent && c.textContent.includes("Minifigures excluded from the match")), true);
  sandbox.bulkOptMinifigBtn.listeners.click[0]();
  check("minifig: toggle button shows off again", !sandbox.bulkOptMinifigBtn.className.includes("on"), true);

  // Colour sampling: a fake canvas stands in for the captured frame.
  const makeTestCanvas = (w, h, px) => ({
    width: w, height: h,
    getContext: () => ({
      getImageData(x, y, rw, rh) {
        const data = new Uint8ClampedArray(rw * rh * 4);
        for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) {
          const c = px(x + i, y + j);
          const o = (j * rw + i) * 4;
          data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
        }
        return { data, width: rw, height: rh };
      },
      drawImage() {},
    }),
  });
  const sampleList = sandbox.createBulkList("Sample test");
  const redBox = { left: 0, upper: 0, right: 100, lower: 100, image_width: 100, image_height: 100 };
  sandbox.scanState.lastColour = "Black";
  sandbox.scanCanvas = makeTestCanvas(100, 100, () => [201, 26, 9]);
  sandbox.handleIdentified(sampleList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,s1", redBox);
  check("sample: red frame pre-selects Red", sandbox.scanColourSel.value, "Red");
  check("sample: piece filed as Red", sandbox.findBulkList(sampleList.id).parts, [{ part: "3001", name: "Brick 2 x 4", colour: "Red", qty: 1, kinda: 0, img: "https://img.bricklink.com/ItemImage/PN/5/3001.png" }]);
  check("sample: chips shown", sandbox.scanChipsEl.hidden, false);
  const chipNames = () => sandbox.scanChipsEl.children.filter((c) => c.tagName === "BUTTON").map((c) => c.textContent);
  check("sample: top-3 chips are Red, Trans-Red, Reddish Orange", chipNames(), ["Red", "Trans-Red", "Reddish Orange"]);
  check("sample: the sampled chip reads active", sandbox.scanChipsEl.children.filter((c) => c.tagName === "BUTTON")[0].className.includes("on"), true);
  // A chip tap corrects the colour; the picker follows.
  sandbox.scanChipsEl.children.filter((c) => c.tagName === "BUTTON")[1].listeners.click[0]();
  check("sample: chip tap files the piece as Trans-Red", sandbox.findBulkList(sampleList.id).parts[0].colour, "Trans-Red");
  check("sample: picker follows the chip", sandbox.scanColourSel.value, "Trans-Red");
  check("sample: active chip moves to Trans-Red", chipNames().indexOf("Trans-Red") === 1 && sandbox.scanChipsEl.children.filter((c) => c.tagName === "BUTTON")[1].className.includes("on"), true);
  sandbox.scanCancelBtn.listeners.click[0]();
  // Blue frame, and near-white background pixels don't wash it out.
  sandbox.scanState.lastColour = "Black";
  sandbox.scanCanvas = makeTestCanvas(100, 100, () => [0, 85, 191]);
  sandbox.handleIdentified(sampleList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,s2", redBox);
  check("sample: blue frame pre-selects Blue", sandbox.scanColourSel.value, "Blue");
  check("sample: blue top-3", chipNames(), ["Blue", "Dark Azure", "Trans-Blue"]);
  sandbox.scanCancelBtn.listeners.click[0]();
  sandbox.scanCanvas = makeTestCanvas(100, 100, (x, y) => (x >= 30 && x < 70 && y >= 30 && y < 70 ? [201, 26, 9] : [255, 255, 255]));
  sandbox.handleIdentified(sampleList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,s3", redBox);
  check("sample: white background is ignored, red centre wins", sandbox.scanColourSel.value, "Red");
  sandbox.scanCancelBtn.listeners.click[0]();
  // No bounding box: the centre 40% is sampled instead.
  sandbox.handleIdentified(sampleList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,s4");
  check("sample: no box falls back to the frame centre", sandbox.scanColourSel.value, "Red");
  sandbox.scanCancelBtn.listeners.click[0]();
  // The manual picker still overrides a sample.
  sandbox.scanState.lastColour = "Black";
  sandbox.scanCanvas = makeTestCanvas(100, 100, () => [0, 85, 191]);
  sandbox.handleIdentified(sampleList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,s5", redBox);
  sandbox.scanColourSel.value = "Black";
  sandbox.scanColourSel.listeners.change[0]({ target: sandbox.scanColourSel });
  check("sample: manual picker overrides the sample", sandbox.findBulkList(sampleList.id).parts[0].colour, "Black");
  sandbox.scanCancelBtn.listeners.click[0]();
  // An all-white frame samples nothing: last-used colour, no chips.
  sandbox.scanState.lastColour = "Black";
  sandbox.scanCanvas = makeTestCanvas(100, 100, () => [255, 255, 255]);
  sandbox.handleIdentified(sampleList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,s6", redBox);
  check("sample: all-white falls back to the last colour", sandbox.scanColourSel.value, "Black");
  check("sample: all-white shows no chips", sandbox.scanChipsEl.hidden, true);
  sandbox.scanCancelBtn.listeners.click[0]();
  sandbox.scanCanvas = null;
  // File-input path: the picked photo is drawn to the sampling
  // canvas at natural size before identification runs.
  class FakeImage {
    constructor() { this.naturalWidth = 192; this.naturalHeight = 192; this._src = ""; }
    set src(v) { this._src = v; if (this.onload) this.onload(); }
    get src() { return this._src; }
  }
  class FakeFileReader {
    readAsDataURL() { this.result = "data:image/jpeg;base64,file1"; if (this.onload) this.onload(); }
  }
  sandbox.Image = FakeImage;
  sandbox.FileReader = FakeFileReader;
  let drawn = null;
  sandbox.scanCanvas = { width: 0, height: 0, getContext: () => ({ drawImage(img, x, y) { drawn = { img, x, y }; }, getImageData() { return { data: new Uint8ClampedArray(0) }; } }) };
  sandbox.onScanFile({ name: "part.jpg" });
  check("sample: file photo is drawn to the canvas", drawn && drawn.img instanceof FakeImage && drawn.x === 0 && drawn.y === 0, true);
  check("sample: canvas sized to the photo", [sandbox.scanCanvas.width, sandbox.scanCanvas.height], [192, 192]);
  sandbox.scanCanvas = null;
  delete sandbox.Image;
  delete sandbox.FileReader;
  // --- v3.37: popup skip, photo colour map, optimizer view,
  // suggestion thumbnails + lightbox, price error surfacing,
  // chunking, 0-part suggestions.
  sandbox.closeScanAssign();
  sandbox.scanState.lastColour = "Black";
  sandbox.localStorage.removeItem("bf:prices");
  sandbox.localStorage.removeItem("bf:suggest");
  sandbox.bulkOptBlind = false;
  sandbox.bulkOptExcludeMinifig = false;

  // Photo colour map: display colours outside the old 16 now resolve.
  check("photo37: Dark Stone Grey maps to BrickLink 85", sandbox.bulkPartImg("3001", "Dark Stone Grey"), "https://img.bricklink.com/ItemImage/PN/85/3001.png");
  check("photo37: Olive Green maps to BrickLink 155", sandbox.bulkPartImg("3001", "Olive Green"), "https://img.bricklink.com/ItemImage/PN/155/3001.png");
  check("photo37: Brown is Reddish Brown 88", sandbox.bulkPartImg("3001", "Brown"), "https://img.bricklink.com/ItemImage/PN/88/3001.png");
  check("photo37: Trans-Yellow maps to 19", sandbox.bulkPartImg("3001", "Trans-Yellow"), "https://img.bricklink.com/ItemImage/PN/19/3001.png");
  check("photo37: Violet is Bright Violet 43", sandbox.bulkPartImg("3001", "Violet"), "https://img.bricklink.com/ItemImage/PN/43/3001.png");
  check("photo37: Pearl Gold is Warm Gold 115", sandbox.bulkPartImg("3001", "Pearl Gold"), "https://img.bricklink.com/ItemImage/PN/115/3001.png");
  check("photo37: Trans-Neon Green maps to 16", sandbox.bulkPartImg("3001", "Trans-Neon Green"), "https://img.bricklink.com/ItemImage/PN/16/3001.png");
  check("photo37: Medium Turquoise has no verified id", sandbox.bulkPartImg("3001", "Medium Turquoise"), "");
  check("photo37: Dark Grey still maps to the modern 85, not the old 10", sandbox.bulkPartImg("3001", "Dark Grey"), "https://img.bricklink.com/ItemImage/PN/85/3001.png");
  // A row stored with no img gets one at render time.
  const photoList = sandbox.createBulkList("Photo test");
  sandbox.findBulkList(photoList.id).parts.push({ part: "3001", name: "Brick 2 x 4", colour: "Olive Green", qty: 2, img: "" });
  const photoRow = sandbox.buildBulkRow(sandbox.findBulkList(photoList.id), sandbox.findBulkList(photoList.id).parts[0]);
  check("photo37: stored row without img renders one", photoRow.children[0].tagName, "IMG");
  check("photo37: rendered img is the Olive Green photo", photoRow.children[0].src, "https://img.bricklink.com/ItemImage/PN/155/3001.png");
  // The v3.36 regression path: a sampled Olive Green piece is filed
  // with its photo, not without one.
  sandbox.INVENTORIES["olive-1"] = { set: "olive-1 Test Olive", lots: 1, pieces: 1, items: [{ id: "x-3001-Olive_Green", qty: 1, dim: "2 × 4 studs", colour: "Olive Green", any: false, tier: 1, cat: "Bricks", img: "https://example.test/x.jpg", name: "Brick 2 x 4" }] };
  sandbox.sets.push({ key: "olive-1", set_num: "olive-1", set_name: "Test Olive", total_parts: 1, total_lots: 1 });
  sandbox.saveCounts("olive-1", { "x-3001-Olive_Green": 1 });
  const oliveList = sandbox.createBulkList("Olive sample test");
  sandbox.scanState.lastColour = "Black";
  sandbox.scanCanvas = makeTestCanvas(100, 100, () => [155, 154, 90]);
  sandbox.handleIdentified(oliveList.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,o1", redBox);
  check("photo37: sampled Olive Green pre-selects", sandbox.scanColourSel.value, "Olive Green");
  check("photo37: sampled piece carries its photo", sandbox.findBulkList(oliveList.id).parts, [{ part: "3001", name: "Brick 2 x 4", colour: "Olive Green", qty: 1, kinda: 0, img: "https://img.bricklink.com/ItemImage/PN/155/3001.png" }]);
  sandbox.scanCancelBtn.listeners.click[0]();
  sandbox.scanCanvas = null;
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "olive-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["olive-1"];

  // Scan popup: bulk-only destination means no popup at all.
  const skipList = sandbox.createBulkList("Skip test");
  sandbox.scanState.lastColour = "Black";
  sandbox.handleIdentified(skipList.id, "99999", "No Such Part", 0.97, "data:image/jpeg;base64,sk1");
  sandbox.scanDoneBtn.listeners.click[0]();
  check("assign37: no set needs it, no popup", sandbox.scanAssignModal.hidden, true);
  check("assign37: no popup, back to scanning", sandbox.scanControlsEl.hidden, false);
  check("assign37: piece stays in the bulk list", sandbox.findBulkList(skipList.id).parts.length, 1);

  // Optimizer view: its own page, Back + X, phone back button.
  const hist37 = [];
  sandbox.window.history = { pushState(s) { hist37.push(["push", s]); }, back() { hist37.push(["back"]); }, replaceState(state, title, url) { replacedUrl = url; } };
  sandbox.openBulkList(optList.id);
  sandbox.openOptimizerView(optList.id);
  check("optview: opening sets the view", sandbox.optViewId, optList.id);
  check("optview: opening pushes a history entry", hist37.some((c) => c[0] === "push" && c[1] && c[1].bfopt === true), true);
  const optHead = sandbox.$("setView").children[0];
  check("optview: header row is first", optHead.className, "opt-view-head");
  check("optview: header has Back, title, X", [optHead.children[0].textContent, optHead.children[1].textContent, optHead.children[2].className], ["← Back", "Optimizer test", "opt-view-x"]);
  check("optview: optimizer renders inside the view", sandbox.$("setView").children.some((c) => c === sandbox.bulkOptWrap), true);
  check("optview: heading is Sets this bulk can build", sandbox.bulkOptWrap.children[0].textContent, "Sets this bulk can build");
  // X closes it and pops the entry.
  optHead.children[2].listeners.click[0]();
  check("optview: X clears the view", sandbox.optViewId, null);
  check("optview: X pops the history entry", hist37.some((c) => c[0] === "back"), true);
  check("optview: X returns to the bulk list", sandbox.$("setView").children.some((c) => c.className === "bulk-parts"), true);
  // Phone back button closes it without a second back().
  sandbox.openOptimizerView(optList.id);
  const optBacksBefore = hist37.filter((c) => c[0] === "back").length;
  sandbox._winListeners.popstate();
  check("optview: popstate closes the view", sandbox.optViewId, null);
  check("optview: popstate does not go back a second time", hist37.filter((c) => c[0] === "back").length, optBacksBefore);
  check("optview: popstate returns to the bulk list", sandbox.$("setView").children.some((c) => c.className === "bulk-parts"), true);
  // Back button in the header closes it too.
  sandbox.openOptimizerView(optList.id);
  sandbox.$("setView").children[0].children[0].listeners.click[0]();
  check("optview: Back closes the view", sandbox.optViewId, null);

  // Suggestion thumbnails + lightbox (suggestions come from the
  // v3.36 run's cache, so no invoke is needed here).
  sandbox.openOptimizerView(optList.id);
  await sandbox.findSuggestions(optList.id, false);
  const suggRows37 = sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row"));
  check("sugg37: two untracked suggestion rows", suggRows37.length, 2);
  check("sugg37: thumbnail is first in the row", suggRows37[0].children[0].tagName, "IMG");
  check("sugg37: thumbnails are the set pictures", suggRows37.map((r) => r.children[0].src), ["https://cdn.rebrickable.com/media/sets/99999-1.jpg", "https://cdn.rebrickable.com/media/sets/99998-1.jpg"]);
  suggRows37[0].children[0].listeners.click[0]({ stopPropagation() {} });
  check("sugg37: tap opens the lightbox", sandbox.suggLightboxEl.hidden, false);
  check("sugg37: lightbox shows the set picture", sandbox.suggLightboxImg.src, "https://cdn.rebrickable.com/media/sets/99999-1.jpg");
  check("sugg37: lightbox pushes a history entry", hist37.some((c) => c[0] === "push" && c[1] && c[1].bfsugg === true), true);
  const lbBacksBefore = hist37.filter((c) => c[0] === "back").length;
  sandbox.suggLightboxEl.children[0].listeners.click[0]();
  // v3.38: X only pops the history entry — the lightbox hides when
  // the popstate that follows arrives. Hiding on the click itself
  // blinded the popstate handler, which then closed the optimizer
  // view underneath and dumped the user back to the bulk list.
  check("sugg38: X pops the history entry, lightbox still open till popstate", [hist37.filter((c) => c[0] === "back").length, sandbox.suggLightboxEl.hidden], [lbBacksBefore + 1, false]);
  check("sugg38: optimizer view still open after X", sandbox.optViewId, optList.id);
  sandbox._winListeners.popstate();
  check("sugg38: popstate after X hides the lightbox", sandbox.suggLightboxEl.hidden, true);
  check("sugg38: popstate after X does not go back a second time", hist37.filter((c) => c[0] === "back").length, lbBacksBefore + 1);
  check("sugg38: optimizer view stays open after closing the lightbox", sandbox.optViewId, optList.id);
  suggRows37[0].children[0].listeners.click[0]({ stopPropagation() {} });
  const lbBacksBeforePop = hist37.filter((c) => c[0] === "back").length;
  sandbox._winListeners.popstate();
  check("sugg37: popstate closes the lightbox", sandbox.suggLightboxEl.hidden, true);
  check("sugg37: popstate does not go back a second time", hist37.filter((c) => c[0] === "back").length, lbBacksBeforePop);
  check("sugg37: popstate leaves the optimizer view open", sandbox.optViewId, optList.id);
  sandbox.closeOptimizerView();

  // Toggle highlight: off is plain (btn-quiet), on is filled.
  sandbox.openBulkList(optList.id);
  sandbox.runOptimizer(optList.id, "pieces");
  check("toggle37: blind starts off and plain", [sandbox.bulkOptBlindBtn.className.includes("on"), sandbox.bulkOptBlindBtn.className.includes("btn-quiet")], [false, true]);
  check("toggle37: minifig starts off and plain", [sandbox.bulkOptMinifigBtn.className.includes("on"), sandbox.bulkOptMinifigBtn.className.includes("btn-quiet")], [false, true]);
  sandbox.bulkOptBlindBtn.listeners.click[0]();
  check("toggle37: blind on is filled, not quiet", [sandbox.bulkOptBlindBtn.className.includes("on"), sandbox.bulkOptBlindBtn.className.includes("btn-quiet")], [true, false]);
  sandbox.bulkOptBlindBtn.listeners.click[0]();
  check("toggle37: blind off again is plain", [sandbox.bulkOptBlindBtn.className.includes("on"), sandbox.bulkOptBlindBtn.className.includes("btn-quiet")], [false, true]);
  sandbox.bulkOptMinifigBtn.listeners.click[0]();
  check("toggle37: minifig on is filled, not quiet", [sandbox.bulkOptMinifigBtn.className.includes("on"), sandbox.bulkOptMinifigBtn.className.includes("btn-quiet")], [true, false]);
  sandbox.bulkOptMinifigBtn.listeners.click[0]();
  check("toggle37: minifig off again is plain", [sandbox.bulkOptMinifigBtn.className.includes("on"), sandbox.bulkOptMinifigBtn.className.includes("btn-quiet")], [false, true]);

  // Price audit: an ok:true answer with no prices at all surfaces
  // the function's reason instead of a silent $0.00.
  sandbox.localStorage.removeItem("bf:prices");
  invokeHandler = async (name) => (name === "get-prices"
    ? { data: { ok: true, prices: [], unpriced: [{ key: "3001|11", reason: "BrickOwl error: BrickOwl answered 401 on /catalog/color_list" }] }, error: null }
    : { data: null, error: { message: "no handler" } });
  const priceBadKey = await sandbox.fetchSetPrices("10305-1", false);
  check("price37: all-unpriced returns the key error, no total", [priceBadKey.error, priceBadKey.totalUsd], ["brickowl_key", null]);
  check("price37: key error names the secret", sandbox.priceErrorText("brickowl_key").includes("BRICKOWL_API_KEY"), true);
  // A failed invoke that carries the function's error body no longer
  // reports "not deployed".
  invokeHandler = async (name) => (name === "get-prices"
    ? { data: null, error: { context: { error: "no_api_key" } } }
    : { data: null, error: { message: "no handler" } });
  const priceBodyErr = await sandbox.fetchSetPrices("10305-1", false);
  check("price37: error body code survives the invoke", priceBodyErr.error, "no_api_key");
  invokeHandler = async (name) => (name === "get-prices"
    ? { data: null, error: { message: "boom" } }
    : { data: null, error: { message: "no handler" } });
  const priceNoBody = await sandbox.fetchSetPrices("10305-1", false);
  check("price37: no body still reports not deployed", priceNoBody.error, "not_deployed");
  // Chunking: a set with more than 200 priceable lines is sent in
  // two invokes, not one failing call.
  const bigItems = [];
  for (let i = 0; i < 210; i++) {
    const design = String(90001 + i);
    bigItems.push({ id: "el-" + design + "-Black", qty: 1, dim: "1 × 1 studs", colour: "Black", any: false, tier: 1, cat: "Bricks", img: "", name: "Brick 1 x 1" });
  }
  sandbox.INVENTORIES["big-1"] = { set: "big-1 Test Big", lots: 210, pieces: 210, items: bigItems };
  sandbox.sets.push({ key: "big-1", set_num: "big-1", set_name: "Test Big", total_parts: 210, total_lots: 210 });
  const bigCounts = {};
  bigItems.forEach((it) => { bigCounts[it.id] = 1; });
  sandbox.saveCounts("big-1", bigCounts);
  let bigCalls = 0;
  let bigMaxItems = 0;
  invokeHandler = async (name, opts) => {
    if (name === "get-prices") {
      bigCalls++;
      bigMaxItems = Math.max(bigMaxItems, (opts.body.items || []).length);
      return { data: { ok: true, prices: (opts.body.items || []).map((it) => ({ key: it.key, usd: 0.1 })) }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.localStorage.removeItem("bf:prices");
  const priceBig = await sandbox.fetchSetPrices("big-1", false);
  check("price37: 210 lines price in two invokes", bigCalls, 2);
  check("price37: no invoke carries more than 200 items", bigMaxItems, 200);
  check("price37: big set totals $21.00", usd(priceBig.totalUsd), 21);
  check("price37: big set has no unpriced lots", priceBig.unpricedLots, 0);
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "big-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["big-1"];

  // 0-part suggestions: product collections can't be built, so they
  // never appear — real sets rank above them.
  sandbox.localStorage.removeItem("bf:suggest");
  invokeHandler = async (name) => {
    if (name === "suggest-sets") {
      return { data: { ok: true, candidates: [
        { set_num: "5001133-1", name: "Monster Fighters Collection", year: 2012, num_parts: 0, set_img_url: "https://cdn.rebrickable.com/media/sets/5001133-1.jpg", lotsCovered: 2, missingUpper: 0 },
        { set_num: "99998-1", name: "Fake Set B", year: 2020, num_parts: 20, set_img_url: "https://cdn.rebrickable.com/media/sets/99998-1.jpg", lotsCovered: 2, missingUpper: 18 },
      ], queried: ["3001|Black"], partial: false, unmapped: [] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.openOptimizerView(optList.id);
  await sandbox.findSuggestions(optList.id, false);
  const suggRows0 = sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row"));
  check("sugg037: 0-part collection is not shown", suggRows0.map((r) => r.children[1].children[0].textContent), ["Fake Set B (2020)"]);
  // And when every candidate is 0-part, the note says so.
  sandbox.localStorage.removeItem("bf:suggest");
  invokeHandler = async (name) => {
    if (name === "suggest-sets") {
      return { data: { ok: true, candidates: [
        { set_num: "5001133-1", name: "Monster Fighters Collection", year: 2012, num_parts: 0, set_img_url: "https://cdn.rebrickable.com/media/sets/5001133-1.jpg", lotsCovered: 2, missingUpper: 0 },
      ], queried: ["3001|Black"], partial: false, unmapped: [] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  await sandbox.findSuggestions(optList.id, false);
  const suggRowsNone = sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row"));
  check("sugg037: all 0-part shows no rows", suggRowsNone.length, 0);
  check("sugg037: all 0-part explains why", sandbox.bulkSuggWrap.children.some((c) => c.textContent && c.textContent.includes("no piece count")), true);
  sandbox.closeOptimizerView();
  // --- v3.38: budget filter, on-demand inventories, suggestion
  // auto-start, 30499 export.
  sandbox.localStorage.removeItem("bf:suggest");
  sandbox.localStorage.removeItem("bf:prices");
  sandbox.localStorage.removeItem("bf:optBudget");
  sandbox.bulkOptBudget = null;
  sandbox.bulkOptBlind = false;
  sandbox.bulkOptExcludeMinifig = false;

  // The 30499 line exports as 3684a through the full remaining-lines
  // path, not just the resolver.
  sandbox.INVENTORIES["map-1"] = { set: "map-1 Test Map", lots: 1, pieces: 1, items: [{ id: "4537923-30499-Bright_Yellowish_Green", qty: 1, dim: "2 × 2 × 3", colour: "Lime Green", any: false, tier: 1, cat: "Sloped Bricks", img: "", name: "Slope 75 2 x 2 x 3" }] };
  sandbox.sets.push({ key: "map-1", set_num: "map-1", set_name: "Test Map", total_parts: 1, total_lots: 1 });
  sandbox.setSelected(["map-1"]);
  check("map38: 30499 exports as 3684a in the wanted list", sandbox.remainingLines().items.map((l) => l.part), ["3684a"]);
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "map-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["map-1"];

  // Budget split is pure: a set with no price is never a fit.
  const split38 = sandbox.budgetSplit([
    { setName: "Cheap", costUsd: 0.5 },
    { setName: "Dear", costUsd: 5 },
    { setName: "NoPrice", costUsd: null },
    { setName: "NoCost" },
  ], 1);
  check("budget38: split fits", split38.fits.map((r) => r.setName), ["Cheap"]);
  check("budget38: split over", split38.over.map((r) => r.setName), ["Dear"]);
  check("budget38: split unknown never fits", split38.unknown.map((r) => r.setName), ["NoPrice", "NoCost"]);
  check("budget38: a set at exactly the budget fits", sandbox.budgetSplit([{ setName: "Exact", costUsd: 1 }], 1).fits.length, 1);

  // Budget UI: price mode with a $1 max shows the two cheap sets
  // as rows and names the over-budget ones in a note, not as rows.
  invokeHandler = priceHandler;
  const priceRows38 = () => sandbox.bulkOptWrap.children[2].children.filter((c) => c.className.includes("bulk-opt-row")).map((r) => optRowTextEl(r).children[0].textContent);
  sandbox.openOptimizerView(optList.id);
  sandbox.runOptimizer(optList.id, "price");
  await sleep(50);
  check("budget38: no budget, all four sets are rows", priceRows38(), ["test-2", "Test Set 2 (2022)", "Test Ship (2021)", "Crystal Sweeper"]);
  check("budget38: budget input exists in price mode", !!sandbox.bulkOptBudgetInput && sandbox.bulkOptBudgetInput.className.includes("opt-budget-input"), true);
  sandbox.bulkOptBudgetInput.value = "1";
  sandbox.bulkOptBudgetInput.listeners.change[0]();
  await sleep(50);
  check("budget38: $1 budget keeps only the cheap sets as rows", priceRows38(), ["test-2", "Test Set 2 (2022)"]);
  const budgetNote38 = sandbox.bulkOptWrap.children[2].children.find((c) => c.className.includes("muted"));
  check("budget38: over-budget sets are named, not rows", budgetNote38 && budgetNote38.textContent.includes("Over $1.00:") && budgetNote38.textContent.includes("Test Ship"), true);
  check("budget38: unpriced sets are not named as fitting", !(budgetNote38 && budgetNote38.textContent.includes("No price yet")), true);
  check("budget38: budget persists on the device", sandbox.LS.get("bf:optBudget", null), 1);
  // The budget survives a re-rank: sort away and back.
  sandbox.runOptimizer(optList.id, "pieces");
  sandbox.runOptimizer(optList.id, "price");
  check("budget38: budget input still holds $1 after a re-rank", sandbox.bulkOptBudgetInput.value, "1");
  await sleep(50);
  check("budget38: rows still filtered after the re-rank", priceRows38(), ["test-2", "Test Set 2 (2022)"]);
  // No set fits $0.05: the note names the cheapest instead.
  sandbox.bulkOptBudgetInput.value = "0.05";
  sandbox.bulkOptBudgetInput.listeners.change[0]();
  await sleep(50);
  check("budget38: nothing fits $0.05, cheapest is named", sandbox.bulkOptWrap.children[2].children[0].textContent, "No tracked set fits $0.05 — the cheapest is test-2 at $0.10.");
  // Clear the budget again so the next open starts clean.
  sandbox.bulkOptBudgetInput.value = "";
  sandbox.bulkOptBudgetInput.listeners.change[0]();
  await sleep(50);
  check("budget38: cleared budget shows all rows again", priceRows38().length, 4);
  sandbox.closeOptimizerView();

  // Suggestions start on their own when the optimizer opens: no
  // button tap needed for the full-catalog check.
  sandbox.bulkSuggState = { listId: null, status: "idle", candidates: [], queried: [], partial: false, unmapped: [], error: "", remaining: [], cacheKey: null };
  invokeHandler = async (name, opts) => {
    if (name === "suggest-sets") {
      return { data: { ok: true, candidates: [
        { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "https://cdn.rebrickable.com/media/sets/99999-1.jpg", lotsCovered: 3, missingUpper: 47 },
        { set_num: "99998-1", name: "Fake Set B", year: 2020, num_parts: 20, set_img_url: "https://cdn.rebrickable.com/media/sets/99998-1.jpg", lotsCovered: 2, missingUpper: 18 },
      ], queried: ["3001|Black"], partial: false, unmapped: [] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.openOptimizerView(optList.id);
  await sleep(50);
  check("sugg38: opening the optimizer starts the catalog check on its own", sandbox.bulkSuggState.status, "done");
  check("sugg38: auto-started suggestions render rows", sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row")).length, 2);
  sandbox.closeOptimizerView();

  // A bulk list built from a set's parts (partial upload) ranks
  // that set — even when its inventory hadn't arrived yet.
  delete sandbox.INVENTORIES["10305-1"];
  const srcList38 = sandbox.createBulkList("From 10305-1");
  sandbox.addScannedPart(srcList38.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(srcList38.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(srcList38.id, "6141", "Tile 1 x 1", "White");
  sandbox.bulkOptSort = "pieces";
  sandbox.openOptimizerView(srcList38.id);
  const optRows38 = () => sandbox.bulkOptWrap.children[2].children.filter((c) => c.className.includes("bulk-opt-row")).map((r) => optRowTextEl(r).children[0].textContent);
  check("inv38: set with a missing inventory is not ranked yet", optRows38().includes("Test Set 2 (2022)"), false);
  check("inv38: the optimizer says the parts list is still loading", sandbox.bulkOptWrap.children.some((c) => c.textContent && c.textContent.includes("Still loading parts for Test Set 2")), true);
  await sleep(50);
  check("inv38: once the inventory lands, the partial set is ranked", optRows38().includes("Test Set 2 (2022)"), true);
  const srcRow38 = sandbox.bulkOptWrap.children[2].children.filter((c) => c.className.includes("bulk-opt-row")).find((r) => optRowTextEl(r).children[0].textContent === "Test Set 2 (2022)");
  check("inv38: partial upload shows 3 of 5 pieces, 2 lots", optRowTextEl(srcRow38).children[1].textContent, "3 of 5 pieces (60%) · 2 lots");
  sandbox.closeOptimizerView();

  // Tapping a saved set in the left list opens it — even when its
  // parts list hadn't arrived yet.
  delete sandbox.INVENTORIES["10305-1"];
  sandbox.renderSets();
  const row38 = sandbox.$("setList").children.find((li) => li.dataset && li.dataset.key === "10305-1");
  check("side38: the 10305-1 row exists in My sets", !!row38, true);
  row38.listeners.click[0]();
  check("side38: tapping the row selects the set", sandbox.selectedKeys, ["10305-1"]);
  check("side38: tapping shows Loading, not the empty state", sandbox.$("setView").children.some((c) => c.textContent && c.textContent.includes("Loading Test Set 2")), true);
  await sleep(50);
  check("side38: once the parts arrive the set renders", sandbox.$("emptyState").hidden, true);
  check("side38: the Loading note is gone", sandbox.$("setView").children.some((c) => c.textContent && c.textContent.includes("Loading")), false);

  // --- v3.39: suggestion paging + sort.
  sandbox.localStorage.removeItem("bf:suggest");
  sandbox.localStorage.removeItem("bf:suggSort");
  sandbox.bulkSuggSort = "bulk";
  sandbox.bulkOptBlind = false;
  sandbox.bulkOptExcludeMinifig = false;
  sandbox.bulkOptSort = "pieces";
  sandbox.bulkSuggState = { listId: null, status: "idle", candidates: [], queried: [], partial: false, unmapped: [], error: "", remaining: [], cacheKey: null, page: 1 };
  // 25 candidates: lots shared fall with i, so Most of bulk is i
  // ascending; missing falls with i too, so Fewest missing is i
  // descending; years are shuffled, so Newest is neither.
  const sugg39Cands = [];
  for (let i = 0; i < 25; i++) {
    sugg39Cands.push({
      set_num: "900" + (100 + i) + "-1", name: "Sugg " + i, year: 2010 + ((i * 7) % 15),
      num_parts: 200 - 7 * i, set_img_url: "https://cdn.rebrickable.com/media/sets/900" + (100 + i) + "-1.jpg",
      lotsCovered: 25 - i, missingUpper: 175 - 6 * i,
    });
  }
  let sugg39Calls = 0;
  invokeHandler = async (name) => {
    if (name === "suggest-sets") {
      sugg39Calls++;
      if (sugg39Calls === 1) {
        return { data: { ok: true, candidates: sugg39Cands, queried: ["3001|Black"], partial: true, unmapped: [] }, error: null };
      }
      return { data: { ok: true, candidates: [
        { set_num: "900125-1", name: "Sugg 25", year: 2025, num_parts: 40, set_img_url: "https://cdn.rebrickable.com/media/sets/900125-1.jpg", lotsCovered: 30, missingUpper: 10 },
      ], queried: ["3001|Black"], partial: false, unmapped: [] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  const suggRows39 = () => sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row")).map((r) => r.children[1].children[0].textContent);
  const pager39 = () => sandbox.bulkSuggWrap.children.find((c) => c.className && c.className.includes("sugg-pager"));
  const sortRow39 = () => sandbox.bulkSuggWrap.children.find((c) => c.className && c.className.includes("sugg-sort"));
  sandbox.openOptimizerView(optList.id);
  await sleep(50);
  check("sugg39: default sort is Most of bulk", sandbox.bulkSuggSort, "bulk");
  check("sugg39: sort row offers three sorts", sortRow39().children.map((b) => b.textContent), ["Most of bulk", "Fewest missing", "Newest"]);
  check("sugg39: active sort is filled, the others quiet", [sortRow39().children[0].className.includes("btn-quiet"), sortRow39().children[1].className.includes("btn-quiet")], [false, true]);
  check("sugg39: page 1 shows the 10 biggest sharers", suggRows39(), ["Sugg 0 (2010)", "Sugg 1 (2017)", "Sugg 2 (2024)", "Sugg 3 (2016)", "Sugg 4 (2023)", "Sugg 5 (2015)", "Sugg 6 (2022)", "Sugg 7 (2014)", "Sugg 8 (2021)", "Sugg 9 (2013)"]);
  check("sugg39: pager label page 1", pager39().children[1].textContent, "Page 1 of 3 · 1–10 of 25");
  check("sugg39: prev disabled on page 1", pager39().children[0].disabled, true);
  check("sugg39: next enabled on page 1", pager39().children[2].disabled, false);
  check("sugg39: no more 'Showing the top' line", sandbox.bulkSuggWrap.children.some((c) => c.textContent && c.textContent.includes("Showing the top")), false);
  pager39().children[2].listeners.click[0]();
  check("sugg39: page 2 rows", suggRows39(), ["Sugg 10 (2020)", "Sugg 11 (2012)", "Sugg 12 (2019)", "Sugg 13 (2011)", "Sugg 14 (2018)", "Sugg 15 (2010)", "Sugg 16 (2017)", "Sugg 17 (2024)", "Sugg 18 (2016)", "Sugg 19 (2023)"]);
  check("sugg39: pager label page 2", pager39().children[1].textContent, "Page 2 of 3 · 11–20 of 25");
  check("sugg39: prev enabled on page 2", pager39().children[0].disabled, false);
  check("sugg39: paging does not re-fetch", sugg39Calls, 1);
  pager39().children[2].listeners.click[0]();
  check("sugg39: page 3 shows the last 5", suggRows39(), ["Sugg 20 (2015)", "Sugg 21 (2022)", "Sugg 22 (2014)", "Sugg 23 (2021)", "Sugg 24 (2013)"]);
  check("sugg39: pager label page 3", pager39().children[1].textContent, "Page 3 of 3 · 21–25 of 25");
  check("sugg39: next disabled on last page", pager39().children[2].disabled, true);
  pager39().children[0].listeners.click[0]();
  check("sugg39: prev returns to page 2", suggRows39()[0], "Sugg 10 (2020)");
  sortRow39().children[1].listeners.click[0]();
  check("sugg39: Fewest missing sorts by missing, page 1", suggRows39(), ["Sugg 24 (2013)", "Sugg 23 (2021)", "Sugg 22 (2014)", "Sugg 21 (2022)", "Sugg 20 (2015)", "Sugg 19 (2023)", "Sugg 18 (2016)", "Sugg 17 (2024)", "Sugg 16 (2017)", "Sugg 15 (2010)"]);
  check("sugg39: sort change resets to page 1", pager39().children[1].textContent, "Page 1 of 3 · 1–10 of 25");
  check("sugg39: sort choice is saved on the device", sandbox.LS.get("bf:suggSort", null), "fewest");
  pager39().children[2].listeners.click[0]();
  check("sugg39: sort persists while paging", [sandbox.bulkSuggSort, suggRows39()[0]], ["fewest", "Sugg 14 (2018)"]);
  sortRow39().children[2].listeners.click[0]();
  check("sugg39: Newest puts the 2024 sets first", suggRows39(), ["Sugg 2 (2024)", "Sugg 17 (2024)", "Sugg 4 (2023)", "Sugg 19 (2023)", "Sugg 6 (2022)", "Sugg 21 (2022)", "Sugg 8 (2021)", "Sugg 23 (2021)", "Sugg 10 (2020)", "Sugg 12 (2019)"]);
  sortRow39().children[0].listeners.click[0]();
  check("sugg39: Most of bulk again starts with Sugg 0", suggRows39()[0], "Sugg 0 (2010)");
  // Merging a second batch ("Check more parts") resets to page 1
  // and the new top sharer leads.
  pager39().children[2].listeners.click[0]();
  pager39().children[2].listeners.click[0]();
  check("sugg39: back on page 3 before the merge", pager39().children[1].textContent, "Page 3 of 3 · 21–25 of 25");
  sandbox.bulkSuggState.remaining = [{ part: "3001", colour: "Black", qty: 1, bl_colour: 11 }];
  sandbox.bulkSuggState.partial = true;
  sandbox.renderSuggestionsInto(sandbox.bulkSuggWrap, optList);
  const moreBtn39 = sandbox.bulkSuggWrap.children.find((c) => c.textContent && c.textContent.indexOf("Check ") === 0);
  check("sugg39: Check more parts button sits alongside the pager", !!moreBtn39, true);
  moreBtn39.listeners.click[0]();
  await sleep(50);
  check("sugg39: second batch fetched once", sugg39Calls, 2);
  check("sugg39: merge resets to page 1", pager39().children[1].textContent, "Page 1 of 3 · 1–10 of 26");
  check("sugg39: new top sharer leads after the merge", suggRows39()[0], "Sugg 25 (2025)");
  // --- v3.40: optimizer apply popup — only the bulk pieces that
  // fit the tapped set, each with an Add button.
  sandbox.saveCounts("10294-1", { "300126-3001-Black": 4, "4211064-3747-Dark_Stone_Grey": 0, "4541538-30385-Transparent_Blue": 2 });
  sandbox.saveCounts("10305-1", fullCounts(fixtureInv10305));
  // Counts are read from localStorage by the popup, but finds are
  // credited through the in-memory map — reload it so a map an
  // earlier section loaded cannot shadow the saved counts.
  sandbox.remainingBySet["10294-1"] = sandbox.loadCounts("10294-1");
  sandbox.remainingBySet["10305-1"] = sandbox.loadCounts("10305-1");
  sandbox.bulkOptBlind = false;
  sandbox.bulkOptExcludeMinifig = false;
  // Test Ship: 3001 lot still needs 4 of 6, 3747 lot is fully found
  // (must not appear), 30385 lot still needs both.
  const applyList = sandbox.createBulkList("Apply test");
  for (let i = 0; i < 5; i++) sandbox.addScannedPart(applyList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(applyList.id, "30385", "Rock 1 x 1 Crystal 5 Point", "Trans-Blue");
  for (let i = 0; i < 2; i++) sandbox.addScannedPart(applyList.id, "6141", "Tile 1 x 1", "White");
  sandbox.addScannedPart(applyList.id, "99999", "No Such Part", "Black");
  const applyRows = () => sandbox.optApplyList.children.filter((c) => c.className.includes("opt-apply-row"));
  const applyRowText = () => applyRows().map((r) => { const t = r.children.find((c) => c.className.includes("set-text")); return [t.children[0].textContent, t.children[1].textContent]; });
  const applyAddBtn = (row) => row.children.find((c) => c.className.includes("opt-apply-add"));
  const optRows40 = () => sandbox.bulkOptWrap.children[2].children.filter((c) => c.className.includes("bulk-opt-row"));
  const optRowText40 = (name) => { const r = optRows40().find((x) => optRowTextEl(x).children[0].textContent === name); return r ? optRowTextEl(r).children[1].textContent : null; };
  sandbox.openBulkList(applyList.id);
  sandbox.openOptimizerView(applyList.id);
  sandbox.runOptimizer(applyList.id, "pieces");
  const shipRow = optRows40().find((r) => optRowTextEl(r).children[0].textContent === "Test Ship (2021)");
  check("apply40: Test Ship row is ranked", !!shipRow, true);
  check("apply40: Test Ship covers 6 pieces, 2 lots", optRowText40("Test Ship (2021)"), "6 of 10 pieces (60%) · 2 lots");
  // v3.45: tracked rows show the set's picture when one is known.
  const sweeperRow = optRows40().find((r) => optRowTextEl(r).children[0].textContent === "Crystal Sweeper");
  const sweeperThumb = sweeperRow.children.find((c) => c.tagName === "IMG");
  check("thumb45: 8961-1 row shows its set picture first", [sweeperRow.children[0].tagName, sweeperThumb && sweeperThumb.src], ["IMG", "https://cdn.rebrickable.com/media/sets/8961-1.jpg"]);
  check("thumb45: a set with no picture gets no image", shipRow.children.some((c) => c.tagName === "IMG"), false);
  shipRow.listeners.click[0]();
  check("apply40: tap opens the popup, not the set view", [sandbox.optApplyModal.hidden, sandbox.optViewId], [false, applyList.id]);
  // v3.45: the popup's lots list is the scrolling element.
  check("apply45: popup lots list carries the scroll class", sandbox.optApplyList.className.includes("opt-apply-list"), true);
  check("apply40: popup title is the set", sandbox.optApplyTitle.textContent, "Test Ship");
  check("apply40: popup pushes a history entry", hist37.some((c) => c[0] === "push" && c[1] && c[1].bfoptapply === true), true);
  check("apply40: only the lots the bulk can still feed", applyRowText(), [
    ["Brick 2 x 4 · Black", "4 of 4 from bulk"],
    ["Rock 1 x 1 Crystal 5 Point · Trans-Blue", "1 of 2 from bulk"],
  ]);
  // v3.49: each apply row shows the piece photo, so Joseph knows
  // what he's adding — the colour-true photo (primaryImg), not the
  // lot's stored image. (v3.53: the fixture lots' stored images are
  // synthetic example.test URLs, so the rows lead with BrickLink's
  // photo of the same part in the same colour.)
  check("photo49: apply rows show the piece photo first", applyRows().map((r) => { const img = r.children.find((c) => c.tagName === "IMG"); return img && img.src; }), ["https://img.bricklink.com/ItemImage/PN/11/3001.png", "https://img.bricklink.com/ItemImage/PN/14/52.png"]);
  // v3.50: the sidebar footer shows the app version under Change
  // password, reading the same constant the header carries.
  check("version49: footer shows the app version", $("appVersion").textContent, "v" + sandbox.APP_VERSION);
  check("version94: app version is 3.94", sandbox.APP_VERSION, "3.94");
  // Escape closes it the same way as X: back() first, hidden on popstate.
  const escBacksBefore = hist37.filter((c) => c[0] === "back").length;
  sandbox.document.listeners.keydown[0]({ key: "Escape" });
  check("apply40: Escape pops the history entry, popup still open till popstate", [hist37.filter((c) => c[0] === "back").length, sandbox.optApplyModal.hidden], [escBacksBefore + 1, false]);
  sandbox._winListeners.popstate();
  check("apply40: popstate after Escape hides the popup", sandbox.optApplyModal.hidden, true);
  check("apply40: optimizer view stays open after Escape", sandbox.optViewId, applyList.id);
  // Reopen and Add the 3001 row: the set is credited 4, the bulk loses 4.
  optRows40().find((r) => optRowTextEl(r).children[0].textContent === "Test Ship (2021)").listeners.click[0]();
  applyAddBtn(applyRows()[0]).listeners.click[0]();
  check("apply40: set credited 4 of the 3001 lot", JSON.parse(sandbox.localStorage.getItem("bf:counts:10294-1"))["300126-3001-Black"], 0);
  check("apply40: bulk keeps 1 black 2x4", sandbox.findBulkList(applyList.id).parts.find((p) => p.part === "3001").qty, 1);
  check("apply40: covered lot drops off the popup", applyRowText(), [
    ["Rock 1 x 1 Crystal 5 Point · Trans-Blue", "1 of 2 from bulk"],
  ]);
  check("apply40: popup stays open after Add", sandbox.optApplyModal.hidden, false);
  check("apply40: optimizer behind it re-ranks", optRowText40("Test Ship (2021)"), "2 of 10 pieces (20%) · 2 lots");
  // Add the crystal row: the bulk crystal is gone, the popup says
  // nothing fits now.
  applyAddBtn(applyRows()[0]).listeners.click[0]();
  check("apply40: set credited 1 crystal", JSON.parse(sandbox.localStorage.getItem("bf:counts:10294-1"))["4541538-30385-Transparent_Blue"], 1);
  check("apply40: bulk crystal is gone", sandbox.findBulkList(applyList.id).parts.find((p) => p.part === "30385"), undefined);
  check("apply40: popup says nothing fits now", [sandbox.optApplyNote.hidden, sandbox.optApplyNote.textContent], [false, "No pieces from this bulk list fit Test Ship right now."]);
  check("apply40: optimizer shows 1 piece left to cover", optRowText40("Test Ship (2021)"), "1 of 10 pieces (10%) · 1 lots");
  // X only pops the history entry — the popup hides on popstate,
  // and the optimizer view stays open (v3.38 shape).
  const applyX = sandbox.optApplyModal.children[0].children[0].children.find((c) => c.className === "opt-view-x");
  const xBacksBefore = hist37.filter((c) => c[0] === "back").length;
  applyX.listeners.click[0]();
  check("apply40: X pops the history entry, popup still open till popstate", [hist37.filter((c) => c[0] === "back").length, sandbox.optApplyModal.hidden], [xBacksBefore + 1, false]);
  check("apply40: optimizer view still open after X", sandbox.optViewId, applyList.id);
  sandbox._winListeners.popstate();
  check("apply40: popstate after X hides the popup", sandbox.optApplyModal.hidden, true);
  check("apply40: popstate after X does not go back a second time", hist37.filter((c) => c[0] === "back").length, xBacksBefore + 1);
  check("apply40: optimizer view stays open after closing the popup", sandbox.optViewId, applyList.id);
  // Colour-doesn't-matter: a blue 2x4 covers a red need only when
  // it is on, and the blue pieces leave the bulk list.
  sandbox.INVENTORIES["red-1"] = { set: "red-1 Test Red", lots: 1, pieces: 2, items: [{ id: "x-3001-Red", qty: 2, dim: "2 × 4 studs", colour: "Red", any: false, tier: 1, cat: "Bricks", img: "https://example.test/x.jpg", name: "Brick 2 x 4" }] };
  sandbox.sets.push({ key: "red-1", set_num: "red-1", set_name: "Test Red", total_parts: 2, total_lots: 1 });
  sandbox.saveCounts("red-1", { "x-3001-Red": 2 });
  const blindList = sandbox.createBulkList("Blind apply test");
  sandbox.addScannedPart(blindList.id, "3001", "Brick 2 x 4", "Blue");
  sandbox.addScannedPart(blindList.id, "3001", "Brick 2 x 4", "Blue");
  sandbox.openOptApply(blindList.id, "red-1");
  check("apply40: blind off, blue does not fit a red need", [sandbox.optApplyList.children.length, sandbox.optApplyNote.hidden], [0, false]);
  sandbox.bulkOptBlind = true;
  sandbox.openOptApply(blindList.id, "red-1");
  check("apply40: blind on, blue covers the red need", applyRowText(), [["Brick 2 x 4 · Red", "2 of 2 from bulk"]]);
  applyAddBtn(applyRows()[0]).listeners.click[0]();
  check("apply40: blind Add credits the red lot", JSON.parse(sandbox.localStorage.getItem("bf:counts:red-1"))["x-3001-Red"], 0);
  check("apply40: blind Add removes the blue pieces", sandbox.findBulkList(blindList.id).parts.length, 0);
  check("apply40: blind Add leaves the popup with nothing fitting", sandbox.optApplyNote.hidden, false);
  sandbox.bulkOptBlind = false;
  sandbox.closeOptApply(true);
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "red-1");
  sandbox.saveLocalSets(sandbox.sets);
  delete sandbox.INVENTORIES["red-1"];
  // A set whose parts list never loaded still opens the popup with
  // the plain note instead of crashing.
  sandbox.sets.push({ key: "noinv-1", set_num: "noinv-1", set_name: "No Inv", total_parts: 0, total_lots: 0 });
  sandbox.openOptApply(applyList.id, "noinv-1");
  check("apply40: no inventory, popup says nothing fits", [sandbox.optApplyModal.hidden, sandbox.optApplyNote.hidden, sandbox.optApplyNote.textContent], [false, false, "No pieces from this bulk list fit No Inv right now."]);
  sandbox.closeOptApply(true);
  sandbox.sets = sandbox.sets.filter((s) => s.key !== "noinv-1");
  sandbox.saveLocalSets(sandbox.sets);
  sandbox.closeOptimizerView();

  // --- v3.41: Export list button after "Find optimal sets" ---
  const expList = sandbox.createBulkList("Export test");
  sandbox.addScannedPart(expList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(expList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(expList.id, "54200", "Slope 30 1 x 1 x 2/3", "Light Grey");
  check("export41: text lists part, colour, qty and name per lot", sandbox.bulkListExportText(expList), [
    "Bulk list: Export test",
    "3 pieces · 2 lots · exported " + sandbox.todayStr(),
    "3001 · Black ×2 — Brick 2 x 4",
    "54200 · Light Grey ×1 — Slope 30 1 x 1 x 2/3",
    "",
  ].join("\n"));
  sandbox.openBulkList(expList.id);
  const expRow = sandbox.$("setView").children.find((c) => c.className.includes("bulk-actions"));
  check("export41: Export list sits right after Find optimal sets", expRow.children.map((b) => b.textContent), ["📷 Add more", "Find optimal sets", "Export list", "Delete list", "← Back to sets"]);
  expRow.children[2].listeners.click[0]();
  check("export41: download fallback tells the user", sandbox.bulkExportStatusEl.textContent, "Export didn't work here — take a screenshot of the list instead.");

  // --- v3.42 A: rare-first suggestion order ---
  const rareList = sandbox.createBulkList("Rarity test");
  [["3001", "Brick 2 x 4", "Black", 6], ["3747", "Slope 45 2 x 1", "Dark Grey", 2], ["30385", "Rock 1 x 1 Crystal 5 Point", "Trans-Blue", 1], ["6141", "Tile 1 x 1", "White", 2]].forEach(([part, name, colour, qty]) => { for (let i = 0; i < qty; i++) sandbox.addScannedPart(rareList.id, part, name, colour); });
  check("rare42: fresh list orders by qty", sandbox.distinctBulkParts(rareList, false, false).map((p) => p.part), ["3001", "3747", "6141", "30385"]);
  sandbox.notePartCounts([
    { part: "3001", colour: "Black", sets: 1200 },
    { part: "3747", colour: "Dark Grey", sets: 3 },
    { part: "30385", colour: "Trans-Blue", sets: 45 },
  ]);
  check("rare42: rarest first once counts arrive", sandbox.distinctBulkParts(rareList, false, false).map((p) => p.part), ["3747", "30385", "3001", "6141"]);
  check("rare42: unknown-rarity parts sort last", sandbox.distinctBulkParts(rareList, false, false)[3].part, "6141");
  sandbox.localStorage.setItem("bf:partRarity", JSON.stringify({ "3001|Black": { sets: 1, at: Date.now() - 91 * 24 * 3600 * 1000 } }));
  check("rare42: stale counts expire after 90 days", sandbox.readPartRarity()["3001|Black"], undefined);

  // --- v3.42 B: fix a wrong colour on a bulk row ---
  const colourList = sandbox.createBulkList("Colour fix test");
  sandbox.addScannedPart(colourList.id, "85861", "Plate 1 x 1", "Trans-Brown");
  sandbox.addScannedPart(colourList.id, "85861", "Plate 1 x 1", "Trans-Brown");
  sandbox.addScannedPart(colourList.id, "85861", "Plate 1 x 1", "Dark Grey");
  check("colour42: two rows before the fix", sandbox.findBulkList(colourList.id).parts.map((p) => p.colour + "×" + p.qty), ["Trans-Brown×2", "Dark Grey×1"]);
  sandbox.setScannedColour(colourList.id, "85861", "Trans-Brown", "Dark Grey");
  const colourParts = sandbox.findBulkList(colourList.id).parts;
  check("colour42: fixing merges into the existing row", [colourParts.length, colourParts[0].colour, colourParts[0].qty], [1, "Dark Grey", 3]);
  sandbox.setScannedColour(colourList.id, "85861", "Dark Grey", "Black");
  check("colour42: fixing to a fresh colour moves the row", [sandbox.findBulkList(colourList.id).parts.length, sandbox.findBulkList(colourList.id).parts[0].colour, sandbox.findBulkList(colourList.id).parts[0].qty], [1, "Black", 3]);
  sandbox.setScannedColour(colourList.id, "85861", "Black", "Black");
  check("colour42: same-colour change is a no-op", sandbox.findBulkList(colourList.id).parts[0].colour, "Black");
  sandbox.openBulkList(colourList.id);
  const colourWrap = sandbox.$("setView").children.find((c) => c.className === "bulk-parts");
  const colourRow = colourWrap.children[0];
  const colourText = colourRow.children.find((c) => c.className === "set-text");
  const colourSel = colourText.children[1].children[0];
  check("colour42: row shows a colour picker", colourSel.tagName, "SELECT");
  check("colour42: picker shows the current colour", colourSel.value, "Black");
  check("colour42: picker offers other colours", colourSel.children.map((o) => o.value).includes("Red"), true);
  colourSel.value = "Red";
  colourSel.listeners.change[0]();
  check("colour42: picker change re-colours the row", sandbox.findBulkList(colourList.id).parts[0].colour, "Red");

  // --- v3.42 C: centre/brightest colour sampling ---
  const darkBox = { left: 0, upper: 0, right: 100, lower: 100, image_width: 100, image_height: 100 };
  sandbox.scanCanvas = makeTestCanvas(100, 100, (x, y) => (x >= 25 && x < 75 && y >= 25 && y < 75 ? [108, 110, 104] : [80, 60, 40]));
  check("sample42: warm dark edges don't drag Dark Grey to Brown", sandbox.sampleCanvasColour(sandbox.scanCanvas, darkBox), { r: 108, g: 110, b: 104 });
  sandbox.scanCanvas = makeTestCanvas(100, 100, (x, y) => (x >= 25 && x < 75 && y >= 25 && y < 75 ? [149, 138, 115] : [60, 40, 20]));
  check("sample42: dark edges don't drag Dark Tan to Brown", sandbox.sampleCanvasColour(sandbox.scanCanvas, darkBox), { r: 149, g: 138, b: 115 });
  const sampleList42 = sandbox.createBulkList("Sample42 test");
  sandbox.scanState.lastColour = "Black";
  sandbox.scanCanvas = makeTestCanvas(100, 100, (x, y) => (x >= 25 && x < 75 && y >= 25 && y < 75 ? [149, 138, 115] : [60, 40, 20]));
  sandbox.handleIdentified(sampleList42.id, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,s42", darkBox);
  check("sample42: shadowed Dark Tan frame pre-selects Dark Tan", sandbox.scanColourSel.value, "Dark Tan");
  sandbox.scanCancelBtn.listeners.click[0]();
  sandbox.scanCanvas = null;

  // --- v3.42 D: bulk pieces on suggestion rows ---
  const piecesList = sandbox.createBulkList("Pieces test");
  [["3001", "Brick 2 x 4", "Black", 6], ["3001", "Brick 2 x 4", "White", 3], ["3747", "Slope 45 2 x 1", "Dark Grey", 2], ["30385", "Rock 1 x 1 Crystal 5 Point", "Trans-Blue", 1]].forEach(([part, name, colour, qty]) => { for (let i = 0; i < qty; i++) sandbox.addScannedPart(piecesList.id, part, name, colour); });
  const candD = { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "", lotsCovered: 2, missingUpper: 48, shared: ["3001|Black", "3747|Dark Grey"] };
  check("pieces42: exact mode sums the shared lots", sandbox.bulkPiecesForCandidate(candD, piecesList, false), 8);
  check("pieces42: blind mode sums every colour of the part", sandbox.bulkPiecesForCandidate({ ...candD, shared: ["3001"], lotsCovered: 1 }, piecesList, true), 9);
  check("pieces42: no shared keys means no piece count", sandbox.bulkPiecesForCandidate({ ...candD, shared: undefined }, piecesList, false), null);
  const mergedD = sandbox.mergeCandidates(
    [{ set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "", lotsCovered: 2, missingUpper: 48, shared: ["3001|Black"] }],
    [
      { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "", lotsCovered: 1, missingUpper: 49, shared: ["3747|Dark Grey"] },
      { set_num: "99998-1", name: "Fake Set B", year: 2020, num_parts: 20, set_img_url: "", lotsCovered: 1, missingUpper: 19, shared: ["30385|Trans-Blue"] },
    ]);
  check("pieces42: merge unions shared lots", mergedD.find((c) => c.set_num === "99999-1").shared, ["3001|Black", "3747|Dark Grey"]);
  check("pieces42: merge adds lotsCovered", mergedD.find((c) => c.set_num === "99999-1").lotsCovered, 3);
  check("pieces42: merge keeps the new set", mergedD.length, 2);
  invokeHandler = async (name, opts) => {
    if (name === "suggest-sets") {
      return { data: { ok: true, candidates: [
        { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "https://cdn.rebrickable.com/media/sets/99999-1.jpg", lotsCovered: 2, missingUpper: 48, shared: ["3001|Black", "3747|Dark Grey"] },
      ], queried: ["3001|Black", "3747|Dark Grey"], partial: false, unmapped: [], partCounts: [{ part: "3001", colour: "Black", sets: 1200 }, { part: "3747", colour: "Dark Grey", sets: 3 }] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.runOptimizer(piecesList.id, "pieces");
  await sandbox.findSuggestions(piecesList.id, false);
  const piecesRows = sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row"));
  check("pieces42: row shows pieces from bulk", piecesRows[0].children[1].children[1].textContent, "Uses 8 pieces from bulk · 2 lots · 50 pieces total · up to 48 missing");
  check("rare42: partCounts feed the rarity cache", sandbox.readPartRarity()["3747|Dark Grey"].sets, 3);

  // v3.47 — suggestion rows lead with the exact pieces used, not
  // the lot count (Joseph: "Shares 3 lots" doesn't say how much
  // of the bulk a set uses).
  check("pieces47: row leads with pieces used", sandbox.suggSub({ lotsCovered: 2, num_parts: 50, missingUpper: 48 }, 8), "Uses 8 pieces from bulk · 2 lots · 50 pieces total · up to 48 missing");
  check("pieces47: one piece and one lot read singular", sandbox.suggSub({ lotsCovered: 1, num_parts: 10, missingUpper: 9 }, 1), "Uses 1 piece from bulk · 1 lot · 10 pieces total · up to 9 missing");
  check("pieces47: no shared keys falls back to lots only", sandbox.suggSub({ lotsCovered: 3, num_parts: 50, missingUpper: 47 }, null), "Shares 3 lots · 50 pieces total · up to 47 missing");
  check("pieces47: missing derives from num_parts when missingUpper is absent", sandbox.suggSub({ lotsCovered: 2, num_parts: 50 }, 8), "Uses 8 pieces from bulk · 2 lots · 50 pieces total · up to 48 missing");
  check("pieces47: cache key carries the v2 marker", sandbox.suggestCacheKeyFor(sandbox.distinctBulkParts(piecesList), false, false).indexOf("|v2") !== -1, true);
  // Exact mode against a pre-v3.42 function (no partCounts, no
  // shared keys on the candidates): the rows can't show piece
  // counts, so the redeploy note shows here too, not only in
  // blind mode.
  invokeHandler = async (name, opts) => {
    if (name === "suggest-sets") {
      return { data: { ok: true, candidates: [
        { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "https://cdn.rebrickable.com/media/sets/99999-1.jpg", lotsCovered: 2, missingUpper: 48 },
      ], queried: ["3001|Black", "3747|Dark Grey"], partial: false, unmapped: [] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.runOptimizer(piecesList.id, "pieces");
  sandbox.LS.set("bf:suggest", {}); // force a fresh fetch, not the pieces42 cache entry
  await sandbox.findSuggestions(piecesList.id, false);
  check("pieces47: exact mode shows the redeploy note when piece counts are unavailable", sandbox.bulkSuggWrap.children.some((c) => c.textContent && c.textContent.indexOf("Piece counts need the updated") !== -1), true);
  await sandbox.findSuggestions(piecesList.id, false); // cache hit on the old-function result now
  check("pieces47: the redeploy note survives a cached old-function result", sandbox.bulkSuggWrap.children.some((c) => c.textContent && c.textContent.indexOf("Piece counts need the updated") !== -1), true);

  // v3.48 — exact coverage from the set's inventory: the lots-based
  // "up to N missing" is a guess (5 shared lots held 96 pieces of
  // a 110-piece set, so the true missing was 14, not "up to 105").
  sandbox.INVENTORIES["99999-1"] = { set: "99999-1", lots: 3, pieces: 50, items: [
    { id: "300126-3001-Black", qty: 3, dim: "2 × 4 studs", colour: "Black", any: false, tier: 1, cat: "Bricks", img: "", name: "Brick 2 x 4" },
    { id: "374726-3747-Dark_Grey", qty: 5, dim: "", colour: "Dark Grey", any: false, tier: 1, cat: "Sloped Bricks", img: "", name: "Slope 45 2 x 1" },
    { id: "614126-6141-White", qty: 2, dim: "1 × 1 studs", colour: "White", any: false, tier: 1, cat: "Small pieces", img: "", name: "Tile 1 x 1" },
  ] };
  check("exact48: exact mode takes min(set qty, bulk qty) per lot", sandbox.suggExactCoverage({ set_num: "99999-1", num_parts: 50 }, piecesList, false), { covered: 5, missing: 45 });
  check("exact48: no inventory means no exact count", sandbox.suggExactCoverage({ set_num: "nope-1", num_parts: 10 }, piecesList, false), null);
  check("exact48: row shows exact missing, no up-to", sandbox.suggSub({ lotsCovered: 5, num_parts: 110, missingUpper: 105 }, 96, { covered: 96, missing: 14 }), "Uses 96 pieces from bulk · 5 lots · 110 pieces total · 14 missing");
  check("exact48: without an inventory the estimate keeps its up-to", sandbox.suggSub({ lotsCovered: 5, num_parts: 110, missingUpper: 105 }, 96, null), "Uses 96 pieces from bulk · 5 lots · 110 pieces total · up to 105 missing");
  // Blind mode shares one bulk pool per part: 1 Black + 1 White
  // can't cover 2 Black + 2 White, however the lots are counted.
  sandbox.INVENTORIES["99997-1"] = { set: "99997-1", lots: 2, pieces: 4, items: [
    { id: "300126-3001-Black", qty: 2, dim: "2 × 4 studs", colour: "Black", any: false, tier: 1, cat: "Bricks", img: "", name: "Brick 2 x 4" },
    { id: "300126-3001-White", qty: 2, dim: "2 × 4 studs", colour: "White", any: false, tier: 1, cat: "Bricks", img: "", name: "Brick 2 x 4" },
  ] };
  const blindPoolList = sandbox.createBulkList("Blind pool test");
  sandbox.addScannedPart(blindPoolList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.addScannedPart(blindPoolList.id, "3001", "Brick 2 x 4", "White");
  check("exact48: blind mode draws both colours from one pool", sandbox.suggExactCoverage({ set_num: "99997-1", num_parts: 4 }, blindPoolList, true), { covered: 2, missing: 2 });
  delete sandbox.INVENTORIES["99999-1"];
  delete sandbox.INVENTORIES["99997-1"];
  // Row upgrade: 99999-1's inventory is nowhere (not in the table,
  // not loaded), so the background loop fetches it through
  // import-set and the row upgrades from the estimate to exact
  // counts once it lands. Drain any loop left over from earlier
  // tests first — clearing its queue lets it exit after its
  // current set, at most one delay away.
  sandbox.suggInvQueue.length = 0;
  for (const k in sandbox.suggInvTried) delete sandbox.suggInvTried[k];
  await sleep(2000);
  delete sandbox.INVENTORIES["99999-1"];
  sandbox.LS.set("bf:suggest", {});
  invokeHandler = async (name, opts) => {
    if (name === "suggest-sets") {
      return { data: { ok: true, candidates: [
        { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "https://cdn.rebrickable.com/media/sets/99999-1.jpg", lotsCovered: 2, missingUpper: 48, shared: ["3001|Black", "3747|Dark Grey"] },
      ], queried: ["3001|Black", "3747|Dark Grey"], partial: false, unmapped: [], partCounts: [{ part: "3001", colour: "Black", sets: 1200 }] }, error: null };
    }
    if (name === "import-set") {
      return { data: { ok: true, set: { set_num: "99999-1", name: "Fake Set A", year: 2023, num_parts: 50, set_img_url: "" }, inventory: { set: "99999-1", lots: 3, pieces: 50, items: [
        { id: "300126-3001-Black", qty: 3, dim: "2 × 4 studs", colour: "Black", any: false, tier: 1, cat: "Bricks", img: "", name: "Brick 2 x 4" },
        { id: "374726-3747-Dark_Grey", qty: 5, dim: "", colour: "Dark Grey", any: false, tier: 1, cat: "Sloped Bricks", img: "", name: "Slope 45 2 x 1" },
        { id: "614126-6141-White", qty: 2, dim: "1 × 1 studs", colour: "White", any: false, tier: 1, cat: "Small pieces", img: "", name: "Tile 1 x 1" },
      ] } }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.runOptimizer(piecesList.id, "pieces");
  await sandbox.findSuggestions(piecesList.id, false);
  // The background loop waits out any in-flight suggestion fetch
  // before calling import-set (shared Rebrickable key), so the
  // inventory can land ~1.5s after the first render.
  await sleep(2500);
  const exactRows = sandbox.bulkSuggWrap.children.filter((c) => c.className.includes("sugg-row"));
  check("exact48: row upgrades to exact counts once the inventory lands", exactRows[0].children[1].children[1].textContent, "Uses 5 pieces from bulk · 2 lots · 50 pieces total · 45 missing");

  // --- v3.42 E: blind discovery widens the net ---
  let blindBodies = [];
  invokeHandler = async (name, opts) => {
    if (name === "suggest-sets") {
      blindBodies.push(opts.body);
      return { data: { ok: true, candidates: [], queried: [], partial: true, unmapped: [], partCounts: [] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.runOptimizer(optList.id, "pieces");
  sandbox.bulkOptBlindBtn.listeners.click[0]();
  check("blind42: toggle turns blind on", sandbox.bulkOptBlind, true);
  check("blind42: blind batch size is 4", sandbox.suggestBatchSize(), 4);
  blindBodies = [];
  await sandbox.findSuggestions(optList.id, false);
  check("blind42: blind batches are capped at 4 parts", blindBodies.length > 0 && blindBodies.every((b) => b.blind === true && b.parts.length <= 4), true);
  invokeHandler = async (name, opts) => {
    if (name === "suggest-sets") return { data: { ok: true, candidates: [], queried: [], partial: false, unmapped: [] }, error: null };
    return { data: null, error: { message: "no handler" } };
  };
  const blindNoteList = sandbox.createBulkList("Blind note test");
  sandbox.addScannedPart(blindNoteList.id, "3001", "Brick 2 x 4", "Black");
  sandbox.runOptimizer(blindNoteList.id, "pieces");
  await sandbox.findSuggestions(blindNoteList.id, false);
  check("blind42: old function shows the redeploy note", sandbox.bulkSuggWrap.children.some((c) => c.textContent && c.textContent.includes("redeploy it from the Supabase dashboard")), true);
  sandbox.bulkOptBlindBtn.listeners.click[0]();
  check("blind42: toggle turns blind off", sandbox.bulkOptBlind, false);
  check("blind42: exact batch size is 12", sandbox.suggestBatchSize(), 12);

  // --- v3.50: Custom builds — Rebrickable MOC CSV import + rename ---
  check("moc: filename parses MOC number + title", sandbox.parseMocCsvFilename("rebrickable_parts_moc-264975-ucs-at-te-minifig-scale-w-interior_0_6yob.csv"), { set_num: "MOC-264975", name: "UCS AT TE Minifig Scale W Interior" });
  check("moc: filename without a MOC number", sandbox.parseMocCsvFilename("rebrickable_parts_8961-1-crystal-sweeper.csv"), null);
  check("moc: csv header validates", sandbox.validateMocCsv("Part,Color,Quantity,Is Spare\n99781,0,2,False\n"), true);
  check("moc: bad header fails", sandbox.validateMocCsv("Part,Colour,Qty\n99781,0,2\n"), false);
  check("moc: isCustomBuild", sandbox.isCustomBuild({ set_num: "MOC-264975" }), true);
  check("moc: regular set is not custom", sandbox.isCustomBuild({ set_num: "8961-1" }), false);
  // Import the MOC CSV end to end (mocked function).
  invokeHandler = async (name, opts) => ({
    data: { ok: true, cached: false, set: { set_num: "MOC-264975", name: "UCS AT TE Minifig Scale W Interior", year: null, num_parts: 5, set_img_url: null }, inventory: fixtureInvMoc, lots: 2, pieces: 5 },
    error: null,
  });
  await sandbox.importMocCsvText("rebrickable_parts_moc-264975-ucs-at-te-minifig-scale-w-interior_0_6yob.csv", "Part,Color,Quantity,Is Spare\n99781,0,2,False\n28802,0,2,False\n");
  check("moc: imported set is tracked", !!sandbox.findSet("MOC-264975"), true);
  check("moc: import message names lots + pieces", $("addSetMsg").textContent.includes("2 lots") && $("addSetMsg").textContent.includes("5 pieces"), true);
  sandbox.renderSets();
  check("moc: custom list has the MOC row", $("customBuildList").children.length, 1);
  check("moc: my sets list has no MOC row", $("setList").children.filter((li) => li.children.some((c) => c.children && c.children[1] && c.children[1].textContent === "MOC-264975")).length, 0);
  check("moc: no-custom message hidden", $("noCustomMsg").hidden, true);
  // Custom rows have no drag grip and no Instructions button; the text
  // div is the row's first child (regular rows have the grip first).
  // (v3.55: a photo-less custom does have a Find photo button, same
  // instr-btn class — the check below is by label, not by class.)
  const mocRow = $("customBuildList").children[0];
  check("moc: custom row title is the build name", mocRow.children[0].children[0].textContent, "UCS AT TE Minifig Scale W Interior");
  check("moc: custom row number is the MOC number", mocRow.children[0].children[1].textContent, "MOC-264975");
  check("moc: custom row has no instructions button", mocRow.children[0].children.some((c) => c.textContent === "Instructions"), false);
  // Rename by clicking the title.
  const mocTitle = mocRow.children[0].children[0];
  mocTitle.listeners.click[0]({ stopPropagation() {} });
  const renameInput = mocTitle.children[0];
  check("moc: title click opens an input", renameInput && renameInput.tagName, "INPUT");
  renameInput.value = "AT-TE Big Build";
  renameInput.listeners.blur[0]();
  await sleep(10);
  check("moc: renamed in the list", sandbox.findSet("MOC-264975").set_name, "AT-TE Big Build");
  check("moc: rename upserted to cloud", dbCalls.some((c) => c.table === "user_sets" && c.op === "upsert" && c.rows && c.rows.set_name === "AT-TE Big Build"), true);
  sandbox.renderSets();
  check("moc: renamed title renders", $("customBuildList").children[0].children[0].children[0].textContent, "AT-TE Big Build");
  // The old import-set answers bad_set_num to a MOC number — that means
  // it hasn't been redeployed yet, and the app says so plainly.
  invokeHandler = async () => ({ data: { ok: false, error: "bad_set_num", message: "Set numbers look like 10294-1." }, error: null });
  await sandbox.importMocCsvText("rebrickable_parts_moc-999999-test-build.csv", "Part,Color,Quantity,Is Spare\n3001,0,1,False\n");
  check("moc: old function shows the redeploy note", $("addSetMsg").textContent.includes("redeploy import-set"), true);
  check("moc: failed import adds nothing", !!sandbox.findSet("MOC-999999"), false);
  // A file that isn't a Rebrickable export is refused before any call.
  await sandbox.importMocCsvText("rebrickable_parts_moc-888888-test.csv", "Not a CSV at all\n");
  check("moc: bad csv refused", $("addSetMsg").textContent.includes("doesn't look like a Rebrickable parts export"), true);

  // --- v3.51: the real error body, not "Edge Function returned a non-2xx status code" ---
  // Joseph's exact failure: the old import-set 404s on a MOC number, and
  // in the browser the error body arrives as a Response, which the old
  // code never read — so the app showed the generic message.
  const oldFn404 = { data: null, error: { message: "Edge Function returned a non-2xx status code", context: { json: async () => ({ ok: false, error: "set_not_found", message: "Rebrickable has no set MOC-264975. Check the number — it usually ends in -1." }) } } };
  check("err51: Response-context body reads", (await sandbox.readFnError(oldFn404)).error, "set_not_found");
  check("err51: plain-object context still reads", (await sandbox.readFnError({ data: null, error: { message: "x", context: { ok: false, error: "bad_csv", message: "bad csv" } } })).error, "bad_csv");
  check("err51: no context, no body", await sandbox.readFnError({ data: null, error: { message: "x" } }), null);
  // The MOC import against the old function now says redeploy, once.
  const callsBefore = dbCalls.filter((c) => c.fn === "import-set").length;
  invokeHandler = async () => oldFn404;
  await sandbox.importMocCsvText("rebrickable_parts_moc-264976-test-build.csv", "Part,Color,Quantity,Is Spare\n3001,0,1,False\n");
  check("err51: old function shows the redeploy note", $("addSetMsg").textContent.includes("redeploy import-set"), true);
  check("err51: known error is not retried", dbCalls.filter((c) => c.fn === "import-set").length - callsBefore, 1);
  // A plain set lookup 404 now shows the friendly message too.
  $("setNumInput").value = "99999-1";
  await sandbox.lookupSet();
  check("err51: lookup 404 shows the real message", $("addSetMsg").textContent.includes("Rebrickable has no set"), true);

  // --- v3.52: grip drag up (audit — Joseph: down worked, up didn't).
  // Root cause: dragMoveTo's single loop broke when it found the drop
  // spot above the dragged row, before ever assigning `dragged`, so
  // the `!dragged` guard bailed. Drive the real dragMoveTo both ways
  // with rects that follow the DOM order, like a real browser.
  if (!sandbox.findSet("10294-1")) {
    sandbox.INVENTORIES["10294-1"] = fixtureInv10294;
    sandbox.sets.push({ key: "10294-1", set_num: "10294-1", set_name: "Test Ship", total_parts: 10, total_lots: 3, user_set_id: "us-10294" });
    sandbox.saveLocalSets(sandbox.sets);
  }
  sandbox.setSelected(["8961-1"]);
  sandbox.renderSets();
  const dragList = () => sandbox.document.getElementById("setList");
  const dragOrder = () => dragList().children.map((li) => li.dataset.key);
  const wireRects = () => {
    dragList().children.forEach((li) => {
      li.getBoundingClientRect = () => {
        const idx = dragList().children.indexOf(li);
        return { top: idx * 100, height: 100, bottom: idx * 100 + 100, left: 0, right: 300 };
      };
    });
  };
  wireRects();
  check("drag52: rows to drag", dragList().children.length >= 3, true);
  const upRow = dragList().children[2];
  const upKey = upRow.dataset.key;
  sandbox.beginSetDrag({ key: upKey }, upRow);
  sandbox.dragMoveTo(40); // finger above the first row's midpoint
  check("drag52: dragging up moves the row to the top", dragOrder()[0], upKey);
  sandbox.dragMoveTo(250); // finger back down into the middle
  check("drag52: dragging back down moves it again", dragOrder()[2], upKey);
  sandbox.endSetDrag();
  check("drag52: the up-then-down order commits", sandbox.sets.map((s) => s.key).slice(0, dragOrder().length), dragOrder());
  // Drag the top row all the way down.
  wireRects();
  const downRow = dragList().children[0];
  const downKey = downRow.dataset.key;
  sandbox.beginSetDrag({ key: downKey }, downRow);
  sandbox.dragMoveTo(550); // below every row's midpoint
  check("drag52: dragging down moves the row to the bottom", dragOrder()[dragOrder().length - 1], downKey);
  sandbox.endSetDrag();
  check("drag52: the down order commits", sandbox.sets.map((s) => s.key).slice(0, dragOrder().length), dragOrder());

  // --- v3.52: tapping a picture pops it up large.
  // Sidebar thumbnails and optimizer tracked rows had the picture but
  // no tap — only the suggestion rows did. The card photo already
  // opened the 3D viewer; verify it still does.
  sandbox.renderSets();
  const sideRow = dragList().children.find((li) => li.children.some((c) => c.className === "set-thumb"));
  check("img52: a sidebar row has a thumbnail", !!sideRow, true);
  const sideThumb = sideRow.children.find((c) => c.className === "set-thumb");
  let thumbStopped = false;
  sideThumb.listeners.click[0]({ stopPropagation() { thumbStopped = true; } });
  check("img52: sidebar thumbnail tap stops the row open", thumbStopped, true);
  check("img52: sidebar thumbnail opens the picture popup", sandbox.suggLightboxEl && sandbox.suggLightboxEl.hidden, false);
  check("img52: popup shows the set picture", sandbox.suggLightboxImg && sandbox.suggLightboxImg.src, sideThumb.src);
  // Closing pops the history entry; the popstate that follows is
  // what hides it (same pattern as the v3.38 X test).
  sandbox.closeSuggLightbox();
  sandbox._winListeners.popstate();
  check("img52: popup closes again", sandbox.suggLightboxEl.hidden, true);
  // Optimizer tracked rows: same popup, and the tap must not also
  // open the apply popup.
  const optR = { setKey: "8961-1", setName: "Crystal Sweeper", piecesCovered: 5, totalPieces: 10, lotsCovered: 2 };
  const optRowEl = sandbox.optRow(optR, "bl-test");
  const optThumb = optRowEl.children.find((c) => c.className === "sugg-thumb");
  check("img52: tracked optimizer row has a thumbnail", !!optThumb, true);
  let optStopped = false;
  optThumb.listeners.click[0]({ stopPropagation() { optStopped = true; } });
  check("img52: tracked thumbnail tap stops the apply popup", optStopped, true);
  check("img52: tracked thumbnail opens the picture popup", sandbox.suggLightboxEl.hidden, false);
  sandbox.closeSuggLightbox();
  sandbox._winListeners.popstate();
  // Card photo: tap still opens the 3D viewer popup. The viewer
  // calls BulkFinder3D.show, so stub it here (the preload-only stub
  // left by an earlier test has no show).
  const prev3D = sandbox.BulkFinder3D;
  sandbox.BulkFinder3D = { show() {}, hide() {}, queuePreload(items, cb) { return 0; }, preloadState() { return { running: false, done: 0, total: 0 }; } };
  sandbox.setSelected(["8961-1"]);
  sandbox.renderSetView();
  const photoCard = sandbox.buildCard(sandbox.items[0]);
  const photoDiv = photoCard.children.find((n) => n.className === "photo");
  photoDiv.listeners.click[0]();
  check("img52: card photo opens the 3D viewer", sandbox.document.getElementById("lightbox").hidden, false);
  sandbox.closeViewer();
  check("img52: viewer closes again", sandbox.document.getElementById("lightbox").hidden, true);
  sandbox.BulkFinder3D = prev3D;

  // --- v3.52: "Need most to least" / "Need least to most" sorts.
  const html52 = fs.readFileSync("index.html", "utf8");
  check("sort52: dropdown has Need most to least", html52.includes('value="needDesc">Need most to least'), true);
  check("sort52: dropdown has Need least to most", html52.includes('value="needAsc">Need least to most'), true);
  check("sort52: need sorts are valid view sorts", sandbox.VIEW_SORTS.indexOf("needDesc") >= 0 && sandbox.VIEW_SORTS.indexOf("needAsc") >= 0, true);
  // A set key with no saved counts: remaining == quantity.
  const needItems = [
    { id: "3001-3001-Black", qty: 10, dim: "2 × 4 studs", colour: "Black", setKey: "TEST-1", name: "Brick 2 x 4", cat: "Bricks", img: "", tier: 1 },
    { id: "3005-3005-White", qty: 2, dim: "1 × 1 studs", colour: "White", setKey: "TEST-1", name: "Brick 1 x 1", cat: "Bricks", img: "", tier: 1 },
    { id: "3003-3003-Red", qty: 5, dim: "1 × 2 studs", colour: "Red", setKey: "TEST-1", name: "Brick 1 x 2", cat: "Bricks", img: "", tier: 1 },
  ];
  sandbox.viewSort = "needDesc";
  check("sort52: need most first", sandbox.sortViewList(needItems).map((i) => i.qty), [10, 5, 2]);
  sandbox.viewSort = "needAsc";
  check("sort52: need least first", sandbox.sortViewList(needItems).map((i) => i.qty), [2, 5, 10]);
  sandbox.viewSort = "volAsc";

  // --- v3.53: MOC photos show the right colour, and Group like parts
  // orders groups by their average piece.
  // Photo audit (Joseph, Nov 29): the AT-TE's red 54200 slope showed
  // a black slope, the lime 15571 a black one, the dark-grey 15573 a
  // light-grey one. The import stored Rebrickable's part photo — one
  // colour per part — because a MOC CSV has no element ids. The card
  // now leads with BrickLink's photo of the same part in the same
  // colour, for lots already uploaded as well as future imports.
  const mocRed = { setKey: 'MOC-264975', cat: 'Sloped Bricks', colour: 'Red', dim: '1 × 1 studs', qty: 14, id: '54200-54200-Bright_Red', img: 'https://cdn.rebrickable.com/media/parts/photos/54200.jpg', name: 'Slope 30 1 x 1 x 2/3' };
  check("photo53: MOC red slope leads with BrickLink red", sandbox.primaryImg(mocRed), 'https://img.bricklink.com/ItemImage/PN/5/54200.png');
  check("photo53: MOC candidates are BrickLink then stored", sandbox.photoCandidates(mocRed), ['https://img.bricklink.com/ItemImage/PN/5/54200.png', 'https://cdn.rebrickable.com/media/parts/photos/54200.jpg']);
  const mocLime = { setKey: 'MOC-264975', cat: 'Sloped Bricks', colour: 'Lime Green', dim: '2 × 1 studs', qty: 10, id: '15571-15571-Bright_Yellowish_Green', img: 'https://cdn.rebrickable.com/media/parts/photos/15571.jpg', name: 'Slope 45 2 x 1 Triple' };
  check("photo53: MOC lime slope leads with BrickLink lime", sandbox.primaryImg(mocLime), 'https://img.bricklink.com/ItemImage/PN/34/15571.png');
  const mocUnmapped = { setKey: 'MOC-264975', cat: 'Bricks', colour: 'Bright Purple', dim: '1 × 1 studs', qty: 2, id: '3001-3001-Bright_Purple', img: 'https://cdn.rebrickable.com/media/parts/photos/3001.jpg', name: 'Brick 1 x 1' };
  check("photo53: unmapped colour keeps the stored photo", sandbox.primaryImg(mocUnmapped), 'https://cdn.rebrickable.com/media/parts/photos/3001.jpg');
  const elemLot = { setKey: '8961-1', cat: 'Bricks', colour: 'Black', dim: '2 × 4 studs', qty: 16, id: '300126-3001-Black', img: 'https://www.lego.com/cdn/product-assets/element.img.lod5photo.192x192/300126.jpg', name: 'Brick 2 x 4' };
  check("photo53: element photo stays the primary", sandbox.primaryImg(elemLot), elemLot.img);
  check("photo53: element lot candidates are stored then BrickLink", sandbox.photoCandidates(elemLot), [elemLot.img, 'https://img.bricklink.com/ItemImage/PN/11/3001.png']);
  check("photo53: fallback resolves a renumbered part", sandbox.fallbackImg({ setKey: '8961-1', cat: 'Bricks', colour: 'Black', id: 'x-59900-Black' }), 'https://img.bricklink.com/ItemImage/PN/11/4589b.png');
  check("photo53: fallback resolves 6141 to 4073", sandbox.fallbackImg({ setKey: '8961-1', cat: 'Plates', colour: 'White', id: 'x-6141-White' }), 'https://img.bricklink.com/ItemImage/PN/1/4073.png');
  check("photo53: fallback has no part photo for a rock monster", sandbox.fallbackImg({ setKey: '8961-1', cat: 'Minifig / Accessories', colour: 'Trans-Blue', id: 'x-64786-Transparent_Blue' }), '');
  // buildCard for the MOC lot: BrickLink photo first, stored photo on
  // error, part number when both are dead.
  const mocCard = sandbox.buildCard(mocRed);
  const mocPhoto = mocCard.children.find((n) => n.className === 'photo');
  const mocImg = mocPhoto.children[0];
  check("photo53: MOC card shows the BrickLink photo", mocImg.src, 'https://img.bricklink.com/ItemImage/PN/5/54200.png');
  mocImg.listeners.error[0]();
  check("photo53: dead BrickLink photo falls back to the stored photo", mocImg.src, 'https://cdn.rebrickable.com/media/parts/photos/54200.jpg');
  mocImg.listeners.error[0]();
  check("photo53: both dead hides the image", mocImg.style.display, 'none');
  check("photo53: both dead shows Part 54200", mocPhoto.children.some((n) => n.className === 'photo-fallback' && n.textContent === 'Part 54200'), true);
  // The 3D viewer gets the colour-true photo as its reference.
  let lastShow53 = null;
  sandbox.BulkFinder3D = { show(p, c, img, fb) { lastShow53 = [p, c, img, fb]; }, hide() {}, queuePreload(items, cb) { return 0; }, preloadState() { return { running: false, done: 0, total: 0 }; } };
  sandbox.openViewer(mocRed);
  check("photo53: viewer reference is the BrickLink photo", lastShow53[2], 'https://img.bricklink.com/ItemImage/PN/5/54200.png');
  check("photo53: viewer fallback is the stored photo", lastShow53[3], 'https://cdn.rebrickable.com/media/parts/photos/54200.jpg');
  sandbox.closeViewer();
  // Group like parts (Joseph, Nov 29): the groups themselves smallest
  // to largest, smallest pieces at the top of the page — a group whose
  // smallest piece is 1×1 but whose pieces are mostly big must not
  // lead, and the small Technic pieces must start the page.
  sandbox.viewSort = 'groupAsc';
  const avgItems = [
    { id: '3001-3001-Black', qty: 1, dim: '1 × 1 studs', colour: 'Black', setKey: 'TEST-1', name: 'Plate 1 x 1', cat: 'Plates', img: '', tier: 1 },
    { id: '3002-3002-Black', qty: 1, dim: '8 × 16 studs', colour: 'Black', setKey: 'TEST-1', name: 'Plate 8 x 16', cat: 'Plates', img: '', tier: 1 },
    { id: '3003-3003-Black', qty: 1, dim: '2 × 2 studs', colour: 'Black', setKey: 'TEST-1', name: 'Brick 2 x 2', cat: 'Bricks', img: '', tier: 1 },
    { id: '3004-3004-Black', qty: 1, dim: '2 × 2 studs', colour: 'Black', setKey: 'TEST-1', name: 'Brick 2 x 2', cat: 'Bricks', img: '', tier: 1 },
  ];
  check("group53: a group of big pieces does not lead on one tiny piece", sandbox.sortViewList(avgItems).map((i) => i.cat), ['Bricks', 'Bricks', 'Plates', 'Plates']);
  const smallItems = [
    { id: '3001-3001-Black', qty: 1, dim: '1 × 1 studs', colour: 'Black', setKey: 'TEST-1', name: 'Brick 1 x 1', cat: 'Small pieces', img: '', tier: 1 },
    { id: '3005-3005-Black', qty: 1, dim: '1 × 1 studs', colour: 'Black', setKey: 'TEST-1', name: 'Plate 1 x 1', cat: 'Small pieces', img: '', tier: 1 },
    { id: '3003-3003-Black', qty: 1, dim: '1 × 1 studs', colour: 'Black', setKey: 'TEST-1', name: 'Brick 1 x 1', cat: 'Bricks', img: '', tier: 1 },
    { id: '3004-3004-Black', qty: 1, dim: '2 × 4 studs', colour: 'Black', setKey: 'TEST-1', name: 'Brick 2 x 4', cat: 'Bricks', img: '', tier: 1 },
  ];
  const smallSorted = sandbox.sortViewList(smallItems);
  check("group53: small Technic pieces top the page", smallSorted.map((i) => i.cat), ['Small pieces', 'Small pieces', 'Bricks', 'Bricks']);
  check("group53: smallest first inside the Bricks run", smallSorted.slice(2).map((i) => i.dim), ['1 × 1 studs', '2 × 4 studs']);
  sandbox.viewSort = 'volAsc';

  // --- v3.55: MOC set photos — auto-backfill, no key ---
  // Joseph, Nov 29: "Have it auto add images to all the custom mocs
  // in there already" + "those custom moc list better be saved to the
  // subabase like all the other sets". The lookup-moc-photo function
  // HEAD-checks Rebrickable's public image CDN for moc-<number>.jpg
  // (verified live: 4/4 MOCs answer 200 image/jpeg) — no key, no
  // search engine, no Rebrickable page ever fetched. Google's official
  // image-search API is the switchable upgrade (one env var on the
  // function). The photo is that MOC number's own main photo, so the
  // app saves it straight away — no preview step.
  sandbox.mocPhotoAttempted = {};
  sandbox.mocPhotoBackfillRunning = false;
  const mocPhotoMock = async (name, opts) => {
    if (name === "lookup-moc-photo") {
      const b = (opts && opts.body) || {};
      if (b.save === true) return { data: { ok: true, saved: true, set_num: b.set_num, image_url: b.image_url }, error: null };
      const num = String(b.set_num || "").replace(/^MOC-/i, "");
      const url = "https://cdn.rebrickable.com/media/mocs/moc-" + num + ".jpg";
      return { data: { ok: true, provider: "cdn", set_num: b.set_num, name: null, imageUrl: url, sourceUrl: url, candidates: [{ imageUrl: url, name: null, sourceUrl: url }] }, error: null };
    }
    return { data: null, error: { message: "no handler" } };
  };
  invokeHandler = mocPhotoMock;
  const mocInv55 = (num) => ({ set: "MOC-" + num, lots: 1, pieces: 1, items: [{ id: "x-3001-Black", qty: 1, colour: "Black", any: false, tier: 2, cat: "Bricks", img: "", name: "Brick 2 x 4" }] });
  sandbox.INVENTORIES["MOC-249135"] = mocInv55(249135);
  sandbox.INVENTORIES["MOC-265406"] = mocInv55(265406);
  sandbox.INVENTORIES["MOC-237255"] = { ...mocInv55(237255), set_img_url: "https://cdn.rebrickable.com/media/mocs/moc-237255.jpg" };
  sandbox.sets.push(
    { key: "MOC-249135", set_num: "MOC-249135", set_name: "Sandcrawler Modified", total_parts: 1, total_lots: 1, user_set_id: "us-MOC-249135" },
    { key: "MOC-265406", set_num: "MOC-265406", set_name: "Empowered Earth Monster", total_parts: 1, total_lots: 1, user_set_id: "us-MOC-265406" },
    { key: "MOC-237255", set_num: "MOC-237255", set_name: "Ninjago ICE Dragon", total_parts: 1, total_lots: 1, user_set_id: "us-MOC-237255" },
  );
  sandbox.saveLocalSets(sandbox.sets);
  sandbox.renderSets();
  // The rows render synchronously; the backfill is still in flight.
  const mocRow249 = $("customBuildList").children.find((li) => li.dataset.key === "MOC-249135");
  const mocRow237 = $("customBuildList").children.find((li) => li.dataset.key === "MOC-237255");
  check("photo55: photo-less custom has a Find photo button", mocRow249.children[0].children.some((c) => c.className === "instr-btn" && c.textContent === "Find photo"), true);
  check("photo55: custom with a photo has no Find photo button", mocRow237.children[0].children.some((c) => c.className === "instr-btn" && c.textContent === "Find photo"), false);
  await sleep(50);
  // The v3.50 AT-TE (no photo yet, attempt flag reset above) is in the
  // same pass, so the backfill covers three builds, not two.
  check("photo55: backfill photographed the AT-TE", sandbox.INVENTORIES["MOC-264975"].set_img_url, "https://cdn.rebrickable.com/media/mocs/moc-264975.jpg");
  check("photo55: backfill photographed the Sandcrawler", sandbox.INVENTORIES["MOC-249135"].set_img_url, "https://cdn.rebrickable.com/media/mocs/moc-249135.jpg");
  check("photo55: backfill photographed the Earth Monster", sandbox.INVENTORIES["MOC-265406"].set_img_url, "https://cdn.rebrickable.com/media/mocs/moc-265406.jpg");
  check("photo55: the build that already had a photo was never looked up", dbCalls.filter((c) => c.fn === "lookup-moc-photo" && c.body && c.body.set_num === "MOC-237255").length, 0);
  check("photo55: every photo was saved through the function", dbCalls.filter((c) => c.fn === "lookup-moc-photo" && c.body && c.body.save === true).length, 3);
  check("photo55: status names the count", $("customPhotoMsg").textContent.includes("Photos added to 3 custom builds"), true);
  // A second pass does nothing — one attempt per build per session.
  const photoCallsMid = dbCalls.filter((c) => c.fn === "lookup-moc-photo").length;
  await sandbox.backfillMocPhotos();
  check("photo55: backfill does not run twice", dbCalls.filter((c) => c.fn === "lookup-moc-photo").length - photoCallsMid, 0);
  // A MOC with no photo on the CDN: the lookup misses once (no retry),
  // nothing is saved, and the message says so.
  invokeHandler = async (name, opts) => {
    if (name === "lookup-moc-photo") return { data: { ok: false, error: "moc_not_found", message: "No photo found for that MOC — Rebrickable has no main photo for it yet." }, error: null };
    return { data: null, error: { message: "no handler" } };
  };
  sandbox.INVENTORIES["MOC-238731"] = mocInv55(238731);
  sandbox.sets.push({ key: "MOC-238731", set_num: "MOC-238731", set_name: "Ninjago Fire Dragon", total_parts: 1, total_lots: 1, user_set_id: "us-MOC-238731" });
  sandbox.saveLocalSets(sandbox.sets);
  const missBefore = dbCalls.filter((c) => c.fn === "lookup-moc-photo").length;
  check("photo55: lookup miss returns false", await sandbox.fetchMocPhoto("MOC-238731"), false);
  check("photo55: lookup miss is not retried", dbCalls.filter((c) => c.fn === "lookup-moc-photo").length - missBefore, 1);
  check("photo55: lookup miss saves nothing", dbCalls.filter((c) => c.fn === "lookup-moc-photo" && c.body && c.body.save === true && c.body.set_num === "MOC-238731").length, 0);
  check("photo55: lookup miss leaves the photo empty", sandbox.INVENTORIES["MOC-238731"].set_img_url, undefined);
  check("photo55: miss message is plain", sandbox.mocPhotoErrorText({ data: { ok: false, error: "moc_not_found", message: "No photo found for that MOC — Rebrickable has no main photo for it yet." } }, null).includes("No photo found"), true);
  // The row's Find photo button retries that one build — and this time
  // the lookup answers.
  invokeHandler = mocPhotoMock;
  sandbox.renderSets();
  const mocRow238 = $("customBuildList").children.find((li) => li.dataset.key === "MOC-238731");
  const photoBtn238 = mocRow238.children[0].children.find((c) => c.className === "instr-btn" && c.textContent === "Find photo");
  check("photo55: missed build still shows Find photo", !!photoBtn238, true);
  photoBtn238.listeners.click[0]({ stopPropagation() {} });
  await sleep(50);
  check("photo55: button retry photographed the Fire Dragon", sandbox.INVENTORIES["MOC-238731"].set_img_url, "https://cdn.rebrickable.com/media/mocs/moc-238731.jpg");
  // Joseph's second demand: the custom MOC list is saved to Supabase
  // like every other set. The v3.50 import above already proved it —
  // the MOC's user_sets row and its parts went up with the same calls
  // as a regular set, and the startup refresh creates a cloud row for
  // any local-only set (its counts upload on open).
  check("photo55: MOC import upserted its user_sets row", dbCalls.some((c) => c.table === "user_sets" && c.op === "upsert" && c.rows && c.rows.set_num === "MOC-264975"), true);
  check("photo55: MOC import upserted its set_parts rows", dbCalls.some((c) => c.table === "set_parts" && c.op === "upsert" && Array.isArray(c.rows) && c.rows.some((r) => r.user_set_id === "us-MOC-264975")), true);


  // --- v3.63 — multi-hunter sync: delta writes (compare-and-swap),
  // targeted remote rendering, dirty-flag re-pulls, empty-cloud
  // guards, channel recovery. The cloud is a stateful store here so
  // another hunter's write can really land between our read and write.
  {
    const prevUser63 = sandbox.user;
    const prevBulkLists63 = sandbox.bulkLists;
    const prevBulkIds63 = sandbox.LS.get("bf:bulkCloudIds", {});
    const prevMerged63 = sandbox.bulkMergedThisSession;
    sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
    sandbox.navigator.onLine = true;
    sandbox.LS.set("bf:outbox", []);
    const meta63 = sandbox.sets.find((s) => s.key === "8961-1");
    meta63.user_set_id = "us-8961-1";
    sandbox.bulkViewId = null;
    sandbox.setSelected(["8961-1"]);
    const inv63 = sandbox.getInventory("8961-1");
    const lot63 = { ...inv63.items.find((it) => it.id === "300126-3001-Black"), setKey: "8961-1" };
    const setLocal63 = (n) => {
      if (!sandbox.remainingBySet["8961-1"]) sandbox.remainingBySet["8961-1"] = sandbox.loadCounts("8961-1");
      sandbox.remainingBySet["8961-1"][lot63.id] = n;
      sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    };
    const cloudRow63 = () => cloudPartsStore.get("us-8961-1|" + lot63.id);
    cloudPartsStore = new Map();
    cloudPartsStore.set("us-8961-1|" + lot63.id, { user_set_id: "us-8961-1", part_key: lot63.id, qty_remaining: 5, qty_needed: lot63.qty });

    // Two hunters, same lot, same moment: cloud 5, the other hunter's
    // find lands first (5 -> 4), then our tap syncs. Absolute writes
    // would land 4 and lose a find; the delta must land 3.
    setLocal63(5);
    cloudRow63().qty_remaining = 4;
    sandbox.changeRemaining(lot63, -1);
    await sleep(30);
    check("sync63: simultaneous same-lot taps both count", cloudRow63().qty_remaining, 3);
    check("sync63: delta op drained from the outbox", sandbox.outbox().length, 0);

    // Clamp at zero: cloud already 0 (the other hunter finished the
    // lot), our stale screen still shows 1 and we tap minus.
    setLocal63(1);
    cloudRow63().qty_remaining = 0;
    sandbox.changeRemaining(lot63, -1);
    await sleep(30);
    check("sync63: remaining never goes negative", cloudRow63().qty_remaining, 0);
    check("sync63: absorbed tap still drains", sandbox.outbox().length, 0);

    // Clamp at full: cloud back at qty_needed, our undo tap is absorbed.
    setLocal63(lot63.qty - 1);
    cloudRow63().qty_remaining = lot63.qty;
    sandbox.changeRemaining(lot63, +1);
    await sleep(30);
    check("sync63: remaining never exceeds qty needed", cloudRow63().qty_remaining, lot63.qty);

    // Offline queue: two finds offline, two finds by another hunter
    // meanwhile — reconnecting applies our deltas on top of theirs.
    setLocal63(5);
    cloudRow63().qty_remaining = 5;
    sandbox.navigator.onLine = false;
    sandbox.changeRemaining(lot63, -1);
    sandbox.changeRemaining(lot63, -1);
    check("sync63: offline finds queue as deltas", sandbox.outbox().map((o) => o.kind + ":" + o.delta), ["partDelta:-1", "partDelta:-1"]);
    cloudRow63().qty_remaining = 3; // the other hunter found two
    sandbox.navigator.onLine = true;
    await sandbox.processOutbox();
    check("sync63: offline deltas land on top of remote finds", cloudRow63().qty_remaining, 1);

    // No cloud row yet: the delta op inserts its absolute fallback.
    cloudPartsStore.delete("us-8961-1|" + lot63.id);
    setLocal63(5);
    sandbox.changeRemaining(lot63, -1);
    await sleep(30);
    check("sync63: missing cloud row inserts the local value", cloudRow63() && cloudRow63().qty_remaining, 4);

    // A pending delta lot is protected from pulls, like pending
    // absolute ops always were.
    setLocal63(2);
    sandbox.LS.set("bf:outbox", [{ kind: "partDelta", user_set_id: "us-8961-1", part_key: lot63.id, delta: -1, row: { part_key: lot63.id, qty_remaining: 2 } }]);
    cloudRow63().qty_remaining = 0;
    await sandbox.pullRemoteCounts(meta63);
    check("sync63: pull keeps a pending delta lot", sandbox.remainingBySet["8961-1"][lot63.id], 2);
    sandbox.LS.set("bf:outbox", []);
    cloudPartsStore = null;

    // Remote change updates cards in place — no full re-render, so
    // scroll and card chunks survive another hunter's tap.
    setLocal63(5);
    setPartsRows = [{ part_key: lot63.id, qty_remaining: 2 }];
    let fullRenders63 = 0;
    const realRenderSetView63 = sandbox.renderSetView;
    sandbox.renderSetView = () => { fullRenders63++; };
    await sandbox.pullRemoteCounts(meta63);
    sandbox.renderSetView = realRenderSetView63;
    check("sync63: remote tap adopted", sandbox.remainingBySet["8961-1"][lot63.id], 2);
    check("sync63: remote tap does not full-render the view", fullRenders63, 0);

    // Empty cloud read never resets counts to full.
    setPartsRows = [];
    await sandbox.pullRemoteCounts(meta63);
    check("sync63: empty cloud pull keeps local counts", sandbox.remainingBySet["8961-1"][lot63.id], 2);

    // An event mid-pull re-pulls instead of being dropped: the first
    // pull reads stale rows (gated), the event fires during it, the
    // re-pull reads fresh rows.
    setLocal63(5);
    setPartsRows = [{ part_key: lot63.id, qty_remaining: 4 }];
    let openGate63;
    partsSelectGate = new Promise((r) => { openGate63 = r; });
    const firstPull63 = sandbox.pullRemoteCounts(meta63);
    await sleep(10);
    fireParts({ new: { user_set_id: "us-8961-1", part_key: lot63.id, qty_remaining: 2 } });
    setPartsRows = [{ part_key: lot63.id, qty_remaining: 2 }];
    partsSelectGate = null;
    openGate63();
    await firstPull63;
    await sleep(30);
    check("sync63: mid-pull event re-pulls to the fresh value", sandbox.remainingBySet["8961-1"][lot63.id], 2);
    setPartsRows = [];

    // Bulk list: simultaneous scans of the same piece both count;
    // removes are deltas too, and taking the cloud row to zero
    // deletes it.
    sandbox.bulkLists = [];
    sandbox.saveBulkLists();
    sandbox.LS.set("bf:bulkCloudIds", {});
    sandbox.bulkMergedThisSession = {};
    const bl63 = sandbox.createBulkList("Hunt 63");
    await sleep(30); // first-login cloud create lands
    const blCloud63 = sandbox.bulkCloudIds()[bl63.id];
    bl63.parts = [{ part: "3001", name: "Brick 2 x 4", colour: "Black", qty: 3, img: "" }];
    sandbox.saveBulkLists();
    cloudBulkStore = new Map();
    cloudBulkStore.set(blCloud63 + "|3001|Black", { list_id: blCloud63, part: "3001", colour: "Black", qty: 4 }); // other hunter scanned one
    sandbox.addScannedPart(bl63.id, "3001", "Brick 2 x 4", "Black");
    await sleep(30);
    check("sync63: simultaneous scans both count", cloudBulkStore.get(blCloud63 + "|3001|Black").qty, 5);
    sandbox.removeScannedPart(bl63.id, "3001", "Black", 2);
    await sleep(30);
    check("sync63: bulk remove is a delta, not an overwrite", cloudBulkStore.get(blCloud63 + "|3001|Black").qty, 3);
    sandbox.removeScannedPart(bl63.id, "3001", "Black", 5);
    await sleep(30);
    check("sync63: bulk delta to zero deletes the cloud row", cloudBulkStore.has(blCloud63 + "|3001|Black"), false);
    cloudBulkStore = null;

    // Delete-all adoption: after this device's merge, an empty cloud
    // list means another device deleted every row.
    bl63.parts = [{ part: "3001", name: "Brick 2 x 4", colour: "Black", qty: 3, img: "" }];
    sandbox.saveBulkLists();
    cloudBulkItemsRows = [];
    await sandbox.pullBulkListItems(bl63);
    check("sync63: remote delete-all empties the local list", bl63.parts.length, 0);
    // Before the merge, empty still means "not uploaded yet".
    const bl63b = { id: "bl-63b", name: "Hunt 63b", created: Date.now(), parts: [{ part: "3001", name: "Brick 2 x 4", colour: "Red", qty: 2, img: "" }] };
    sandbox.bulkLists.push(bl63b);
    sandbox.saveBulkLists();
    const ids63 = sandbox.bulkCloudIds();
    ids63[bl63b.id] = "blc-hunt63b";
    sandbox.LS.set("bf:bulkCloudIds", ids63);
    await sandbox.pullBulkListItems(bl63b);
    check("sync63: pre-merge empty cloud keeps local parts", bl63b.parts.length, 1);
    cloudBulkItemsRows = null;

    // Channel recovery: an errored channel rejoins on its own; an
    // intentional unsubscribe never does.
    sandbox.unsubscribeLive();
    sandbox.liveRetryDelayMs = 10;
    sandbox.subscribeLive();
    const ch63 = mockChannels[mockChannels.length - 1];
    const chansBefore63 = mockChannels.length;
    ch63._statusCb("CHANNEL_ERROR");
    await sleep(60);
    check("sync63: errored channel resubscribes itself", mockChannels.length > chansBefore63 && !!sandbox.liveChannel, true);
    const ch63b = mockChannels[mockChannels.length - 1];
    sandbox.unsubscribeLive();
    const chansBefore63b = mockChannels.length;
    ch63b._statusCb("CLOSED");
    await sleep(60);
    check("sync63: intentional unsubscribe stays unsubscribed", mockChannels.length, chansBefore63b);
    sandbox.liveRetryDelayMs = 5000;

    sandbox.user = prevUser63;
    sandbox.bulkLists = prevBulkLists63;
    sandbox.saveBulkLists();
    sandbox.LS.set("bf:bulkCloudIds", prevBulkIds63);
    sandbox.bulkMergedThisSession = prevMerged63;
    sandbox.LS.set("bf:outbox", []);
  }

  // --- v3.65 — kinda placeholders: separate semi-correct count,
  // badge fraction, covered ring, auto-replace, accept conversion,
  // sidebar toggle (data kept while off), merged sums, bulk rows,
  // local persistence, missing-column fallback, cloud delta CAS.
  {
    const prevUser65 = sandbox.user;
    const prevBulkLists65 = sandbox.bulkLists;
    const prevBulkIds65 = sandbox.LS.get("bf:bulkCloudIds", {});
    const findAll65 = (root, cls, out) => {
      out = out || [];
      (root.children || []).forEach((c) => {
        if ((c.className || "").split(" ").includes(cls)) out.push(c);
        findAll65(c, cls, out);
      });
      return out;
    };
    sandbox.user = null; // guest: local-only first
    sandbox.bulkViewId = null;
    sandbox.LS.set("bf:outbox", []);
    sandbox.setKindaOn(true);
    sandbox.setSelected(["8961-1"]);
    const inv65 = sandbox.getInventory("8961-1");
    const lot65 = { ...inv65.items.find((it) => it.id === "300126-3001-Black"), setKey: "8961-1" };
    const setRem65 = (n) => {
      if (!sandbox.remainingBySet["8961-1"]) sandbox.remainingBySet["8961-1"] = sandbox.loadCounts("8961-1");
      sandbox.remainingBySet["8961-1"][lot65.id] = n;
      sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    };
    const clearKinda65 = () => { sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1"); };
    setRem65(4); clearKinda65();
    check("kinda65: toggle defaults on", sandbox.kindaOn, true);
    check("kinda65: toggle button labels on", $("kindaToggleBtn").textContent, "≈ Kinda placeholders: On");
    sandbox.changeKinda(lot65, +1);
    sandbox.changeKinda(lot65, +1);
    check("kinda65: taps record placeholders", sandbox.rawKindaOfLot(lot65), 2);
    check("kinda65: left is unchanged", sandbox.remOf(lot65), 4);
    check("kinda65: badge fraction state", sandbox.kindaStateFor(lot65).badge, "2/4 kinda");
    check("kinda65: not covered yet", sandbox.kindaStateFor(lot65).covered, false);
    check("kinda65: persisted locally", JSON.parse(sandbox.localStorage.getItem("bf:kinda:8961-1"))[lot65.id], 2);
    delete sandbox.kindaBySet["8961-1"];
    check("kinda65: persistence round-trip", sandbox.loadKinda("8961-1")[lot65.id], 2);
    let card65 = sandbox.buildCard(lot65);
    let stack65 = findAll65(card65, "counter-plus-stack")[0];
    check("kinda65: kinda button sits above plus", stack65.children.map((c) => c.textContent), ["≈+", "+"]);
    check("kinda65: card badge shows fraction", findAll65(card65, "kinda-badge")[0].textContent, "2/4 kinda");
    check("kinda65: no ring before covered", card65.className.split(" ").includes("kinda-covered"), false);
    // Long-press decrements; the click after it is swallowed; a
    // normal tap increments; movement cancels the hold (scroll).
    const kbtn65 = findAll65(card65, "kinda-btn")[0];
    kbtn65.listeners.pointerdown[0]({ button: 0, clientX: 10, clientY: 10 });
    await sleep(560);
    check("kinda65: long-press decrements", sandbox.rawKindaOfLot(lot65), 1);
    kbtn65.listeners.click[0]();
    check("kinda65: click after long-press swallowed", sandbox.rawKindaOfLot(lot65), 1);
    kbtn65.listeners.click[0]();
    check("kinda65: normal tap increments", sandbox.rawKindaOfLot(lot65), 2);
    kbtn65.listeners.pointerdown[0]({ button: 0, clientX: 10, clientY: 10 });
    kbtn65.listeners.pointermove[0]({ clientX: 40, clientY: 10 });
    await sleep(560);
    check("kinda65: scroll movement cancels hold", sandbox.rawKindaOfLot(lot65), 2);
    // Covered at kinda >= left; extra taps absorbed.
    sandbox.changeKinda(lot65, +1);
    sandbox.changeKinda(lot65, +1);
    check("kinda65: covered badge", sandbox.kindaStateFor(lot65).badge, "covered by kinda");
    check("kinda65: covered state", sandbox.kindaStateFor(lot65).covered, true);
    check("kinda65: tap past covered absorbed", sandbox.changeKinda(lot65, +1), false);
    card65 = sandbox.buildCard(lot65);
    check("kinda65: covered ring on card", card65.className.split(" ").includes("kinda-covered"), true);
    // Auto-replace: a real find drops left and effective kinda with
    // it; undoing the find brings the placeholder back.
    sandbox.changeRemaining(lot65, -1);
    check("kinda65: real find auto-replaces placeholder", [sandbox.remOf(lot65), sandbox.kindaStateFor(lot65).kinda], [3, 3]);
    sandbox.changeRemaining(lot65, +1);
    check("kinda65: undo restores placeholder", [sandbox.remOf(lot65), sandbox.kindaStateFor(lot65).kinda], [4, 4]);
    // Accept (v3.70): no covered bubble; \u2248+ tap on covered card
    // -> confirm -> converts to found, kinda clears.
    card65 = sandbox.buildCard(lot65);
    check("kinda65: covered card has no bubble", findAll65(card65, "kinda-badge").length, 0);
    findAll65(card65, "kinda-btn")[0].listeners.click[0]();
    check("kinda65: accept asks first", sandbox.confirmModal.hidden, false);
    sandbox.confirmYesEl.listeners.click[0]();
    check("kinda65: accept converts to found", sandbox.remOf(lot65), 0);
    check("kinda65: accept clears kinda", sandbox.rawKindaOfLot(lot65), 0);
    // Toggle off hides UI, keeps data; on restores it.
    setRem65(4); clearKinda65();
    sandbox.changeKinda(lot65, +1);
    sandbox.changeKinda(lot65, +1);
    sandbox.setKindaOn(false);
    check("kinda65: toggle persists off", JSON.parse(sandbox.localStorage.getItem("bf:kindaOn")), false);
    card65 = sandbox.buildCard(lot65);
    check("kinda65: off hides kinda button", findAll65(card65, "kinda-btn").length, 0);
    check("kinda65: off hides badge", findAll65(card65, "kinda-badge").length, 0);
    check("kinda65: off keeps data", sandbox.rawKindaOfLot(lot65), 2);
    sandbox.setKindaOn(true);
    card65 = sandbox.buildCard(lot65);
    check("kinda65: on restores badge", findAll65(card65, "kinda-badge")[0].textContent, "2/4 kinda");
    // Merged card: sums across lots; tap fills first lot with room,
    // long-press decrement takes from the last lot holding kinda.
    const lotA65 = { ...lot65 };
    const lotB65 = { ...lot65, setKey: "10294-1" };
    sandbox.items = [lotA65, lotB65];
    sandbox.selectedKeys = ["8961-1", "10294-1"];
    sandbox.remainingBySet["8961-1"][lot65.id] = 2;
    if (!sandbox.remainingBySet["10294-1"]) sandbox.remainingBySet["10294-1"] = {};
    sandbox.remainingBySet["10294-1"][lot65.id] = 3;
    sandbox.kindaBySet["8961-1"] = { [lot65.id]: 1 };
    sandbox.kindaBySet["10294-1"] = {};
    const merged65 = { merged: true, id: lot65.id, setKey: "8961-1", colour: "Black", qty: 5, lots: [{ setKey: "8961-1", id: lot65.id, qty: 2 }, { setKey: "10294-1", id: lot65.id, qty: 3 }] };
    check("kinda65: merged badge sums lots", sandbox.kindaStateFor(merged65).badge, "1/5 kinda");
    sandbox.changeKinda(merged65, +1);
    check("kinda65: merged tap fills first lot with room", [sandbox.rawKindaOfLot(lotA65), sandbox.rawKindaOfLot(lotB65)], [2, 0]);
    sandbox.changeKinda(merged65, +1);
    check("kinda65: merged tap moves to next lot", [sandbox.rawKindaOfLot(lotA65), sandbox.rawKindaOfLot(lotB65)], [2, 1]);
    sandbox.changeKinda(merged65, -1);
    check("kinda65: merged decrement takes from last lot", [sandbox.rawKindaOfLot(lotA65), sandbox.rawKindaOfLot(lotB65)], [2, 0]);
    sandbox.kindaBySet["10294-1"] = {};
    sandbox.setSelected(["8961-1"]);
    setRem65(4); clearKinda65();
    // Bulk rows: badge, auto-replace on exact scan, accept, and a
    // placeholder-only row surviving exact qty hitting zero.
    sandbox.bulkLists = [];
    const bl65 = sandbox.createBulkList("Kinda 65");
    bl65.parts = [{ part: "3001", name: "Brick 2 x 4", colour: "Black", qty: 2, kinda: 0, img: "" }];
    sandbox.saveBulkLists();
    const bp65 = bl65.parts[0];
    sandbox.changeBulkKinda(bl65, bp65, +1);
    sandbox.changeBulkKinda(bl65, bp65, +1);
    let brow65 = sandbox.buildBulkRow(bl65, bp65);
    check("kinda65: bulk badge", findAll65(brow65, "bulk-kinda-badge")[0].textContent, "2 kinda");
    check("kinda65: bulk ring", brow65.className.split(" ").includes("kinda-covered"), true);
    check("kinda65: bulk kinda button above plus", findAll65(brow65, "bulk-plus-stack")[0].children.map((c) => c.textContent), ["≈+", "+"]);
    sandbox.addScannedPart(bl65.id, "3001", "Brick 2 x 4", "Black");
    check("kinda65: exact scan auto-replaces bulk placeholder", [bp65.qty, bp65.kinda], [3, 1]);
    sandbox.acceptBulkKinda(bl65, bp65);
    check("kinda65: bulk accept converts into qty", [bp65.qty, bp65.kinda], [4, 0]);
    sandbox.changeBulkKinda(bl65, bp65, +1);
    sandbox.setScannedQty(bl65.id, "3001", "Black", 0);
    check("kinda65: placeholder-only bulk row kept", [bl65.parts.length, bp65.qty, bp65.kinda], [1, 0, 1]);
    sandbox.setKindaOn(false);
    brow65 = sandbox.buildBulkRow(bl65, bp65);
    check("kinda65: bulk off hides kinda UI", findAll65(brow65, "bulk-kinda-btn").length + findAll65(brow65, "bulk-kinda-badge").length, 0);
    check("kinda65: bulk off keeps data", bp65.kinda, 1);
    sandbox.setKindaOn(true);
    sandbox.bulkLists = prevBulkLists65;
    sandbox.saveBulkLists();
    // Missing column: kinda stays local, op drains, found sync works.
    sandbox.user = { id: "u-1", email: "josephvand@gmail.com" };
    const meta65 = sandbox.sets.find((s) => s.key === "8961-1");
    meta65.user_set_id = "us-8961-1";
    mockSb._kindaMissing = true;
    sandbox.kindaCloudAvailable = null;
    cloudPartsStore = new Map();
    cloudPartsStore.set("us-8961-1|" + lot65.id, { user_set_id: "us-8961-1", part_key: lot65.id, qty_remaining: 5, qty_needed: lot65.qty });
    setRem65(5); clearKinda65();
    sandbox.changeKinda(lot65, +1);
    await sleep(40);
    check("kinda65: missing column keeps local kinda", sandbox.rawKindaOfLot(lot65), 1);
    check("kinda65: missing column marked local-only", sandbox.kindaCloudAvailable, false);
    check("kinda65: missing column op drains", sandbox.outbox().length, 0);
    sandbox.changeRemaining(lot65, -1);
    await sleep(40);
    check("kinda65: found sync unaffected by missing column", cloudPartsStore.get("us-8961-1|" + lot65.id).qty_remaining, 4);
    check("kinda65: whole-set upload falls back without column", await sandbox.uploadAllParts("us-8961-1", "8961-1", sandbox.remainingBySet["8961-1"]), true);
    // Column present: kinda delta CAS, simultaneous taps both count.
    mockSb._kindaMissing = false;
    sandbox.kindaCloudAvailable = null;
    cloudPartsStore.set("us-8961-1|" + lot65.id, { user_set_id: "us-8961-1", part_key: lot65.id, qty_remaining: 4, qty_needed: lot65.qty, kinda_qty: 3 });
    setRem65(4);
    sandbox.kindaBySet["8961-1"] = { [lot65.id]: 2 };
    sandbox.saveKinda("8961-1");
    sandbox.changeKinda(lot65, +1);
    await sleep(40);
    check("kinda65: cloud kinda delta lands on remote value", cloudPartsStore.get("us-8961-1|" + lot65.id).kinda_qty, 4);
    check("kinda65: cloud kinda op drained", sandbox.outbox().length, 0);
    // Pull adopts cloud kinda; first read uploads pre-migration local.
    cloudPartsStore = null; // pull reads the fixture rows below
    sandbox.LS.set("bf:kindaCloudSeen:8961-1", true);
    sandbox.kindaBySet["8961-1"] = {};
    setPartsRows = [{ part_key: lot65.id, qty_remaining: 4, kinda_qty: 3 }];
    await sandbox.pullRemoteCounts(meta65);
    check("kinda65: pull adopts cloud kinda", sandbox.rawKindaOfLot(lot65), 3);
    sandbox.LS.remove("bf:kindaCloudSeen:8961-1");
    sandbox.kindaBySet["8961-1"] = { [lot65.id]: 4 };
    sandbox.saveKinda("8961-1");
    setPartsRows = [{ part_key: lot65.id, qty_remaining: 4, kinda_qty: 1 }];
    cloudPartsStore = new Map();
    cloudPartsStore.set("us-8961-1|" + lot65.id, { user_set_id: "us-8961-1", part_key: lot65.id, qty_remaining: 4, qty_needed: lot65.qty, kinda_qty: 1 });
    await sandbox.pullRemoteCounts(meta65);
    await sleep(40);
    check("kinda65: first read keeps higher local kinda", sandbox.rawKindaOfLot(lot65), 4);
    check("kinda65: first read uploads the difference", cloudPartsStore.get("us-8961-1|" + lot65.id).kinda_qty, 4);
    setPartsRows = [];
    cloudPartsStore = null;
    // Bulk cloud kinda delta + missing-column drain.
    sandbox.bulkLists = [];
    sandbox.LS.set("bf:bulkCloudIds", {});
    const blc65 = sandbox.createBulkList("Kinda cloud 65");
    await sleep(40);
    const blcCloud65 = sandbox.bulkCloudIds()[blc65.id];
    blc65.parts = [{ part: "3001", name: "Brick 2 x 4", colour: "Black", qty: 2, kinda: 1, img: "" }];
    sandbox.saveBulkLists();
    cloudBulkStore = new Map();
    cloudBulkStore.set(blcCloud65 + "|3001|Black", { list_id: blcCloud65, part: "3001", colour: "Black", qty: 2, kinda_qty: 1 });
    sandbox.kindaCloudAvailable = null;
    sandbox.changeBulkKinda(blc65, blc65.parts[0], +1);
    await sleep(40);
    check("kinda65: bulk cloud kinda delta lands", cloudBulkStore.get(blcCloud65 + "|3001|Black").kinda_qty, 2);
    mockSb._kindaMissing = true;
    sandbox.kindaCloudAvailable = null;
    sandbox.changeBulkKinda(blc65, blc65.parts[0], +1);
    await sleep(40);
    check("kinda65: bulk missing column keeps local + drains", [blc65.parts[0].kinda, sandbox.outbox().length], [3, 0]);
    sandbox.addScannedPart(blc65.id, "3001", "Brick 2 x 4", "Black");
    await sleep(40);
    check("kinda65: bulk found sync unaffected by missing column", cloudBulkStore.get(blcCloud65 + "|3001|Black").qty, 3);
    mockSb._kindaMissing = false;
    cloudBulkStore = null;
    sandbox.kindaCloudAvailable = null;
    sandbox.bulkLists = prevBulkLists65;
    sandbox.saveBulkLists();
    sandbox.LS.set("bf:bulkCloudIds", prevBulkIds65);
    sandbox.user = prevUser65;
    sandbox.LS.set("bf:outbox", []);
    setRem65(4); clearKinda65();
  }


  // --- v3.66 — kinda in build list, Instructions toggle label,
  // sidebar real/kinda dual percent.
  {
    const findAll66 = (root, cls, out) => {
      out = out || [];
      (root.children || []).forEach((c) => {
        if ((c.className || "").split(" ").includes(cls)) out.push(c);
        findAll66(c, cls, out);
      });
      return out;
    };
    sandbox.user = null;
    sandbox.setKindaOn(true);
    sandbox.setSelected(["8961-1"]);
    const inv66 = sandbox.getInventory("8961-1");
    const lot66 = { ...inv66.items.find((it) => it.id === "300126-3001-Black"), setKey: "8961-1" };
    if (!sandbox.remainingBySet["8961-1"]) sandbox.remainingBySet["8961-1"] = sandbox.loadCounts("8961-1");
    // Whole set found except this lot needing 4: found 426/430 = 99%.
    inv66.items.forEach((it) => { sandbox.remainingBySet["8961-1"][it.id] = 0; });
    sandbox.remainingBySet["8961-1"][lot66.id] = 4;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    check("pct66: no kinda single percent", sandbox.setPercent(sandbox.findSet("8961-1")), "99%");
    sandbox.openBuildPanel("8961-1", "Crystal Sweeper");
    check("build66: panel open button says Instructions", sandbox.buildToggleBtn.textContent, "Instructions");
    sandbox.setBuildPanelOpen(false);
    check("build66: panel closed button says Build list", sandbox.buildToggleBtn.textContent, "Build list");
    sandbox.setBuildPanelOpen(true);
    const row66 = () => [...sandbox.buildPanel.children].filter((c) => c.className.indexOf("build-row") === 0)
      .find((r) => findAll66(r, "build-row-need").some((n) => n.textContent === "Need 4"));
    let r66 = row66();
    check("build66: kinda button above plus", findAll66(r66, "build-plus-stack")[0].children.map((c) => c.textContent), ["≈+", "+"]);
    const kbtn66 = findAll66(r66, "build-kinda-btn")[0];
    kbtn66.listeners.click[0]();
    kbtn66.listeners.click[0]();
    check("build66: taps record placeholders", sandbox.rawKindaOfLot(lot66), 2);
    check("build66: need unchanged", sandbox.remOf(lot66), 4);
    r66 = row66();
    check("build66: badge fraction", findAll66(r66, "build-kinda-badge")[0].textContent, "2/4 kinda");
    check("pct66: dual percent with kinda", sandbox.setPercent(sandbox.findSet("8961-1")), "99% / 99%");
    // Long-press decrements.
    const kbtn66b = findAll66(r66, "build-kinda-btn")[0];
    kbtn66b.listeners.pointerdown[0]({ button: 0, clientX: 5, clientY: 5 });
    await sleep(560);
    check("build66: long-press decrements", sandbox.rawKindaOfLot(lot66), 1);
    kbtn66b.listeners.click[0]();
    check("build66: click after long-press swallowed", sandbox.rawKindaOfLot(lot66), 1);
    // Fill to covered, ring + badge, tap badge accepts.
    sandbox.changeKinda(lot66, +1, sandbox.renderBuildPanel);
    sandbox.changeKinda(lot66, +1, sandbox.renderBuildPanel);
    sandbox.changeKinda(lot66, +1, sandbox.renderBuildPanel);
    r66 = row66();
    check("build66: covered ring", r66.className.split(" ").includes("kinda-covered"), true);
    const badge66 = findAll66(r66, "build-kinda-badge")[0];
    check("build66: covered badge", badge66.textContent, "covered by kinda");
    badge66.listeners.click[0]();
    check("build66: accept asks first", sandbox.confirmModal.hidden, false);
    sandbox.confirmYesEl.listeners.click[0]();
    check("build66: accept converts to found", [sandbox.remOf(lot66), sandbox.rawKindaOfLot(lot66)], [0, 0]);
    check("pct66: complete reads 100%", sandbox.setPercent(sandbox.findSet("8961-1")), "100%");
    // Toggle off hides build kinda UI, data kept.
    sandbox.remainingBySet["8961-1"][lot66.id] = 4;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.changeKinda(lot66, +1, sandbox.renderBuildPanel);
    sandbox.setKindaOn(false);
    sandbox.renderBuildPanel();
    r66 = row66();
    check("build66: toggle off hides kinda button", findAll66(r66, "build-kinda-btn").length, 0);
    check("build66: toggle off hides badge", findAll66(r66, "build-kinda-badge").length, 0);
    check("build66: toggle off keeps data", sandbox.rawKindaOfLot(lot66), 1);
    check("pct66: toggle off single percent", sandbox.setPercent(sandbox.findSet("8961-1")), "99%");
    sandbox.setKindaOn(true);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    sandbox.setBuildPanelOpen(false);
    // Instructions resume (v3.66): saved spot captured before the
    // scroll reset, saves suppressed until restore lands.
    const instrSrc66 = fs.readFileSync(new URL("./instructions.js", import.meta.url), "utf8");
    check("instr66: position key per set", sandbox.instrPosKey("8961-1"), "bf:instrPos:8961-1");
    check("instr66: saved captured before scroll reset",
      instrSrc66.indexOf("savedPos = parseInt") < instrSrc66.indexOf("$('instrPages').scrollTop = 0"), true);
    check("instr66: save suppressed during open", instrSrc66.includes("if (!currentSet || suppressSave) return;"), true);
    check("instr66: restore uses captured spot", instrSrc66.includes("c.scrollTop = savedPos"), true);
    check("instr66: saves on pagehide", instrSrc66.includes("pagehide"), true);
  }


  // --- v3.67 — kinda sections: main, semi-covered, covered,
  // Find later last; active sort applies inside each section.
  {
    sandbox.user = null;
    sandbox.setKindaOn(true);
    sandbox.LS.set("bf:bottom", []);
    sandbox.statusFilter = "needed"; sandbox.colourFilter = "all"; sandbox.typeFilter = "all";
    const inv67 = sandbox.getInventory("8961-1");
    const big67 = inv67.items.filter((it) => it.qty >= 4).slice(0, 5);
    const [mainLot67, semiLot67, covLotA67, covLotB67, bottomLot67] = big67;
    inv67.items.forEach((it) => { sandbox.remainingBySet["8961-1"][it.id] = 0; });
    big67.forEach((it) => { sandbox.remainingBySet["8961-1"][it.id] = it.qty; });
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.kindaBySet["8961-1"] = {};
    sandbox.kindaBySet["8961-1"][semiLot67.id] = 1; // partial
    sandbox.kindaBySet["8961-1"][covLotA67.id] = covLotA67.qty; // covered
    sandbox.kindaBySet["8961-1"][covLotB67.id] = covLotB67.qty; // covered
    sandbox.saveKinda("8961-1");
    sandbox.setBottomed(sandbox.partKeyOf({ ...bottomLot67, setKey: "8961-1" }), true);
    const lot67 = (it) => ({ ...it, setKey: "8961-1" });
    check("sect67: section of plain lot", sandbox.kindaSectionFor(lot67(mainLot67)), "main");
    check("sect67: section of partial kinda", sandbox.kindaSectionFor(lot67(semiLot67)), "semi");
    check("sect67: section of covered kinda", sandbox.kindaSectionFor(lot67(covLotA67)), "covered");
    check("sect67: bottomed wins over kinda sections", sandbox.kindaSectionFor(lot67(bottomLot67)), "bottom");
    sandbox.viewSort = "needDesc";
    sandbox.setSelected(["8961-1"]);
    while (sandbox.totalPending()) sandbox.renderNextChunk();
    const view67 = $("setView");
    const banners67 = view67.children.filter((n) => /banner/.test(n.className || "")).map((n) => n.textContent);
    check("sect67: banner order", banners67, ["SEMI-COVERED BY KINDA", "COVERED BY KINDA", "FIND LATER"]);
    const grids67 = view67.children.filter((n) => n.className === "card-grid");
    check("sect67: four section grids", grids67.map((g) => g.dataset.section), ["main", "semi", "covered", "bottom"]);
    const keysIn67 = (g) => g.children.map((c) => c.dataset.key);
    check("sect67: main holds plain lot only", keysIn67(grids67[0]).some((k) => k.indexOf(mainLot67.id) >= 0), true);
    check("sect67: semi holds partial lot", keysIn67(grids67[1]).length, 1);
    check("sect67: covered holds both covered lots", keysIn67(grids67[2]).length, 2);
    // needDesc inside covered: bigger need first.
    const covNeeds67 = grids67[2].children.map((c) => sandbox.remOf(c._item));
    check("sect67: sort applies inside covered", covNeeds67, covNeeds67.slice().sort((a, b) => b - a));
    check("sect67: find later holds bottomed lot", keysIn67(grids67[3]).some((k) => k.indexOf(bottomLot67.id) >= 0), true);
    // Toggle off: no kinda sections, cards back in main, data kept.
    sandbox.setKindaOn(false);
    while (sandbox.totalPending()) sandbox.renderNextChunk();
    const gridsOff67 = $("setView").children.filter((n) => n.className === "card-grid");
    check("sect67: toggle off sections", gridsOff67.map((g) => g.dataset.section), ["main", "bottom"]);
    check("sect67: toggle off keeps kinda data", sandbox.rawKindaOfLot(lot67(covLotA67)), covLotA67.qty);
    sandbox.setKindaOn(true);
    sandbox.LS.set("bf:bottom", []);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    sandbox.viewSort = "volAsc";
    // Colour-filter audit (v3.67): pictured LEGO names map to the
    // display family, so any-colour lots match their colour filter.
    check("colour67: pictured Bright_Red is Red", sandbox.picturedColour({ id: "1-3001-Bright_Red" }), "Red");
    check("colour74: pictured Transparent_Blue is Trans-Blue, no fold", sandbox.familyOf({ id: "1-3001-Transparent_Blue", colour: "", any: true }), "Trans-Blue");
    check("colour67: pictured Medium_Stone_Grey is Light Grey", sandbox.familyOf({ id: "1-3001-Medium_Stone_Grey", colour: "", any: true }), "Light Grey");
    check("colour67: pictured Brick_Yellow is Tan", sandbox.familyOf({ id: "1-3001-Brick_Yellow", colour: "", any: true }), "Tan");
    check("colour67: exact Trans-Brown stays own family", sandbox.familyOf({ id: "1-3001-Transparent_Brown", colour: "Trans-Brown", any: false }), "Trans-Brown");
    sandbox.colourFilter = "Red"; sandbox.statusFilter = "needed"; sandbox.typeFilter = "all";
    check("colour67: Red filter matches any-colour pictured red",
      sandbox.cardMatches({ id: "1-3001-Bright_Red", colour: "", any: true, qty: 2, setKey: "8961-1", cat: "Bricks" }), true);
    sandbox.colourFilter = "all";
  }

  // --- v3.68 — build list row order within type > colour:
  // still looking, semi-covered, covered, done at bottom.
  {
    sandbox.user = null;
    sandbox.setKindaOn(true);
    const inv68 = sandbox.getInventory("8961-1");
    const byPart68 = (n) => inv68.items.find((it) => sandbox.partNumOf(it) === n);
    // Plates > Black group from Joseph's screenshot, original order:
    // 63868, 60470, 3020, 4032, 88072, 4162.
    inv68.items.forEach((it) => { sandbox.remainingBySet["8961-1"][it.id] = 0; });
    sandbox.remainingBySet["8961-1"][byPart68("3020").id] = 2;  // still looking
    sandbox.remainingBySet["8961-1"][byPart68("4162").id] = 2;  // semi (kinda 1)
    sandbox.remainingBySet["8961-1"][byPart68("88072").id] = 2; // covered (kinda 2)
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.kindaBySet["8961-1"] = {};
    sandbox.kindaBySet["8961-1"][byPart68("4162").id] = 1;
    sandbox.kindaBySet["8961-1"][byPart68("88072").id] = 2;
    sandbox.saveKinda("8961-1");
    const lot68 = (n) => ({ ...byPart68(n), setKey: "8961-1" });
    check("order68: rank still looking", sandbox.buildRowRank(lot68("3020")), 0);
    check("order68: rank semi-covered", sandbox.buildRowRank(lot68("4162")), 1);
    check("order68: rank covered", sandbox.buildRowRank(lot68("88072")), 2);
    check("order68: rank done", sandbox.buildRowRank(lot68("63868")), 3);
    sandbox.openBuildPanel("8961-1", "Crystal Sweeper");
    sandbox.buildTypeFilter = "Plates"; sandbox.buildColourFilter = "Black";
    sandbox.buildPanel.scrollTop = 123;
    sandbox.renderBuildPanel();
    const rowParts68 = () => [...sandbox.buildPanel.children]
      .filter((c) => c.className.indexOf("build-row") === 0)
      .map((r) => r.children.find((c) => c.className === "build-row-text").children[0].textContent.replace("Part ", ""));
    check("order68: still, semi, covered, done", rowParts68(),
      ["6141", "3020", "4162", "88072", "63868", "60470", "4032", "6087"]);
    check("order68: scroll spot kept on re-render", sandbox.buildPanel.scrollTop, 123);
    // Toggle off: covered/semi collapse into still-looking (original
    // order among Need>0), done still at bottom, kinda data kept.
    sandbox.setKindaOn(false);
    sandbox.renderBuildPanel();
    check("order68: toggle off order", rowParts68(),
      ["6141", "3020", "88072", "4162", "63868", "60470", "4032", "6087"]);
    check("order68: toggle off keeps kinda data", sandbox.rawKindaOfLot(lot68("88072")), 2);
    sandbox.setKindaOn(true);
    sandbox.buildTypeFilter = "all"; sandbox.buildColourFilter = "all";
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
  }

  // --- v3.69 — Crystal Sweeper cab plate: 3036 6x8 Dark Grey x1
  // added, 3035 4x8 x2 -> x1, total stays 430 (139 lots).
  {
    const inv69 = sandbox.getInventory("8961-1");
    const p35 = inv69.items.find((it) => sandbox.partNumOf(it) === "3035");
    const p36 = inv69.items.find((it) => sandbox.partNumOf(it) === "3036");
    check("plate69: 139 lots", inv69.items.length, 139);
    check("plate69: total still 430", inv69.items.reduce((a, it) => a + it.qty, 0), 430);
    check("plate69: 3035 now x1", p35 && p35.qty, 1);
    check("plate69: 3036 Dark Grey Plates 6x8 x1",
      p36 && [p36.qty, p36.colour, p36.cat, p36.dim], [1, "Dark Grey", "Plates", "6 \u00d7 8 studs"]);
    // Existing progress: saved 3035 remaining 2 clamps to new qty 1;
    // no saved 3036 key starts at Need 1. Kinda on 3035 survives.
    const saved69 = {}; inv69.items.forEach((it) => { saved69[it.id] = it.qty; });
    saved69[p35.id] = 2; delete saved69[p36.id];
    sandbox.LS.set("bf:counts:8961-1", saved69);
    const loaded69 = sandbox.loadCounts("8961-1");
    check("plate69: saved 3035 remaining clamps to 1", loaded69[p35.id], 1);
    check("plate69: new 3036 starts Need 1", loaded69[p36.id], 1);
    sandbox.remainingBySet["8961-1"] = loaded69;
    sandbox.saveCounts("8961-1", loaded69);
    sandbox.openBuildPanel("8961-1", "Crystal Sweeper");
    sandbox.buildTypeFilter = "Plates"; sandbox.buildColourFilter = "Dark Grey";
    sandbox.renderBuildPanel();
    const rows69 = [...sandbox.buildPanel.children]
      .filter((c) => c.className.indexOf("build-row") === 0)
      .map((r) => r.children.find((c) => c.className === "build-row-text").children[0].textContent + " " +
        r.children.find((c) => c.className === "build-row-need").textContent);
    check("plate69: build list Plates+Dark Grey shows 3036 Need 1",
      rows69.some((t) => t.indexOf("Part 3036") >= 0 && t.indexOf("Need 1") >= 0), true);
    sandbox.buildTypeFilter = "all"; sandbox.buildColourFilter = "all";
  }

  // --- v3.70 — sidebar pieces-left format; covered cards outline
  // only (no bubble), semi fraction stays, accept via \u2248+ tap.
  {
    const findAll70 = (root, cls, out) => {
      out = out || [];
      (root.children || []).forEach((c) => {
        if ((c.className || "").split(" ").includes(cls)) out.push(c);
        findAll70(c, cls, out);
      });
      return out;
    };
    sandbox.setKindaOn(true);
    sandbox.setSelected(["8961-1"]);
    // Sidebar: found/total + left, lots line unchanged in shape.
    const t70 = sandbox.totals();
    sandbox.renderProgress();
    check("side70: pieces left format", $("progressFound").textContent,
      t70.found + "/" + t70.total + "   " + (t70.total - t70.found) + " left");
    check("side70: lots line kept", $("progressLots").textContent,
      t70.done + " of " + t70.lots + " lots done");
    const inv70 = sandbox.getInventory("8961-1");
    const lot70 = { ...inv70.items.find((it) => it.id === "300126-3001-Black"), setKey: "8961-1" };
    if (!sandbox.remainingBySet["8961-1"]) sandbox.remainingBySet["8961-1"] = sandbox.loadCounts("8961-1");
    sandbox.remainingBySet["8961-1"][lot70.id] = 2;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    sandbox.changeKinda(lot70, +1);
    let card70 = sandbox.buildCard(lot70);
    check("card70: semi fraction bubble stays",
      findAll70(card70, "kinda-badge").map((b) => b.textContent), ["1/2 kinda"]);
    check("card70: semi has no outline", card70.className.split(" ").includes("kinda-covered"), false);
    sandbox.changeKinda(lot70, +1);
    card70 = sandbox.buildCard(lot70);
    check("card70: covered outline kept", card70.className.split(" ").includes("kinda-covered"), true);
    check("card70: covered bubble gone", findAll70(card70, "kinda-badge").length, 0);
    check("card70: covered hint names accept tap",
      sandbox.SECTION_BANNERS.covered[1].indexOf("Tap \u2248+") >= 0, true);
    // Accept via \u2248+ tap on the covered card.
    findAll70(card70, "kinda-btn")[0].listeners.click[0]();
    check("card70: accept asks first", sandbox.confirmModal.hidden, false);
    sandbox.confirmYesEl.listeners.click[0]();
    check("card70: accept converts to found", sandbox.remOf(lot70), 0);
    check("card70: accept clears kinda", sandbox.rawKindaOfLot(lot70), 0);
    // Build list keeps its covered badge (row has no section heading).
    sandbox.remainingBySet["8961-1"][lot70.id] = 2;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.changeKinda(lot70, +1); sandbox.changeKinda(lot70, +1);
    const row70 = sandbox.buildRow(lot70);
    check("card70: build list covered badge kept",
      findAll70(row70, "build-kinda-badge").map((b) => b.textContent), ["covered by kinda"]);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
  }

  // --- v3.71 — Find later obeys the status filter (Joseph's
  // screenshot: done blue crystal, green outline, showing under
  // Still needed). Colour/type bypass stays; done is green on
  // cards and build rows alike.
  {
    sandbox.user = null;
    sandbox.setKindaOn(true);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    const inv71 = sandbox.getInventory("8961-1");
    const crystal71 = inv71.items.find((it) => sandbox.partNumOf(it) === "30153");
    const lot71 = { ...crystal71, setKey: "8961-1" };
    sandbox.LS.set("bf:bottom", []);
    sandbox.setBottomed(sandbox.partKeyOf(lot71), true);
    inv71.items.forEach((it) => { sandbox.remainingBySet["8961-1"][it.id] = it.qty; });
    sandbox.remainingBySet["8961-1"][crystal71.id] = 0; // done, like the screenshot
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.colourFilter = "all"; sandbox.typeFilter = "all";
    const grids71 = () => $("setView").children.filter((n) => n.className === "card-grid");
    const inFindLater71 = () => grids71().some((g) => g.dataset.section === "bottom" &&
      g.children.some((c) => (c.dataset.key || "").indexOf(crystal71.id) >= 0));
    const drain71 = () => { while (sandbox.totalPending()) sandbox.renderNextChunk(); };

    sandbox.statusFilter = "needed";
    check("later71: done bottomed not visible under Still needed", sandbox.cardVisibleInView(lot71), false);
    sandbox.setSelected(["8961-1"]); drain71();
    check("later71: done crystal absent from Find later (Still needed)", inFindLater71(), false);
    check("later71: no Find later banner when its only piece is done",
      $("setView").children.filter((n) => n.className === "find-later-banner").length, 0);

    sandbox.statusFilter = "done";
    check("later71: done bottomed visible under Done", sandbox.cardVisibleInView(lot71), true);
    sandbox.setSelected(["8961-1"]); drain71();
    check("later71: done crystal in Find later (Done)", inFindLater71(), true);
    const doneCard71 = grids71().find((g) => g.dataset.section === "bottom").children[0];
    check("later71: done card carries green done class",
      doneCard71.className.split(" ").includes("done"), true);

    sandbox.statusFilter = "all";
    sandbox.setSelected(["8961-1"]); drain71();
    check("later71: done crystal in Find later (All)", inFindLater71(), true);

    // Still-needed bottomed piece: hidden under Done. Colour and
    // type filters apply to Find later exactly like the main list
    // (Joseph: press Lime Green, Find later shows only lime green).
    sandbox.remainingBySet["8961-1"][crystal71.id] = crystal71.qty;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.statusFilter = "done";
    check("later71: needed bottomed hidden under Done", sandbox.cardVisibleInView(lot71), false);
    sandbox.statusFilter = "needed"; sandbox.colourFilter = "Lime Green";
    check("later71: Lime Green filter hides non-lime Find later card", sandbox.cardVisibleInView(lot71), false);
    sandbox.setSelected(["8961-1"]); drain71();
    check("later71: crystal absent from Find later under Lime Green", inFindLater71(), false);
    check("later71: heading hidden when no Find later card matches",
      $("setView").children.filter((n) => n.className === "find-later-banner").length, 0);
    sandbox.colourFilter = sandbox.familyOf(lot71);
    check("later71: matching colour shows Find later card", sandbox.cardVisibleInView(lot71), true);
    sandbox.setSelected(["8961-1"]); drain71();
    check("later71: crystal back in Find later under its colour", inFindLater71(), true);
    sandbox.colourFilter = "all"; sandbox.typeFilter = "Plates";
    check("later71: type filter applies to Find later", sandbox.cardVisibleInView(lot71), false);
    sandbox.typeFilter = "all";
    check("later71: banner no longer claims filters bypassed",
      sandbox.SECTION_BANNERS.bottom[1].indexOf("no matter what") >= 0, false);

    // Done green is consistent: build-list Need 0 row is need-none.
    sandbox.remainingBySet["8961-1"][crystal71.id] = 0;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    check("later71: build row done class", sandbox.buildRow(lot71).className.split(" ").includes("need-none"), true);
    sandbox.LS.set("bf:bottom", []);
    sandbox.statusFilter = "needed";
    sandbox.setSelected(["8961-1"]);
  }


  // --- v3.72 — hold-to-Find-later audit fix + delayed section move.
  // Hold: 450ms beats Android's long-press race, contextmenu during
  // a hold fires it (deduped), pointerleave no longer cancels, 14px
  // movement threshold. Move delay: a tap that changes section
  // waits ~2s (reset per tap); counts update at once.
  {
    sandbox.user = null;
    sandbox.setKindaOn(true);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    sandbox.LS.set("bf:bottom", []);
    const inv72 = sandbox.getInventory("8961-1");
    inv72.items.forEach((it) => { sandbox.remainingBySet["8961-1"][it.id] = it.qty; });
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.statusFilter = "needed"; sandbox.colourFilter = "all"; sandbox.typeFilter = "all";
    check("hold72: long-press beats OS threshold", sandbox.LONG_PRESS_MS, 450);
    check("delay72: section move delay is 2s", sandbox.SECTION_MOVE_DELAY_MS, 2000);
    const css72 = fs.readFileSync("styles.css", "utf8");
    check("hold72: card kills selection/callout", css72.includes("-webkit-touch-callout: none") && css72.includes(".card.lp-arming"), true);
    check("hold72: photo cannot drag or eat the hold", css72.includes("-webkit-user-drag: none"), true);

    sandbox.setSelected(["8961-1"]);
    while (sandbox.totalPending()) sandbox.renderNextChunk();
    const grids72 = () => $("setView").children.filter((n) => n.className === "card-grid");
    const card72 = (id) => {
      for (const g of grids72()) {
        const c = g.children.find((n) => (n.dataset.key || "").indexOf(id) >= 0);
        if (c) return c;
      }
      return null;
    };
    // The stub document cannot query cards; teach it for this block
    // so updateOneCard's rendered-card path really runs.
    const origQS72 = doc.querySelector.bind(doc);
    doc.querySelector = (sel) => {
      const m = /data-key="([^"]+)"/.exec(sel || "");
      if (!m) return null;
      for (const g of grids72()) {
        const c = g.children.find((n) => n.dataset.key === m[1]);
        if (c) return c;
      }
      return null;
    };

    // Delayed move: kinda tap -> semi-covered, but the card stays
    // put for the delay; a second tap resets the timer.
    sandbox.SECTION_MOVE_DELAY_MS = 140;
    const lot72 = { ...inv72.items.find((it) => sandbox.partNumOf(it) === "54200"), setKey: "8961-1" };
    const semiCard72 = card72(lot72.id);
    check("delay72: card starts in main", semiCard72.dataset.section, "main");
    sandbox.changeKinda(lot72, +1);
    check("delay72: kinda recorded at once", sandbox.rawKindaOfLot(lot72), 1);
    check("delay72: card has not jumped yet", semiCard72.dataset.section, "main");
    await sleep(80);
    sandbox.changeKinda(lot72, +1); // resets the 140ms timer
    await sleep(90); // 170ms since first tap, 90 since second
    check("delay72: second tap reset the timer", semiCard72.dataset.section, "main");
    await sleep(110);
    check("delay72: card lands in semi-covered", semiCard72.dataset.section, "semi");

    // Done under Still needed: hide is delayed too.
    const plate72 = { ...inv72.items.find((it) => sandbox.partNumOf(it) === "3036"), setKey: "8961-1" };
    const plateCard72 = card72(plate72.id);
    sandbox.changeRemaining(plate72, -1);
    check("delay72: done card still visible for a beat", plateCard72.style.display === "none", false);
    await sleep(200);
    check("delay72: done card hides after the delay", plateCard72.style.display, "none");
    sandbox.changeRemaining(plate72, +1);

    // Build list: row rank held for the delay, then it sinks.
    const brick72 = { ...inv72.items.find((it) => sandbox.partNumOf(it) === "3001"), setKey: "8961-1" };
    sandbox.remainingBySet["8961-1"][brick72.id] = 1;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.openBuildPanel("8961-1", "Crystal Sweeper");
    const rowIdx72 = () => sandbox.buildPanel.children
      .filter((n) => (n.className || "").split(" ").includes("build-row"))
      .findIndex((r) => JSON.stringify(r.children.map((c) => c.textContent || "")).indexOf("Part 3001") >= 0 ||
        r.children.some((c) => (c.children || []).some((x) => (x.textContent || "").indexOf("Part 3001") >= 0)));
    const idxBefore72 = rowIdx72();
    sandbox.buildStep(brick72, -1);
    check("delay72: build row done at once", sandbox.remOf(brick72), 0);
    check("delay72: build row has not sunk yet", rowIdx72(), idxBefore72);
    check("delay72: effective rank held", sandbox.effectiveBuildRank(brick72), 0);
    await sleep(220);
    check("delay72: build row sank after the delay", rowIdx72() > idxBefore72, true);
    check("delay72: effective rank released", sandbox.effectiveBuildRank(brick72), 3);
    sandbox.remainingBySet["8961-1"][brick72.id] = brick72.qty;
    sandbox.saveCounts("8961-1", sandbox.remainingBySet["8961-1"]);
    sandbox.SECTION_MOVE_DELAY_MS = 2000;

    // Hold: contextmenu (Android's long-press signal) fires the
    // confirm at once, and the timer does not fire it twice.
    sandbox.setSelected(["8961-1"]);
    while (sandbox.totalPending()) sandbox.renderNextChunk();
    const crystal72 = { ...inv72.items.find((it) => sandbox.partNumOf(it) === "30153"), setKey: "8961-1" };
    let holdCard72 = card72(crystal72.id);
    check("hold72: no pointerleave cancel listener", holdCard72.listeners.pointerleave, undefined);
    holdCard72.listeners.pointerdown[0]({ clientX: 10, clientY: 10, button: 0, target: holdCard72 });
    check("hold72: arming outline shows", holdCard72.className.split(" ").includes("lp-arming"), true);
    holdCard72.listeners.contextmenu[0]({ preventDefault() {} });
    check("hold72: contextmenu opens Bottom? confirm", sandbox.confirmModal.hidden, false);
    check("hold72: confirm asks Bottom?", sandbox.confirmTitleEl.textContent, "Bottom?");
    await sleep(600);
    check("hold72: timer did not double-fire", sandbox.confirmModal.hidden, false);
    sandbox.confirmYesEl.listeners.click[0]();
    check("hold72: confirming bottoms the piece", sandbox.isBottomed(sandbox.partKeyOf(crystal72)), true);

    // Hold again in Find later brings it back; small drift (12px)
    // does not cancel the hold.
    while (sandbox.totalPending()) sandbox.renderNextChunk();
    holdCard72 = card72(crystal72.id);
    check("hold72: card is in Find later", holdCard72.dataset.section, "bottom");
    holdCard72.listeners.pointerdown[0]({ clientX: 10, clientY: 10, button: 0, target: holdCard72 });
    holdCard72.listeners.pointermove[0]({ clientX: 22, clientY: 10 });
    await sleep(600);
    check("hold72: hold again opens confirm", sandbox.confirmModal.hidden, false);
    check("hold72: confirm offers take-out", sandbox.confirmYesEl.textContent, "Take out of Find later");
    sandbox.confirmYesEl.listeners.click[0]();
    check("hold72: piece back out of Find later", sandbox.isBottomed(sandbox.partKeyOf(crystal72)), false);

    // A real drag (scroll) still cancels.
    while (sandbox.totalPending()) sandbox.renderNextChunk();
    holdCard72 = card72(crystal72.id);
    holdCard72.listeners.pointerdown[0]({ clientX: 10, clientY: 10, button: 0, target: holdCard72 });
    holdCard72.listeners.pointermove[0]({ clientX: 60, clientY: 10 });
    await sleep(600);
    check("hold72: scroll drag cancels hold", sandbox.confirmModal.hidden, true);
    check("hold72: arming outline cleared", holdCard72.className.split(" ").includes("lp-arming"), false);

    doc.querySelector = origQS72;
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    sandbox.LS.set("bf:bottom", []);
    sandbox.setSelected(["8961-1"]);
  }

  // --- v3.74 — photo/colour audit: trans lots label their real colour,
  // black photos get the gamma class.
  {
    check("photo74: Trans-Green labels Trans-Green not Lime Green",
      sandbox.displayColour({ id: "6514237-3062b-Transparent_Fluorescent_Green", colour: "Trans-Green", any: false }), "Trans-Green");
    check("photo74: Trans-Orange labels Trans-Orange",
      sandbox.displayColour({ id: "1-3001-Transparent_Bright_Orange", colour: "Trans-Orange", any: false }), "Trans-Orange");
    check("photo74: Lime Green still labels Lime Green",
      sandbox.displayColour({ id: "4212454-3062b-Bright_Yellowish_Green", colour: "Lime Green", any: false }), "Lime Green");
    sandbox.colourFilter = "Lime Green"; sandbox.statusFilter = "all"; sandbox.typeFilter = "all";
    check("photo74: Lime Green filter excludes Trans-Green lot",
      sandbox.cardMatches({ id: "6514237-3062b-Transparent_Fluorescent_Green", colour: "Trans-Green", any: false, qty: 2, setKey: "7645-1", cat: "Small pieces" }), false);
    sandbox.colourFilter = "all";
    check("photo74: black lot photo darkened", sandbox.photoClassFor("Black"), " black-photo");
    check("photo74: dark grey photo untouched", sandbox.photoClassFor("Dark Grey"), "");
    check("photo74: light grey photo untouched", sandbox.photoClassFor("Light Grey"), "");
  }

  // --- v3.75 — Just scan: no bulk list, popup exact/kinda/not-needed.
  {
    sandbox.scanState.lastColour = "Black";
    const listsBefore75 = sandbox.bulkLists.length;
    sandbox.handleIdentified(null, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,js1");
    check("just75: no list created", sandbox.bulkLists.length, listsBefore75);
    sandbox.scanDoneBtn.listeners.click[0]();
    check("just75: popup opens", sandbox.scanAssignModal.hidden, false);
    check("just75: no bulk row", sandbox.scanAssignList.children.some((b) => b.textContent === "Add to bulk list"), false);
    const exact75 = sandbox.scanAssignList.children.find((b) => b.children[0].textContent === "Crystal Sweeper");
    check("just75: exact set row offered", !!exact75, true);
    const before75 = JSON.parse(sandbox.localStorage.getItem("bf:counts:8961-1"))["300126-3001-Black"];
    exact75.children[1].children[1].listeners.click[0]();
    check("just75: credited to set inventory",
      JSON.parse(sandbox.localStorage.getItem("bf:counts:8961-1"))["300126-3001-Black"], before75 - 1);
    // Kinda: red 3001, Crystal Sweeper needs black.
    sandbox.handleIdentified(null, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,js2");
    sandbox.scanColourSel.value = "Red";
    sandbox.scanColourSel.listeners.change[0]({ target: sandbox.scanColourSel });
    sandbox.scanDoneBtn.listeners.click[0]();
    const kinda75 = sandbox.scanAssignList.children.find((b) => b.children[0] && b.children[0].textContent.startsWith("≈ Kinda for Crystal Sweeper"));
    check("just75: kinda row offered", !!kinda75, true);
    kinda75.children[1].children[1].listeners.click[0]();
    check("just75: kinda credited", sandbox.rawKindaOfLot({ setKey: "8961-1", id: "300126-3001-Black", qty: 16 }) >= 1, true);
    sandbox.kindaBySet["8961-1"] = {}; sandbox.saveKinda("8961-1");
    // Not needed anywhere.
    sandbox.handleIdentified(null, "99999", "Nope", 0.9, "data:image/jpeg;base64,js3");
    sandbox.scanDoneBtn.listeners.click[0]();
    check("just75: not-needed popup opens", sandbox.scanAssignModal.hidden, false);
    check("just75: not-needed message", sandbox.scanAssignNote.hidden, false);
    check("just75: not-needed text", sandbox.scanAssignNote.textContent.startsWith("Not needed"), true);
    sandbox.closeScanAssign();
  }

  // --- v3.76 — scan popup lists carry the scroll class.
  check("scroll76: assign list scrolls", sandbox.scanAssignList.className, "scan-assign-list");
  sandbox.openScanPicker();
  check("scroll76: picker list scrolls", sandbox.scanPickerList.className, "scan-picker-list");
  sandbox.hideScanPicker();

  // --- v3.78 — card-style rows: colour, minus places, plus undoes.
  {
    const head78 = sandbox.scanAssignModal.children[0].children[0];
    check("head78: back button top-left", head78.children[0].textContent, "← Back");
    check("head78: X button top-right", head78.children[2].textContent, "✕");
    sandbox.scanState.lastColour = "Black";
    sandbox.handleIdentified(null, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,js6");
    sandbox.setScanQty(4);
    sandbox.scanDoneBtn.listeners.click[0]();
    const find78 = () => sandbox.scanAssignList.children.find((b) => b.children[0] && b.children[0].textContent === "Crystal Sweeper");
    let row78 = find78();
    check("row78: colour left of count", row78.children[1].children[0].textContent, "Black");
    const leftBefore78 = parseInt(row78.children[1].children[2].textContent, 10);
    const before78 = JSON.parse(sandbox.localStorage.getItem("bf:counts:8961-1"))["300126-3001-Black"];
    row78.children[1].children[1].listeners.click[0](); // minus: place 1
    row78 = find78();
    check("row78: minus places one, left drops",
      parseInt(row78.children[1].children[2].textContent, 10), leftBefore78 - 1);
    check("row78: credited", JSON.parse(sandbox.localStorage.getItem("bf:counts:8961-1"))["300126-3001-Black"], before78 - 1);
    check("row78: popup stays open", sandbox.scanAssignModal.hidden, false);
    check("row78: pool 3 of 4", sandbox.scanAssignSub.textContent.includes("3 of 4 left to place"), true);
    row78.children[1].children[3].listeners.click[0](); // plus: undo
    check("row78: plus undoes", JSON.parse(sandbox.localStorage.getItem("bf:counts:8961-1"))["300126-3001-Black"], before78);
    check("row78: pool back to 4", sandbox.scanAssignSub.textContent.includes("4 of 4 left to place"), true);
    head78.children[0].listeners.click[0](); // Back -> scanner
    check("head78: Back closes popup", sandbox.scanAssignModal.hidden, true);
    check("head78: Back returns to scanner", sandbox.scanControlsEl.hidden, false);
    sandbox.handleIdentified(null, "3001", "Brick 2 x 4", 0.97, "data:image/jpeg;base64,js7");
    sandbox.scanDoneBtn.listeners.click[0]();
    head78.children[2].listeners.click[0](); // X -> main screen
    check("head78: X closes popup", sandbox.scanAssignModal.hidden, true);
    check("head78: X closes scanner", sandbox.scanOverlay.hidden, true);
  }

  // v3.94 — multi-set: three kinda sections kept, sets integrated
  // WITHIN each section (Joseph, Dec 18: v3.93 integrated but lost
  // covered-by-kinda; "three separate sections even though you're
  // integrating stuff"). Still needed / semi-covered / fully
  // covered, each one merged sorted list across selected sets —
  // sizes never restart within a section. Single-set unchanged;
  // Find later separate.
  {
    const kmap94 = {};
    sandbox.getInventory("8961-1").items.forEach((it, i) => { if (i % 2 === 0) kmap94[it.id] = it.qty; });
    sandbox.localStorage.setItem("bf:kinda:8961-1", JSON.stringify(kmap94));
    sandbox.kindaBySet = {};
    const drain94 = () => { let g = 0; while (sandbox.totalPending() > 0 && g++ < 60) sandbox.renderNextChunk(); };
    const cards94 = () => {
      const out = [];
      const walk = (el) => { (el.children || []).forEach((c) => { if (c._item) out.push(c); walk(c); }); };
      walk(doc.getElementById("setView"));
      return out;
    };
    for (const [sort94, type94] of [["volAsc","all"],["volAsc","Small pieces"],["volDesc","all"],["needDesc","all"],["groupAsc","Small pieces"]]) {
      sandbox.viewSort = sort94; sandbox.typeFilter = type94; sandbox.colourFilter = "all"; sandbox.statusFilter = "needed";
      sandbox.setSelected(["8961-1", "10294-1"]);
      drain94();
      const cards = cards94();
      const secs = [...new Set(cards.map((c) => c.dataset.section))];
      // Sections present and in page order main -> semi -> covered.
      const order94 = ["main", "semi", "covered"];
      check("sec94: multi-set " + sort94 + "/" + type94 + " sections in order",
        secs, order94.filter((x) => secs.includes(x)));
      if (type94 === "all") {
        check("sec94: multi-set " + sort94 + " all three sections present", secs, order94);
      }
      // Every card sits in the section its kinda state dictates.
      let misplaced94 = 0;
      cards.forEach((c) => { if (c.dataset.section !== sandbox.viewSectionFor(c._item)) misplaced94++; });
      check("sec94: multi-set " + sort94 + "/" + type94 + " no card in wrong section", misplaced94, 0);
      // Integration within each section: sizes monotonic, no restart.
      if (sort94 === "volAsc" || sort94 === "volDesc") {
        let inv = 0;
        for (const sec of order94) {
          const vols = cards.filter((c) => c.dataset.section === sec).map((c) => sandbox.cardVolume(c._item));
          for (let i = 1; i < vols.length; i++) { if (sort94 === "volAsc" ? vols[i] < vols[i-1] : vols[i] > vols[i-1]) inv++; }
        }
        check("sec94: multi-set " + sort94 + "/" + type94 + " sizes never restart within section", inv, 0);
      }
      // Semi/covered queues drained into their own sections, not main.
      check("sec94: multi-set " + sort94 + "/" + type94 + " queues drained",
        [sandbox.viewPending.length, sandbox.semiPending.length, sandbox.coveredPending.length], [0, 0, 0]);
    }
    // Covered section exists with its banner; covered cards carry no
    // badge (heading says it), semi cards keep the fraction badge.
    sandbox.viewSort = "volAsc"; sandbox.typeFilter = "all";
    sandbox.setSelected(["8961-1", "10294-1"]);
    drain94();
    const coveredCard94 = cards94().find((c) => c.dataset.section === "covered");
    check("sec94: covered card in covered section (multi-set)", !!coveredCard94, true);
    check("sec94: covered card has no badge, heading says it",
      !!(coveredCard94 && !coveredCard94.children.find((n) => n.className && n.className.includes("kinda-badge"))), true);
    const semiCard94 = cards94().find((c) => c.dataset.section === "semi");
    check("sec94: semi card in semi section with fraction badge",
      !!(semiCard94 && semiCard94.children.find((n) => n.className && n.className.includes("kinda-badge"))), true);
    // Single-set view keeps v3.67 kinda sections exactly. Seed one
    // partial kinda first (full-qty seed alone can only make covered).
    const partial94 = sandbox.getInventory("8961-1").items.find((it) => kmap94[it.id] && it.qty > 1);
    if (partial94) kmap94[partial94.id] = 1;
    sandbox.localStorage.setItem("bf:kinda:8961-1", JSON.stringify(kmap94));
    sandbox.kindaBySet = {};
    sandbox.setSelected(["8961-1"]);
    drain94();
    const singleSecs94 = [...new Set(cards94().map((c) => c.dataset.section))];
    check("sec94: single-set keeps covered section", singleSecs94.includes("covered"), true);
    check("sec94: single-set keeps semi section", singleSecs94.includes("semi"), true);
    // Find later still parks separately in multi-set, sections intact.
    const someCard94 = cards94().find((c) => c.dataset.section === "main") || cards94()[0];
    sandbox.setBottomed(sandbox.partKeyOf(someCard94._item), true);
    sandbox.setSelected(["8961-1", "10294-1"]);
    drain94();
    const multiSecs94 = [...new Set(cards94().map((c) => c.dataset.section))].sort();
    check("sec94: multi-set Find later separate, kinda sections intact",
      multiSecs94, ["bottom", "covered", "main", "semi"]);
    sandbox.setBottomed(sandbox.partKeyOf(someCard94._item), false);
    sandbox.typeFilter = "all"; sandbox.viewSort = "volAsc";
  }

  invokeHandler = null;

  console.log(failures === 0 ? "\nALL PASS" : "\n" + failures + " FAILURES");
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error("HARNESS ERROR", e); process.exit(2); });
