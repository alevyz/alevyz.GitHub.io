import { firebaseConfig, logoKey } from "./config.js?v=12";

// Change this list to add or remove stores. They always show alphabetically.
// Each store's web address is used to look up its logo.
const STORE_SITES = {
  "Berkeley Bowl": "berkeleybowl.com",
  "Safeway": "safeway.com",
  "Trader Joe's": "traderjoes.com",
  "Whole Foods": "wholefoodsmarket.com",
};
const STORES = Object.keys(STORE_SITES).sort();

const FIREBASE = "https://www.gstatic.com/firebasejs/13.5.1";
const $ = (id) => document.getElementById(id);

let items = [];        // every item, needed or not
let store = "All";     // the selected store tab
let db = null;         // where items are saved (this phone, or shared)
let loaded = false;

/* ---------- Saving: practice mode (this phone only) ---------- */

function localDatabase() {
  const KEY = "groceries-practice";
  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  };
  const write = (list) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      toast("This phone has no room for more photos. The change wasn't saved.");
      return;
    }
    receive(list);
  };
  return {
    start: () => receive(read()),
    newId: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    put: (id, data) => write([...read().filter((i) => i.id !== id), { id, ...data }]),
    update: (id, changes) => write(read().map((i) => (i.id === id ? { ...i, ...changes } : i))),
    remove: (id) => write(read().filter((i) => i.id !== id)),
  };
}

/* ---------- Saving: shared list (Firebase) ---------- */

async function startShared() {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(`${FIREBASE}/firebase-app.js`),
    import(`${FIREBASE}/firebase-auth.js`),
    import(`${FIREBASE}/firebase-firestore.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const session = auth.getAuth(app);
  // Keeps a copy on the phone, so the list still opens with no signal.
  const cloud = fs.initializeFirestore(app, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
  const list = fs.collection(cloud, "items");
  const failed = (error) => toast(explain(error));
  let stop = null;

  db = {
    newId: () => fs.doc(list).id,
    put: (id, data) => { fs.setDoc(fs.doc(list, id), data).catch(failed); },
    update: (id, changes) => { fs.updateDoc(fs.doc(list, id), changes).catch(failed); },
    remove: (id) => { fs.deleteDoc(fs.doc(list, id)).catch(failed); },
  };

  auth.onAuthStateChanged(session, (user) => {
    if (stop) { stop(); stop = null; }
    $("signin").hidden = Boolean(user);
    $("app").hidden = !user;
    $("signout").hidden = !user;
    if (!user) return;
    render();
    stop = fs.onSnapshot(list, (snapshot) => {
      notice("");
      receive(snapshot.docs.map((d) => ({ ...d.data(), id: d.id })));
    }, (error) => notice(explain(error)));
  });

  $("signin-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector("button");
    $("signin-error").textContent = "";
    button.disabled = true;
    try {
      await auth.signInWithEmailAndPassword(session, form.email.value.trim(), form.password.value);
      form.reset();
    } catch (error) {
      $("signin-error").textContent = explain(error);
    }
    button.disabled = false;
  });

  $("signout").addEventListener("click", async () => {
    if (!confirm("Sign out on this phone?")) return;
    if (stop) { stop(); stop = null; }
    await auth.signOut(session);
    // Remove the copy of the list kept on this phone.
    try { await fs.terminate(cloud); await fs.clearIndexedDbPersistence(cloud); } catch {}
    location.reload();
  });
}

function explain(error) {
  switch (error && error.code) {
    case "permission-denied":
      return "This account can't open the list. Check the user IDs in your Firebase rules.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Check both and try again.";
    case "auth/too-many-requests":
      return "Too many tries. Wait a few minutes, then sign in again.";
    case "auth/network-request-failed":
      return "No connection. Check your signal, then try again.";
    default:
      return `Something went wrong (${(error && error.code) || "unknown error"}). Try again.`;
  }
}

/* ---------- Showing the list ---------- */

function receive(list) {
  items = list.map((i) => ({
    id: i.id,
    name: String(i.name || "Unnamed item"),
    note: String(i.note || ""),
    qty: Math.max(1, Number(i.qty) || 1),
    stores: Array.isArray(i.stores) ? i.stores : [],
    needed: Boolean(i.needed),
    photo: typeof i.photo === "string" && i.photo.startsWith("data:image/") ? i.photo : "",
  }));
  loaded = true;
  render();
}

const atStore = (item, name) => name === "All" || !item.stores.length || item.stores.includes(name);
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function fillPhoto(box, name, photo) {
  box.replaceChildren();
  if (photo) {
    const img = element("img");
    img.src = photo;
    img.alt = "";
    box.append(img);
  } else {
    box.textContent = (name.trim()[0] || "?").toUpperCase();
    box.setAttribute("aria-hidden", "true");
  }
}

// Shows a store's logo, or its name if there's no logo to show.
const noLogo = new Set();
function storeLabel(name) {
  const site = STORE_SITES[name];
  if (!logoKey || !site || noLogo.has(name)) return element("span", "store-name", name);
  const img = element("img", "logo");
  img.alt = name;
  img.src = `https://img.logo.dev/${site}?token=${encodeURIComponent(logoKey)}&size=64&retina=true&format=webp&fallback=404`;
  img.onerror = () => {
    noLogo.add(name);
    img.replaceWith(element("span", "store-name", name));
  };
  return img;
}

function row(item) {
  const li = element("li");
  li.dataset.id = item.id;

  const open = element("button", "open");
  open.type = "button";
  open.dataset.key = "open";
  open.setAttribute("aria-label", `Edit ${item.name}`);
  const photo = element("span", "photo");
  fillPhoto(photo, item.name, item.photo);
  const words = element("span", "words");
  words.append(element("span", "name", item.name));
  if (item.note) words.append(element("span", "detail", item.note));
  if (item.needed && store === "All" && item.stores.length) {
    const where = element("span", "detail where");
    where.append(...[...item.stores].sort().map(storeLabel));
    words.append(where);
  }
  open.append(photo, words);
  open.onclick = () => openEditor(item);

  const controls = element("div", "controls");
  const toggle = element("button", "toggle", item.needed ? "Got it" : "Need it");
  toggle.dataset.key = "toggle";
  toggle.setAttribute("aria-label", `${item.needed ? "Got it" : "Need it"}: ${item.name}`);
  toggle.onclick = () => {
    db.update(item.id, { needed: !item.needed });
    toast(`${item.name} moved to ${item.needed ? "not needed" : "needed"}`,
      () => db.update(item.id, { needed: item.needed }));
  };
  controls.append(toggle);

  if (item.needed) {
    const stepper = element("div", "stepper");
    const less = element("button", "", "−");
    less.dataset.key = "less";
    less.setAttribute("aria-label", `One fewer ${item.name}`);
    less.disabled = item.qty <= 1;
    less.onclick = () => db.update(item.id, { qty: item.qty - 1 });
    const more = element("button", "", "+");
    more.dataset.key = "more";
    more.setAttribute("aria-label", `One more ${item.name}`);
    more.disabled = item.qty >= 99;
    more.onclick = () => db.update(item.id, { qty: item.qty + 1 });
    stepper.append(less, element("output", "", item.qty), more);
    controls.append(stepper);
  }
  li.append(open, controls);
  return li;
}

function render() {
  // Remember which button was focused, because the rows are rebuilt.
  const active = document.activeElement;
  const activeId = active && active.closest && active.closest("li")?.dataset.id;
  const activeKey = active && active.dataset ? active.dataset.key : null;

  if (!$("stores").children.length) {
    for (const name of ["All", ...STORES]) {
      const tab = element("button");
      tab.append(storeLabel(name));
      tab.type = "button";
      tab.dataset.store = name;
      tab.append(element("span", "count"));
      tab.onclick = () => { store = name; render(); window.scrollTo(0, 0); };
      $("stores").append(tab);
    }
  }
  for (const tab of $("stores").children) {
    const count = items.filter((i) => i.needed && atStore(i, tab.dataset.store)).length;
    tab.setAttribute("aria-pressed", String(tab.dataset.store === store));
    tab.querySelector(".count").textContent = count || "";
  }

  const search = $("add-name").value.trim().toLowerCase();
  const visible = items
    .filter((i) => atStore(i, store) && i.name.toLowerCase().includes(search))
    .sort((a, b) => a.name.localeCompare(b.name));
  const needed = visible.filter((i) => i.needed);
  const other = visible.filter((i) => !i.needed);

  $("needed").replaceChildren(...needed.map(row));
  $("other").replaceChildren(...other.map(row));
  $("needed-count").textContent = needed.length || "";
  $("other-section").hidden = !other.length;
  $("needed-empty").textContent = needed.length ? ""
    : !loaded ? "Loading your list…"
    : search && other.length ? "No needed items match. See below."
    : search ? "Not on your list yet. Tap Add to create it."
    : items.length ? "Nothing needed here."
    : "Type your first item above, then tap Add. Tap an item to give it a photo, note or store.";

  if (activeId && activeKey) {
    const again = [...document.querySelectorAll("li")].find((li) => li.dataset.id === activeId);
    again?.querySelector(`[data-key="${activeKey}"]`)?.focus({ preventScroll: true });
  }
}

function notice(text) {
  $("notice").textContent = text;
  $("notice").hidden = !text;
}

let toastTimer;
function toast(text, undo) {
  const box = $("toast");
  const button = box.querySelector("button");
  box.querySelector("span").textContent = text;
  button.hidden = !undo;
  button.onclick = () => { box.hidden = true; undo(); };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 6000);
}

/* ---------- Adding ---------- */

$("add-name").addEventListener("input", render);
$("add-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("add-name").value.trim();
  if (!name) { $("add-name").focus(); return; }
  $("add-name").value = "";
  const existing = items.find((i) => same(i.name, name));
  if (existing) {
    const changes = { needed: true };
    if (!atStore(existing, store)) changes.stores = [...existing.stores, store];
    db.update(existing.id, changes);
    toast(existing.needed ? `${existing.name} is already on the list` : `${existing.name} moved to needed`);
  } else {
    db.put(db.newId(), {
      name, note: "", qty: 1, stores: store === "All" ? [] : [store], needed: true, photo: "",
    });
  }
  render();
});

/* ---------- Editing ---------- */

let editing = null;
let editPhoto = "";

for (const name of STORES) {
  const label = element("label");
  const box = element("input");
  box.type = "checkbox";
  box.name = "stores";
  box.value = name;
  label.append(box, name);
  $("edit-stores").append(label);
}

function showEditPhoto() {
  fillPhoto($("edit-photo"), editing.name, editPhoto);
  $("photo-remove").hidden = !editPhoto;
}

function openEditor(item) {
  editing = item;
  editPhoto = item.photo;
  const form = $("edit-form");
  form.elements.name.value = item.name;
  form.elements.note.value = item.note;
  for (const box of form.querySelectorAll('[name="stores"]')) box.checked = item.stores.includes(box.value);
  $("edit-error").textContent = "";
  showEditPhoto();
  $("editor").showModal();
}

$("edit-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  const name = form.elements.name.value.trim();
  if (!name) { $("edit-error").textContent = "Give the item a name."; return; }
  db.update(editing.id, {
    name,
    note: form.elements.note.value.trim(),
    stores: [...form.querySelectorAll('[name="stores"]:checked')].map((box) => box.value),
    photo: editPhoto,
  });
  $("editor").close();
});
$("edit-cancel").onclick = () => $("editor").close();
$("edit-delete").onclick = () => {
  const { id, ...data } = items.find((i) => i.id === editing.id) || editing;
  db.remove(id);
  $("editor").close();
  toast(`${data.name} deleted`, () => db.put(id, data));
};
$("photo-remove").onclick = () => { editPhoto = ""; showEditPhoto(); };
$("photo-input").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const target = editing;
  $("edit-error").textContent = "";
  try {
    const photo = await shrink(file);
    if (editing !== target) return;
    editPhoto = photo;
    showEditPhoto();
  } catch {
    $("edit-error").textContent = "That photo couldn't be opened. Try a different one or a screenshot of it.";
  }
});

// Makes a small square copy, so photos load fast and use little space.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(360, side);
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
      0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.75);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Leaves room for the store buttons, however many rows they take.
new ResizeObserver(() => {
  document.documentElement.style.setProperty("--bar", `${$("stores").offsetHeight}px`);
}).observe($("stores"));

/* ---------- Light and dark ---------- */

// The choice isn't saved on purpose: the app always starts in light mode.
function setDark(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("theme").setAttribute("aria-pressed", String(dark));
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0d1a31" : "#fdf6ec";
}
$("theme").onclick = () => setDark(document.documentElement.dataset.theme !== "dark");
// Also start light when the browser brings back a page it kept in memory.
window.addEventListener("pageshow", (event) => { if (event.persisted) setDark(false); });

/* ---------- Start ---------- */

if (firebaseConfig) {
  startShared().catch(() => {
    $("app").hidden = false;
    loaded = true;
    render();
    $("add-form").hidden = true;
    $("needed-empty").textContent = "";
    notice("The shared list couldn't load. Check your connection, then reload the page.");
  });
} else {
  db = localDatabase();
  $("app").hidden = false;
  notice("Practice mode: this list is saved only on this phone and isn't shared yet.");
  db.start();
}
