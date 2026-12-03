// ツールバーのアイコンを押したらChrome標準のサイドパネルで開く
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((e) => console.error(e));

// ---- サイドバーの「サイト」タブで、埋め込みを拒否するサイトも表示できるようにする ----
// 多くのサイトは X-Frame-Options / CSP frame-ancestors で他のページへの埋め込みを禁止していて、
// そのままだと「接続が拒否されました」になる。マイサイドバーを開いている場所に限りそのヘッダーを外す。
const REMOVE_HEADERS = {
  type: "modifyHeaders",
  responseHeaders: [
    { header: "x-frame-options", operation: "remove" },
    { header: "content-security-policy", operation: "remove" },
    { header: "content-security-policy-report-only", operation: "remove" },
  ],
};
const RULE_EXT = 1;   // マイサイドバーから直接読み込むとき
const RULE_PANEL = 2; // Chrome標準のサイドパネル（タブに属さない）
const RULE_TABS = 3;  // ページ内に出したサイドバーがあるタブ

async function getHostTabs() {
  const r = await chrome.storage.session.get("hostTabs");
  return r.hostTabs || [];
}
async function applyTabRule(tabIds) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_TABS],
    addRules: tabIds.length
      ? [{ id: RULE_TABS, priority: 1, action: REMOVE_HEADERS, condition: { resourceTypes: ["sub_frame"], tabIds } }]
      : [],
  });
}

async function setupFrameRules() {
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [RULE_EXT],
      addRules: [{
        id: RULE_EXT, priority: 1, action: REMOVE_HEADERS,
        condition: { resourceTypes: ["sub_frame"], initiatorDomains: [chrome.runtime.id] },
      }],
    });
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [RULE_PANEL],
      addRules: [{
        id: RULE_PANEL, priority: 1, action: REMOVE_HEADERS,
        condition: { resourceTypes: ["sub_frame"], tabIds: [chrome.tabs.TAB_ID_NONE] },
      }],
    });
    await applyTabRule(await getHostTabs());
  } catch (e) {
    console.error("frame rules", e);
  }
}
chrome.runtime.onInstalled.addListener(setupFrameRules);
chrome.runtime.onStartup.addListener(setupFrameRules);
setupFrameRules();

// sidepanel.js がページ内で開かれたら、そのタブを登録してから返事をする
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== "sidebarHost") return;
  const tabId = sender.tab?.id;
  (async () => {
    if (tabId != null && tabId >= 0) {
      const tabs = await getHostTabs();
      if (!tabs.includes(tabId)) {
        tabs.push(tabId);
        await chrome.storage.session.set({ hostTabs: tabs });
        await applyTabRule(tabs);
      }
    }
    sendResponse({ ok: true });
  })().catch((e) => { console.error(e); sendResponse({ ok: false }); });
  return true;
});

// タブを閉じたら登録を外す
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const tabs = await getHostTabs();
  if (!tabs.includes(tabId)) return;
  const next = tabs.filter((t) => t !== tabId);
  await chrome.storage.session.set({ hostTabs: next });
  await applyTabRule(next);
});

// ================= ほかのパソコンとの同期（chrome.storage.sync） =================
// 画面は chrome.storage.local を読み書きし、ここで sync と行き来させる。
// - リンク集: sync の "links" = { v: リンク配列, t: 変更時刻 }（新しいほうが勝つ）
// - メモ:     1枚ずつ圧縮して "n:<id>:<changed>:<番号>" に分割保存し、"notesIndex" = { id: { u: changed, c: 分割数 } }
//             削除は "notesTomb" = { id: 削除時刻 } で伝える
// sync は 1項目 8KB・合計 100KB まで。
const CHUNK = 7000;
const TOMB_KEEP = 60 * 24 * 60 * 60 * 1000;
const LEGACY_KEYS = ["memoHtml", "memo", "todos"];
const noteT = (n) => n.changed || n.updated || 0;

async function deflate(str) {
  const stream = new Blob([str]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
async function inflate(b64) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}
async function setSyncStatus(state, msg = "") {
  let bytes = 0;
  try { bytes = await chrome.storage.sync.getBytesInUse(null); } catch {}
  await chrome.storage.local.set({ syncStatus: { state, msg, at: Date.now(), bytes, quota: chrome.storage.sync.QUOTA_BYTES } });
}

// sync → local
async function pullSync() {
  const all = await chrome.storage.sync.get(null);
  const index = all.notesIndex || {}, tombs = all.notesTomb || {};
  const local = await chrome.storage.local.get(["notes", "links", "linksSyncT", "linksLocalT", ...LEGACY_KEYS]);
  const updates = {};
  if (all.links && all.links.t > Math.max(local.linksSyncT || 0, local.linksLocalT || 0)) {
    updates.links = all.links.v;
    updates.linksSyncT = all.links.t;
  }
  // まだ古い形式のメモが残っているときは、画面側で引き継ぎが終わってから取り込む
  const legacyPending = local.notes === undefined &&
    (local.memoHtml != null || local.memo || (Array.isArray(local.todos) && local.todos.length));
  if (!legacyPending) {
    const list = [...(local.notes || [])];
    let changed = false;
    for (const [id, e] of Object.entries(index)) {
      const i = list.findIndex((n) => n.id === id);
      if (i >= 0 && noteT(list[i]) >= e.u) continue;
      let s = "";
      for (let k = 0; k < e.c; k++) {
        const part = all[`n:${id}:${e.u.toString(36)}:${k}`];
        if (part == null) { s = null; break; } // 全部届くまで待つ
        s += part;
      }
      if (s == null) continue;
      try {
        const note = JSON.parse(await inflate(s));
        if (i >= 0) list[i] = note; else list.push(note);
        changed = true;
      } catch (e2) { console.warn("sync note", id, e2); }
    }
    for (const [id, t] of Object.entries(tombs)) {
      const i = list.findIndex((n) => n.id === id);
      if (i >= 0 && noteT(list[i]) <= t) { list.splice(i, 1); changed = true; }
    }
    if (changed) { updates.notes = list; updates.notesFromSync = Date.now(); }
  }
  if (Object.keys(updates).length) await chrome.storage.local.set(updates);
}

// local → sync
async function pushSync() {
  const all = await chrome.storage.sync.get(null);
  const index = { ...(all.notesIndex || {}) }, tombs = { ...(all.notesTomb || {}) };
  const local = await chrome.storage.local.get(["notes", "links", "linksSyncT", "linksLocalT", "notesTombLocal"]);
  const set = {}, remove = [];
  let indexChanged = false, tombChanged = false;

  if (local.links && local.linksLocalT && local.linksLocalT > (all.links?.t || 0)) {
    set.links = { v: local.links, t: local.linksLocalT };
  }
  const oldKeys = (id, keepU) => Object.keys(all).filter((k) => k.startsWith(`n:${id}:`) && (keepU == null || k.split(":")[2] !== keepU));
  for (const n of local.notes || []) {
    const t = noteT(n);
    if (index[n.id] && index[n.id].u >= t) continue;
    if (tombs[n.id] && tombs[n.id] >= t) continue;
    const data = await deflate(JSON.stringify(n));
    const u36 = t.toString(36);
    const c = Math.max(1, Math.ceil(data.length / CHUNK));
    for (let k = 0; k < c; k++) set[`n:${n.id}:${u36}:${k}`] = data.slice(k * CHUNK, (k + 1) * CHUNK);
    remove.push(...oldKeys(n.id, u36));
    index[n.id] = { u: t, c };
    indexChanged = true;
    if (tombs[n.id]) { delete tombs[n.id]; tombChanged = true; }
  }
  for (const [id, t] of Object.entries(local.notesTombLocal || {})) {
    if (index[id] && index[id].u > t) continue; // 削除のあとでほかのパソコンが書き換えた
    if (index[id]) { delete index[id]; indexChanged = true; remove.push(...oldKeys(id)); }
    if (!tombs[id] || tombs[id] < t) { tombs[id] = t; tombChanged = true; }
  }
  const now = Date.now();
  for (const [id, t] of Object.entries(tombs)) if (now - t > TOMB_KEEP) { delete tombs[id]; tombChanged = true; }
  if (indexChanged) set.notesIndex = index;
  if (tombChanged) set.notesTomb = tombs;

  if (Object.keys(set).length) await chrome.storage.sync.set(set);
  if (remove.length) await chrome.storage.sync.remove(remove);
  if (set.links) await chrome.storage.local.set({ linksSyncT: set.links.t });
}

let syncChain = Promise.resolve();
function runSync() {
  syncChain = syncChain.then(async () => {
    try {
      await pullSync();
      await pushSync();
      await setSyncStatus("ok");
    } catch (e) {
      const msg = String(e?.message || e);
      await setSyncStatus("error", /QUOTA/i.test(msg) ? "同期の容量（100KB）がいっぱいです。大きなメモを減らしてください。" : msg);
    }
  });
  return syncChain;
}
let syncTimer = null;
function scheduleSync(ms = 2000) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, ms);
}

// 消したメモを覚えておく（同期でほかのパソコンからも消すため）
let tombChain = Promise.resolve();
function recordTombs(oldList, newList) {
  tombChain = tombChain.then(async () => {
    const before = new Set((oldList || []).map((n) => n.id));
    const after = new Set((newList || []).map((n) => n.id));
    const { notesTombLocal = {} } = await chrome.storage.local.get("notesTombLocal");
    let changed = false;
    for (const id of before) if (!after.has(id)) { notesTombLocal[id] = Date.now(); changed = true; }
    for (const id of after) if (notesTombLocal[id]) { delete notesTombLocal[id]; changed = true; }
    const now = Date.now();
    for (const [id, t] of Object.entries(notesTombLocal)) if (now - t > TOMB_KEEP) { delete notesTombLocal[id]; changed = true; }
    if (changed) await chrome.storage.local.set({ notesTombLocal });
  });
  return tombChain;
}

chrome.storage.onChanged.addListener((c, area) => {
  if (area === "sync") { scheduleSync(500); return; }
  if (area !== "local") return;
  if (c.notesFromSync || c.linksSyncT) return; // 同期で受け取った変更
  let need = false;
  if (c.links) {
    need = true;
    if (!c.linksLocalT) chrome.storage.local.set({ linksLocalT: Date.now() });
  }
  if (c.notes) {
    need = true;
    recordTombs(c.notes.oldValue, c.notes.newValue);
  }
  if (need) scheduleSync();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== "syncNow") return;
  runSync().then(() => sendResponse({ ok: true }));
  return true;
});

// 以前のマイサイドバー（拡張機能の ID が違う）から持ってきたデータを一度だけ取り込む。
// migrate-data.json は公開しないファイルで、ある場合だけ読む。
async function importMigrationFile() {
  const { migratedFile } = await chrome.storage.local.get("migratedFile");
  if (migratedFile) return;
  let data = null;
  try {
    const r = await fetch(chrome.runtime.getURL("migrate-data.json"));
    if (r.ok) data = await r.json();
  } catch {}
  const add = { migratedFile: true };
  if (data) {
    const cur = await chrome.storage.local.get(null);
    for (const [k, v] of Object.entries(data)) if (!(k in cur)) add[k] = v;
    if (add.links) add.linksLocalT = Date.now();
  }
  await chrome.storage.local.set(add);
}

(async () => {
  try { await importMigrationFile(); } catch (e) { console.error(e); }
  runSync();
})();
