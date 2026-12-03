// ---- 保存（拡張機能では chrome.storage、普通のページで開いたときは localStorage） ----
const hasChrome = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
const store = {
  async get(key, fallback) {
    try {
      if (hasChrome) {
        const r = await chrome.storage.local.get(key);
        return r[key] ?? fallback;
      }
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  async set(key, value) {
    try {
      if (hasChrome) await chrome.storage.local.set({ [key]: value });
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { console.error(e); }
  },
};

function openUrl(url) {
  if (typeof chrome !== "undefined" && chrome.tabs) chrome.tabs.create({ url, active: false });
  else window.open(url, "_blank");
}
function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) e.append(c);
  return e;
}
function normalizeUrl(u) {
  u = u.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u;
  return u;
}
function hostOf(u) { try { return new URL(u).hostname; } catch { return u; } }

// ---- タブ切り替え ----
const tabs = document.querySelectorAll(".tab");
function showView(name) {
  if (!document.getElementById(name)?.classList.contains("view")) name = "links";
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === name));
  store.set("lastView", name);
}
tabs.forEach((t) => t.addEventListener("click", () => showView(t.dataset.view)));

// ---- ドラッグで並べ替え ----
function makeSortable(li, list, index, save) {
  li.draggable = true;
  li.addEventListener("dragstart", (e) => {
    li.classList.add("dragging");
    e.dataTransfer.setData("text/plain", String(index));
  });
  li.addEventListener("dragend", () => li.classList.remove("dragging"));
  li.addEventListener("dragover", (e) => e.preventDefault());
  li.addEventListener("drop", (e) => {
    e.preventDefault();
    const from = Number(e.dataTransfer.getData("text/plain"));
    if (Number.isNaN(from) || from === index) return;
    const [item] = list.splice(from, 1);
    list.splice(index, 0, item);
    save();
  });
}

// ================= リンク集 =================
const DEFAULT_LINKS = [
  { name: "GitHub (Lumiere2110)", url: "https://github.com/Lumiere2110" },
  { name: "Lumiere Mods（配布サイト）", url: "https://lumiere2110.github.io/mod-site/" },
  { name: "一問一答クイズ", url: "https://lumiere2110.github.io/ichimon-ittou-quiz/" },
  { name: "Remember（用語クイズ）", url: "https://lumiere2110.github.io/remember/" },
  { name: "カレンダー", url: "https://lumiere2110.github.io/calendar/" },
  { name: "CurseForge", url: "https://www.curseforge.com/minecraft" },
  { name: "NeoForge", url: "https://neoforged.net/" },
];
let links = [];
const linkList = document.getElementById("linkList");

async function saveLinks() { await store.set("links", links); renderLinks(); }
function renderLinks() {
  linkList.replaceChildren();
  if (!links.length) {
    linkList.append(el("li", { className: "empty", textContent: "リンクがありません。下から追加できます。" }));
    return;
  }
  links.forEach((l, i) => {
    const icon = el("img", { src: `https://www.google.com/s2/favicons?sz=32&domain=${encodeURIComponent(hostOf(l.url))}`, alt: "" });
    icon.onerror = () => (icon.style.visibility = "hidden");
    const a = el("a", { href: l.url, textContent: l.name || hostOf(l.url), title: "サイドバーで開く\n" + l.url });
    a.addEventListener("click", (e) => { e.preventDefault(); openInSidebar(l.url); });
    const main = el("span", { className: "main" }, a, el("span", { className: "sub", textContent: hostOf(l.url) }));
    const pop = el("button", { className: "icon-btn", textContent: "↗", title: "新しいタブで開く" });
    pop.addEventListener("click", () => openUrl(l.url));
    const del = el("button", { className: "icon-btn", textContent: "✕", title: "削除" });
    del.addEventListener("click", () => { links.splice(i, 1); saveLinks(); });
    const li = el("li", {}, el("span", { className: "handle", textContent: "⋮⋮", title: "ドラッグで並べ替え" }), icon, main, pop, del);
    makeSortable(li, links, i, saveLinks);
    linkList.append(li);
  });
}

document.getElementById("linkForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const nameEl = document.getElementById("linkName");
  const urlEl = document.getElementById("linkUrl");
  const url = normalizeUrl(urlEl.value);
  if (!urlEl.value.trim()) return;
  links.push({ name: nameEl.value.trim() || hostOf(url), url });
  nameEl.value = ""; urlEl.value = "";
  saveLinks();
});

document.getElementById("addCurrent").addEventListener("click", async () => {
  if (typeof chrome === "undefined" || !chrome.tabs) { alert("拡張機能として開いたときに使えます。"); return; }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || !tab.url || !/^https?:/.test(tab.url)) { alert("このページは追加できません。"); return; }
  if (links.some((l) => l.url === tab.url)) { alert("すでに追加されています。"); return; }
  links.push({ name: tab.title || hostOf(tab.url), url: tab.url });
  saveLinks();
});

// ================= サイドバー内ブラウザ =================
// ページ内に出したサイドバーのとき、タブを background に登録してからサイトを読み込む
const hostReady = new Promise((resolve) => {
  try {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return resolve();
    chrome.runtime.sendMessage({ type: "sidebarHost" }, () => { void chrome.runtime.lastError; resolve(); });
    setTimeout(resolve, 1500);
  } catch { resolve(); }
});
async function loadFrame(url) {
  await hostReady;
  webFrame.src = url;
}
const webFrame = document.getElementById("webFrame");
const webUrl = document.getElementById("webUrl");
let webCurrent = "";
// 検索サイト（%s が検索ワードに置き換わる）
const ENGINES = [
  { id: "google", name: "🔎 Google", url: "https://www.google.com/search?igu=1&q=%s" },
  { id: "youtube", name: "▶️ YouTube", url: "https://www.youtube.com/results?search_query=%s" },
  { id: "wikipedia", name: "📚 Wikipedia", url: "https://ja.wikipedia.org/w/index.php?search=%s" },
  { id: "bing", name: "🅱️ Bing", url: "https://www.bing.com/search?q=%s" },
  { id: "duckduckgo", name: "🦆 DuckDuckGo", url: "https://duckduckgo.com/?q=%s" },
  { id: "github", name: "🐙 GitHub", url: "https://github.com/search?q=%s" },
  { id: "curseforge", name: "🔥 CurseForge", url: "https://www.curseforge.com/minecraft/search?search=%s" },
  { id: "mcwiki", name: "⛏️ Minecraft Wiki", url: "https://ja.minecraft.wiki/?search=%s" },
];
const webEngine = document.getElementById("webEngine");
for (const e of ENGINES) webEngine.append(el("option", { value: e.id, textContent: e.name }));
webEngine.addEventListener("change", () => {
  store.set("webEngine", webEngine.value);
  if (webUrl.value.trim() && !looksLikeUrl(webUrl.value) ) openInSidebar(webUrl.value);
  else webUrl.focus();
});
function looksLikeUrl(v) {
  v = v.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) || /^[^\s]+\.[a-z]{2,}(\/\S*)?$/i.test(v);
}
function toUrl(v) {
  v = v.trim();
  if (!v) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return v;
  if (looksLikeUrl(v)) return "https://" + v;
  const engine = ENGINES.find((e) => e.id === webEngine.value) || ENGINES[0];
  return engine.url.replace("%s", encodeURIComponent(v));
}
function openInSidebar(input) {
  const url = toUrl(input);
  if (!url) return;
  webCurrent = url;
  // 検索したときは検索ワードを入力欄に残す
  webUrl.value = looksLikeUrl(input) ? url : input.trim();
  loadFrame(url);
  store.set("lastWebUrl", url);
  showView("web");
}
document.getElementById("webBar").addEventListener("submit", (e) => { e.preventDefault(); openInSidebar(webUrl.value); });
document.getElementById("webBack").addEventListener("click", () => history.back());
document.getElementById("webReload").addEventListener("click", () => {
  if (!webCurrent) return;
  webFrame.removeAttribute("src");
  loadFrame(webCurrent);
});
document.getElementById("webPop").addEventListener("click", () => { if (webCurrent) openUrl(webCurrent); });


// ================= メモ帳 =================
// 複数のメモを持てる。1件 = { id, title, html, pinned, label, created, updated }
const $ = (id) => document.getElementById(id);
const LABELS = ["", "#ef4444", "#f59e0b", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7", "#ec4899"];
const TEXT_COLORS = ["", "#ef4444", "#f97316", "#ca8a04", "#16a34a", "#0891b2", "#2563eb", "#9333ea", "#db2777", "#6b7280"];
const MARK_COLORS = ["", "#fef08a", "#fed7aa", "#fecaca", "#bbf7d0", "#bae6fd", "#ddd6fe", "#fbcfe8", "#e5e7eb"];

let notes = [];
let currentId = null;
let memoSortMode = "updated";
const memoText = $("memoText");
const noteTitle = $("noteTitle");
const memoStatus = $("memoStatus");
const memoInfo = $("memoInfo");
const noteList = $("noteList");
const memoSearch = $("memoSearch");
const memoToolbar = $("memoToolbar");
const colorPop = $("colorPop");
const noteMenu = $("noteMenu");
const memoToast = $("memoToast");

function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function newNote(props = {}) {
  const now = Date.now();
  return { id: newId(), title: "", html: "", pinned: false, label: "", created: now, updated: now, changed: now, ...props };
}
function normalizeNote(n) {
  const updated = n.updated || n.created || Date.now();
  return {
    id: n.id || newId(), title: n.title || "", html: n.html || "", pinned: !!n.pinned,
    label: n.label || "", created: n.created || Date.now(), updated,
    changed: Math.max(n.changed || 0, updated), // ピン・色なども含めた最後の変更（同期で使う）
  };
}
// 中身以外（ピン・色ラベル）を変えたとき
function touchNote(n) { n.changed = Date.now(); }
function currentNote() { return notes.find((n) => n.id === currentId) || null; }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// メモの HTML → 普通のテキスト（一覧・検索・コピー・保存用）
const BLOCKS = "div,p,li,h1,h2,h3,blockquote,pre,ul,ol";
function htmlToText(html) {
  const doc = new DOMParser().parseFromString(`<div id="r">${html}</div>`, "text/html");
  const root = doc.getElementById("r");
  root.querySelectorAll("ul.check > li").forEach((li) => li.prepend(li.classList.contains("done") ? "☑ " : "☐ "));
  root.querySelectorAll("ol").forEach((ol) => [...ol.children].forEach((li, i) => li.prepend(`${i + 1}. `)));
  root.querySelectorAll("ul:not(.check) > li").forEach((li) => li.prepend("・"));
  root.querySelectorAll("hr").forEach((h) => h.replaceWith(doc.createElement("div")));
  root.querySelectorAll("br").forEach((b) => {
    // ブロックの最後の <br> は空行を保つための飾りなので数えない
    const p = b.parentElement;
    b.replaceWith(p !== root && p.matches(BLOCKS) && !b.nextSibling ? "" : "\n");
  });
  root.querySelectorAll(BLOCKS).forEach((b) => { if (b.previousSibling) b.before("\n"); });
  return root.textContent.replace(/​/g, "").replace(/\n{3,}/g, "\n\n").trim();
}
function titleOf(n, text = htmlToText(n.html)) {
  return n.title.trim() || text.split("\n").find((l) => l.trim())?.trim().slice(0, 60) || "無題のメモ";
}
function fmtStamp(ms) {
  const d = new Date(ms), now = new Date();
  const hm = d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return "今日 " + hm;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "昨日 " + hm;
  const md = `${d.getMonth() + 1}/${d.getDate()}`;
  return (d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}/${md}`) + " " + hm;
}

// ---- 保存 ----
let saveTimer = null;
async function saveNotes() { await store.set("notes", notes); }
function markDirty() {
  memoStatus.textContent = "入力中…";
  updateBlank();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 400);
}
async function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const n = currentNote();
  if (!n) return;
  cleanupMemo();
  const html = memoText.innerHTML, title = noteTitle.value.trim();
  if (html !== n.html || title !== n.title) {
    n.html = html; n.title = title; n.updated = n.changed = Date.now();
    await saveNotes();
    memoStatus.textContent = "保存しました " + new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  } else if (memoStatus.textContent === "入力中…") memoStatus.textContent = "保存済み";
  updateInfo();
}
// 空になった装飾を片付ける（入力中は触らない）
function cleanupMemo() {
  if (document.activeElement === memoText) return;
  memoText.querySelectorAll("span").forEach((s) => {
    if (!s.textContent || s.textContent === "​") s.remove();
  });
}
function updateBlank() {
  memoText.classList.toggle("blank", !memoText.textContent.replace(/​/g, "") && !memoText.querySelector("hr,li"));
}
function updateInfo() {
  const n = currentNote();
  if (!n) return;
  const chars = htmlToText(memoText.innerHTML).replace(/\s/g, "").length;
  memoInfo.textContent = `${chars} 文字 · 作成 ${fmtStamp(n.created)}`;
}

// ---- 一覧 ----
function renderNoteList() {
  const q = memoSearch.value.trim().toLowerCase();
  let list = notes.map((n) => ({ n, text: htmlToText(n.html) }));
  if (q) list = list.filter(({ n, text }) => (n.title + "\n" + text).toLowerCase().includes(q));
  const cmp = {
    updated: (a, b) => b.n.updated - a.n.updated,
    created: (a, b) => b.n.created - a.n.created,
    title: (a, b) => titleOf(a.n, a.text).localeCompare(titleOf(b.n, b.text), "ja"),
  }[memoSortMode] || ((a, b) => b.n.updated - a.n.updated);
  list.sort((a, b) => (b.n.pinned - a.n.pinned) || cmp(a, b));

  $("memoCount").textContent = q ? `${list.length} / ${notes.length} 件` : `${notes.length} 件`;
  noteList.replaceChildren();
  if (!list.length) {
    noteList.append(el("li", { className: "empty", textContent: q ? "見つかりませんでした" : "メモがありません。「＋ 新規」で作れます。" }));
    return;
  }
  const hasPinned = list.some((x) => x.n.pinned), hasOther = list.some((x) => !x.n.pinned);
  let lastPinned = null;
  for (const { n, text } of list) {
    if (hasPinned && hasOther && n.pinned !== lastPinned) {
      noteList.append(el("li", { className: "notesec", textContent: n.pinned ? "📌 ピン留め" : "その他" }));
      lastPinned = n.pinned;
    }
    noteList.append(renderNoteCard(n, text, q));
  }
}
function highlighted(str, q) {
  const frag = document.createDocumentFragment();
  if (!q) { frag.append(str); return frag; }
  const low = str.toLowerCase();
  let i = 0, j;
  while ((j = low.indexOf(q, i)) >= 0) {
    frag.append(str.slice(i, j), el("mark", { textContent: str.slice(j, j + q.length) }));
    i = j + q.length;
  }
  frag.append(str.slice(i));
  return frag;
}
function renderNoteCard(n, text, q) {
  const title = titleOf(n, text);
  // 本文の抜き出し（タイトルを1行目から取ったときは2行目から）
  let body = n.title.trim() ? text : text.split("\n").slice(1).join("\n");
  body = body.replace(/\s+/g, " ").trim();
  const hit = q ? body.toLowerCase().indexOf(q) : -1;
  if (hit > 30) body = "…" + body.slice(hit - 20);
  const pin = el("button", { className: "npin" + (n.pinned ? " on" : ""), textContent: n.pinned ? "★" : "☆", title: n.pinned ? "ピン留めを外す" : "ピン留め" });
  pin.addEventListener("click", (e) => { e.stopPropagation(); n.pinned = !n.pinned; touchNote(n); saveNotes(); renderNoteList(); });
  const li = el("li", { className: "note", title: "クリックで開く" },
    el("div", { className: "ntitle" }, highlighted(title, q)),
    el("div", { className: "nsnip" }, highlighted(body.slice(0, 160) || "（本文なし）", q)),
    el("div", { className: "ndate", textContent: "更新 " + fmtStamp(n.updated) }),
    pin);
  if (n.label) li.style.setProperty("--label", n.label);
  li.addEventListener("click", () => openNote(n.id));
  return li;
}
memoSearch.addEventListener("input", renderNoteList);
$("memoSort").addEventListener("change", (e) => { memoSortMode = e.target.value; store.set("memoSort", memoSortMode); renderNoteList(); });

// ---- 開く・閉じる ----
function showEditor(on) {
  $("memoListView").hidden = on;
  $("memoEditView").hidden = !on;
  closePopovers();
}
function fillEditor(n) {
  noteTitle.value = n.title;
  memoText.innerHTML = n.html;
  updatePin(n);
  updateBlank();
  updateInfo();
  updateMemoTools();
}
function updatePin(n) {
  const b = $("notePin");
  b.textContent = n.pinned ? "★" : "☆";
  b.classList.toggle("on", n.pinned);
}
async function openNote(id, focus = true) {
  if (currentId && currentId !== id) await flushSave();
  const n = notes.find((x) => x.id === id);
  if (!n) return;
  currentId = id;
  store.set("currentNoteId", id);
  savedRange = null;
  fillEditor(n);
  memoStatus.textContent = "";
  showEditor(true);
  if (focus) {
    memoText.focus();
    const r = document.createRange();
    r.selectNodeContents(memoText);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }
}
async function closeNote() {
  await flushSave();
  const n = currentNote();
  // 何も書いていないメモは残さない
  if (n && !n.title.trim() && !htmlToText(n.html)) { notes = notes.filter((x) => x !== n); await saveNotes(); }
  currentId = null;
  store.set("currentNoteId", null);
  showEditor(false);
  renderNoteList();
}
async function createNote(props) {
  if (currentId) await flushSave();
  const n = newNote(props);
  notes.unshift(n);
  await saveNotes();
  await openNote(n.id);
  return n;
}
$("memoNew").addEventListener("click", () => createNote());
$("memoBack").addEventListener("click", closeNote);
$("notePin").addEventListener("click", () => {
  const n = currentNote();
  if (!n) return;
  n.pinned = !n.pinned;
  touchNote(n);
  updatePin(n);
  saveNotes();
});
noteTitle.addEventListener("input", markDirty);
noteTitle.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); memoText.focus(); } });

// ---- お知らせ（元に戻す付き） ----
let toastTimer;
function toast(msg, actionLabel, action) {
  memoToast.replaceChildren(el("span", { textContent: msg }));
  if (actionLabel) {
    const b = el("button", { textContent: actionLabel });
    b.addEventListener("click", () => { memoToast.hidden = true; action(); });
    memoToast.append(b);
  }
  memoToast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (memoToast.hidden = true), 6000);
}

// ---- その他メニュー ----
function closePopovers() { colorPop.hidden = true; noteMenu.hidden = true; $("syncMenu").hidden = true; }
$("noteMenuBtn").addEventListener("click", () => {
  const open = noteMenu.hidden;
  closePopovers();
  if (!open) return;
  const n = currentNote();
  const box = $("noteLabels");
  box.replaceChildren();
  for (const c of LABELS) {
    const s = el("button", { type: "button", className: "swatch" + (c ? "" : " none") + (n && n.label === c ? " sel" : ""), title: c ? "この色にする" : "色なし" });
    if (c) s.style.background = c;
    s.addEventListener("click", () => { if (n) { n.label = c; touchNote(n); saveNotes(); } closePopovers(); });
    box.append(s);
  }
  noteMenu.hidden = false;
});
noteMenu.addEventListener("click", async (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  closePopovers();
  await flushSave();
  const n = currentNote();
  if (!n) return;
  const text = htmlToText(n.html);
  const title = titleOf(n, text);
  if (act === "copy") {
    const full = n.title.trim() ? n.title.trim() + "\n\n" + text : text;
    try { await navigator.clipboard.writeText(full); toast("コピーしました"); }
    catch { toast("コピーできませんでした"); }
  } else if (act === "export") {
    const full = n.title.trim() ? n.title.trim() + "\n\n" + text : text;
    const a = el("a", {
      href: URL.createObjectURL(new Blob([full.replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" })),
      download: title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 50) + ".txt",
    });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } else if (act === "dup") {
    await createNote({ title: title + " のコピー", html: n.html, label: n.label });
    toast("複製しました");
  } else if (act === "del") {
    const idx = notes.indexOf(n);
    notes.splice(idx, 1);
    await saveNotes();
    currentId = null;
    store.set("currentNoteId", null);
    showEditor(false);
    renderNoteList();
    toast(`「${title.slice(0, 20)}」を削除しました`, "元に戻す", async () => {
      touchNote(n); // 同期の「削除」より新しくして、ほかのパソコンでも元に戻す
      notes.splice(Math.min(idx, notes.length), 0, n);
      await saveNotes();
      renderNoteList();
    });
  }
});
document.addEventListener("mousedown", (e) => {
  if (!e.target.closest(".popover, #noteMenuBtn, #memoColorBtn, #memoMarkBtn, #syncBtn")) closePopovers();
});

// ---- 書式ツールバー ----
let savedRange = null;
function inMemo(node) { return node && memoText.contains(node); }
function closestIn(node, sel) {
  if (node && node.nodeType === Node.TEXT_NODE) node = node.parentElement;
  const e = node?.closest?.(sel);
  return e && memoText.contains(e) && e !== memoText ? e : null;
}
function restoreSelection() {
  memoText.focus();
  if (savedRange && inMemo(savedRange.commonAncestorContainer)) {
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(savedRange);
  }
}
function captureRange() {
  const s = getSelection();
  if (s.rangeCount && inMemo(s.getRangeAt(0).commonAncestorContainer)) savedRange = s.getRangeAt(0).cloneRange();
}
function exec(cmd, val = null) {
  restoreSelection();
  document.execCommand(cmd, false, val);
  captureRange();
  updateToolbarState();
  markDirty();
}
document.execCommand("defaultParagraphSeparator", false, "div");
// ボタンを押しても文字の選択が外れないようにする
memoToolbar.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
colorPop.addEventListener("mousedown", (e) => e.preventDefault());
memoToolbar.querySelectorAll("[data-cmd]").forEach((b) => b.addEventListener("click", () => exec(b.dataset.cmd)));

const STATE_CMDS = ["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList"];
// カーソル位置のいちばん内側のノード（行末にカーソルがあるときも中身を見る）
function caretNode() {
  const s = getSelection();
  if (!s.rangeCount) return null;
  const r = s.getRangeAt(0);
  let n = r.startContainer;
  if (n.nodeType === Node.ELEMENT_NODE && n.childNodes.length) {
    n = r.startOffset > 0 ? n.childNodes[r.startOffset - 1] : n.childNodes[0];
    while (n.nodeType === Node.ELEMENT_NODE && n.lastChild) n = n.lastChild;
  }
  return n;
}
function updateToolbarState() {
  const node = caretNode();
  const inCheck = !!closestIn(node, "ul.check");
  const inDone = !!closestIn(node, "ul.check > li.done");
  for (const cmd of STATE_CMDS) {
    let on = false;
    try { on = document.queryCommandState(cmd); } catch {}
    if (cmd === "insertUnorderedList" && inCheck) on = false;
    if (cmd === "strikeThrough" && inDone) on = false;
    memoToolbar.querySelector(`[data-cmd="${cmd}"]`)?.classList.toggle("on", on);
  }
  $("memoCheck").classList.toggle("on", inCheck);
  let block = "";
  try { block = String(document.queryCommandValue("formatBlock") || "").toLowerCase(); } catch {}
  $("memoBlock").value = ["h1", "h2", "h3", "blockquote", "pre"].includes(block) ? block : "p";
}
$("memoBlock").addEventListener("change", (e) => {
  const v = e.target.value;
  exec("formatBlock", `<${v === "p" ? "div" : v}>`);
});

// チェックリスト
$("memoCheck").addEventListener("click", () => {
  restoreSelection();
  const ul = closestIn(caretNode(), "ul");
  if (ul && ul.classList.contains("check")) {
    document.execCommand("insertUnorderedList"); // リストをやめる
  } else {
    if (!ul) document.execCommand("insertUnorderedList");
    closestIn(caretNode(), "ul")?.classList.add("check");
  }
  captureRange();
  updateToolbarState();
  markDirty();
});
memoText.addEventListener("mousedown", (e) => {
  const li = e.target.closest?.("ul.check > li");
  if (li && inMemo(li) && e.clientX - li.getBoundingClientRect().left < 22) {
    e.preventDefault();
    li.classList.toggle("done");
    markDirty();
  }
});

// 色
function openColorPop(btn, colors, prop) {
  closePopovers();
  colorPop.replaceChildren();
  for (const c of colors) {
    const s = el("button", { type: "button", className: "swatch" + (c ? "" : " none"), title: c ? c : "色なし" });
    if (c) s.style.background = c;
    s.addEventListener("click", () => {
      colorPop.hidden = true;
      applyMemoStyle(prop, () => c);
      if (prop === "color") $("memoColorBar").style.background = c || "";
    });
    colorPop.append(s);
  }
  const memoRect = $("memo").getBoundingClientRect(), r = btn.getBoundingClientRect();
  colorPop.style.top = r.bottom - memoRect.top + 4 + "px";
  colorPop.style.left = Math.max(6, Math.min(r.left - memoRect.left, memoRect.width - 216)) + "px";
  colorPop.hidden = false;
}
$("memoColorBtn").addEventListener("click", (e) => openColorPop(e.currentTarget, TEXT_COLORS, "color"));
$("memoMarkBtn").addEventListener("click", (e) => openColorPop(e.currentTarget, MARK_COLORS, "backgroundColor"));

// ---- 文字ごとの大きさ・濃さ・色（span の style で付ける） ----
const memoWeight = $("memoWeight");
const memoSizeLabel = $("memoSizeLabel");
document.addEventListener("selectionchange", () => {
  const s = getSelection();
  if (!s.rangeCount || !inMemo(s.getRangeAt(0).commonAncestorContainer)) return;
  savedRange = s.getRangeAt(0).cloneRange();
  updateMemoTools();
  updateToolbarState();
});
function styleAt(range) {
  let n = range ? range.startContainer : memoText;
  if (n.nodeType === Node.TEXT_NODE) n = n.parentElement;
  if (!inMemo(n)) n = memoText;
  const cs = getComputedStyle(n);
  return { size: Math.round(parseFloat(cs.fontSize)), weight: Number(cs.fontWeight) };
}
function updateMemoTools() {
  const st = styleAt(savedRange);
  memoSizeLabel.textContent = st.size;
  const options = [...memoWeight.options].map((o) => Number(o.value));
  memoWeight.value = String(options.reduce((a, b) => (Math.abs(b - st.weight) < Math.abs(a - st.weight) ? b : a)));
}
// 選択範囲がちょうど1つの span の中身全体なら、その span を返す
function wholeSpan(range) {
  let n = range.commonAncestorContainer;
  if (n.nodeType === Node.TEXT_NODE) n = n.parentElement;
  while (n && n !== memoText && n.tagName === "SPAN") {
    if (range.toString() === n.textContent) {
      let outer = n;
      while (outer.parentElement !== memoText && outer.parentElement.tagName === "SPAN" &&
             outer.parentElement.textContent === outer.textContent) outer = outer.parentElement;
      return outer;
    }
    n = n.parentElement;
  }
  return null;
}
function clearInner(root, prop) {
  root.querySelectorAll("span").forEach((c) => {
    c.style[prop] = "";
    if (!c.getAttribute("style")) c.replaceWith(...c.childNodes);
  });
}
function applyMemoStyle(prop, valueFn) {
  const sel = getSelection();
  memoText.focus();
  let range = savedRange;
  if (!range || !inMemo(range.commonAncestorContainer)) {
    range = document.createRange();
    range.selectNodeContents(memoText);
    range.collapse(false);
  }
  const value = valueFn(styleAt(range));
  const span = document.createElement("span");
  span.style[prop] = value;
  const r = document.createRange();
  const ws = range.collapsed ? null : wholeSpan(range);
  if (range.collapsed) {
    // 何も選んでいないとき：これから入力する文字に適用
    span.textContent = "​";
    range.insertNode(span);
    r.setStart(span.firstChild, 1);
    r.collapse(true);
  } else if (ws) {
    // すでに装飾した文字をそのまま選んでいるときは、その装飾を書き換える
    ws.style[prop] = value;
    clearInner(ws, prop);
    r.selectNodeContents(ws);
  } else {
    // 選んだ文字に適用（中にある同じ種類の指定は外して上書き）
    const frag = range.extractContents();
    const tmp = document.createElement("div");
    tmp.append(frag);
    clearInner(tmp, prop);
    if (value) {
      span.append(...tmp.childNodes);
      range.insertNode(span);
      r.selectNodeContents(span);
    } else {
      const first = tmp.firstChild, last = tmp.lastChild;
      const f = document.createDocumentFragment();
      f.append(...tmp.childNodes);
      range.insertNode(f);
      if (first) { r.setStartBefore(first); r.setEndAfter(last); }
    }
  }
  sel.removeAllRanges();
  sel.addRange(r);
  savedRange = r.cloneRange();
  updateMemoTools();
  markDirty();
}
["memoSmaller", "memoBigger"].forEach((id) => $(id).addEventListener("mousedown", (e) => e.preventDefault()));
$("memoSmaller").addEventListener("click", () => applyMemoStyle("fontSize", (st) => Math.max(8, st.size - 2) + "px"));
$("memoBigger").addEventListener("click", () => applyMemoStyle("fontSize", (st) => Math.min(60, st.size + 2) + "px"));
memoWeight.addEventListener("change", () => applyMemoStyle("fontWeight", () => memoWeight.value));

// ---- 入力まわり ----
memoText.addEventListener("input", (e) => {
  // チェック済みの行で改行したとき、新しい行はチェックなしにする
  if (e.inputType === "insertParagraph") {
    const li = closestIn(caretNode(), "ul.check > li");
    if (li && !li.textContent.trim()) li.classList.remove("done");
  }
  markDirty();
});
// 貼り付けは文字だけ（よそのページの書式を持ち込まない）
memoText.addEventListener("paste", (e) => {
  const t = e.clipboardData?.getData("text/plain");
  if (t == null) return;
  e.preventDefault();
  document.execCommand("insertText", false, t);
});
memoText.addEventListener("keydown", (e) => {
  if (e.key === "Tab") {
    e.preventDefault();
    if (closestIn(caretNode(), "li")) exec(e.shiftKey ? "outdent" : "indent");
    else if (!e.shiftKey) document.execCommand("insertText", false, "\t");
  }
});
memoText.addEventListener("blur", () => { if (saveTimer) flushSave(); });
document.addEventListener("keydown", (e) => {
  if (!$("memo").classList.contains("active")) return;
  const editing = !$("memoEditView").hidden;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && editing) { e.preventDefault(); flushSave(); }
  else if (e.altKey && e.key.toLowerCase() === "n") { e.preventDefault(); createNote(); }
  else if (e.key === "Escape") {
    if (!colorPop.hidden || !noteMenu.hidden) closePopovers();
    else if (editing) closeNote();
  }
});
// パネルを閉じる前に保存
window.addEventListener("pagehide", () => { if (saveTimer) flushSave(); });

// ---- 同期の状態・バックアップ ----
let syncStatus = null;
function fmtKB(b) { return (b / 1024).toFixed(1) + " KB"; }
function renderSync() {
  const btn = $("syncBtn"), text = $("syncText"), detail = $("syncDetail");
  const s = syncStatus;
  btn.classList.toggle("err", s?.state === "error");
  if (!hasChrome) text.textContent = "同期（拡張機能のときだけ）";
  else if (!s) text.textContent = "同期";
  else if (s.state === "error") text.textContent = "⚠ 同期できません";
  else text.textContent = "同期済み " + fmtStamp(s.at);

  detail.replaceChildren();
  detail.append(
    "リンクとメモは、Chrome に同じ Google アカウントでログインして同期の「拡張機能」をオンにしていると、ほかのパソコンのマイサイドバーと自動で同期されます。");
  if (s?.state === "error") detail.append(el("div", { className: "err", textContent: "⚠ " + s.msg }));
  if (s?.quota) {
    const pct = Math.min(100, (s.bytes / s.quota) * 100);
    detail.append(
      el("div", {}, "同期の使用量 ", el("b", { textContent: `${fmtKB(s.bytes)} / ${fmtKB(s.quota)}` }), `（${pct.toFixed(0)}%）`),
      el("div", { className: "usage" + (pct > 90 ? " full" : "") }, Object.assign(el("i"), { style: `width:${pct}%` })));
  }
}
$("syncBtn").addEventListener("click", () => {
  const open = $("syncMenu").hidden;
  closePopovers();
  if (open) { renderSync(); $("syncMenu").hidden = false; }
});
$("syncMenu").addEventListener("click", async (e) => {
  const act = e.target.closest("[data-sync]")?.dataset.sync;
  if (!act) return;
  if (act === "now") {
    if (!hasChrome || !chrome.runtime?.sendMessage) { toast("拡張機能として開いたときに使えます"); return; }
    $("syncText").textContent = "同期中…";
    chrome.runtime.sendMessage({ type: "syncNow" }, () => {
      void chrome.runtime.lastError;
      toast(syncStatus?.state === "error" ? "同期できませんでした" : "同期しました");
    });
  } else if (act === "export") {
    closePopovers();
    if (currentId) await flushSave();
    const data = { app: "マイサイドバー", version: 1, exported: new Date().toISOString(), links, notes };
    const d = new Date();
    const name = `マイサイドバー-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
    const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } else if (act === "import") {
    $("syncFile").click();
  }
});
$("syncFile").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  closePopovers();
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast("読み込めないファイルです"); return; }
  if (!data || (!Array.isArray(data.notes) && !Array.isArray(data.links))) { toast("マイサイドバーのバックアップではありません"); return; }
  // メモは同じものなら新しいほうを残し、ないものは足す。リンクはないものだけ足す
  let addedNotes = 0, addedLinks = 0;
  for (const raw of data.notes || []) {
    const n = normalizeNote(raw);
    const i = notes.findIndex((x) => x.id === n.id);
    if (i < 0) { notes.push(n); addedNotes++; }
    else if (n.changed > notes[i].changed) { notes[i] = n; addedNotes++; }
  }
  for (const l of data.links || []) {
    if (l?.url && !links.some((x) => x.url === l.url)) { links.push({ name: l.name || hostOf(l.url), url: l.url }); addedLinks++; }
  }
  await saveNotes();
  if (addedLinks) await saveLinks();
  renderNoteList();
  toast(`メモ ${addedNotes} 件・リンク ${addedLinks} 件を読み込みました`);
});

// ---- 別のタブ・パネルで変更されたら反映する ----
function applyRemoteNotes(incoming) {
  incoming = (incoming || []).map(normalizeNote);
  const cur = currentNote();
  const editing = cur && (saveTimer || document.activeElement === memoText || document.activeElement === noteTitle);
  if (editing) {
    const i = incoming.findIndex((n) => n.id === cur.id);
    if (i >= 0) incoming[i] = { ...incoming[i], html: cur.html, title: cur.title, updated: Math.max(cur.updated, incoming[i].updated), changed: Math.max(cur.changed, incoming[i].changed) };
    else incoming.unshift(cur);
  }
  notes = incoming;
  if (currentId) {
    const n = currentNote();
    if (!n) { currentId = null; showEditor(false); }
    else if (!editing) {
      if (n.html !== memoText.innerHTML) memoText.innerHTML = n.html;
      if (n.title !== noteTitle.value) noteTitle.value = n.title;
      updateBlank();
      updateInfo();
    }
    if (n) updatePin(n);
  }
  renderNoteList();
}
if (hasChrome && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.links) { links = changes.links.newValue || []; renderLinks(); }
    if (changes.notes) applyRemoteNotes(changes.notes.newValue);
    if (changes.syncStatus) { syncStatus = changes.syncStatus.newValue; renderSync(); }
  });
}

// ---- 以前の形式（メモ1枚・ToDo）からの引き継ぎ ----
async function loadNotes() {
  let stored = await store.get("notes", null);
  if (stored != null) return stored.map(normalizeNote);
  stored = [];
  let memoHtml = await store.get("memoHtml", null);
  if (memoHtml == null) {
    const oldText = await store.get("memo", "");
    const oldStyle = await store.get("memoStyle", null);
    memoHtml = escapeHtml(oldText);
    if (oldText && oldStyle) {
      memoHtml = `<span style="font-size:${Number(oldStyle.size) || 14}px;font-weight:${Number(oldStyle.weight) || 400}">${memoHtml}</span>`;
    }
  }
  if (memoHtml && htmlToText(memoHtml)) stored.push(newNote({ title: "メモ", html: memoHtml }));
  // ToDo はなくなったので、残っていた項目をチェックリストのメモにする
  const oldTodos = await store.get("todos", []);
  if (Array.isArray(oldTodos) && oldTodos.length) {
    const lis = oldTodos.map((t) => {
      let s = escapeHtml(t.text || "");
      if (t.due) s += ` （期限 ${escapeHtml(t.due)}）`;
      if (t.note) s += ` — ${escapeHtml(t.note)}`;
      return `<li${t.done ? ' class="done"' : ""}>${s}</li>`;
    }).join("");
    stored.push(newNote({ title: "ToDo（引き継ぎ）", html: `<ul class="check">${lis}</ul>` }));
  }
  await store.set("notes", stored);
  return stored;
}

// 後から初期リンクに足したものを、保存済みのリンク集にも一度だけ追加する（削除したら再追加しない）
const NEW_DEFAULT_LINKS = [
  { key: "calendar", name: "カレンダー", url: "https://lumiere2110.github.io/calendar/" },
];
async function addNewDefaultLinks(list) {
  const added = await store.get("addedDefaultLinks", []);
  let changed = false;
  for (const d of NEW_DEFAULT_LINKS) {
    if (added.includes(d.key)) continue;
    added.push(d.key);
    if (!list.some((l) => l.url === d.url)) { list.push({ name: d.name, url: d.url }); changed = true; }
  }
  await store.set("addedDefaultLinks", added);
  if (changed) await store.set("links", list);
  return list;
}

// ---- 起動時に読み込み ----
(async () => {
  links = await store.get("links", DEFAULT_LINKS);
  links = await addNewDefaultLinks(links);
  renderLinks();
  notes = await loadNotes();
  memoSortMode = await store.get("memoSort", "updated");
  $("memoSort").value = memoSortMode;
  syncStatus = await store.get("syncStatus", null);
  renderSync();
  renderNoteList();
  const lastNote = await store.get("currentNoteId", null);
  if (lastNote && notes.some((n) => n.id === lastNote)) openNote(lastNote, false);
  webEngine.value = await store.get("webEngine", "google");
  if (!webEngine.value) webEngine.value = "google";
  const lastWeb = await store.get("lastWebUrl", "");
  if (lastWeb) { webCurrent = lastWeb; webUrl.value = lastWeb; loadFrame(lastWeb); }
  showView(await store.get("lastView", "links"));
})();
