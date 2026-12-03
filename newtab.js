// sidepanel.js と同じ初期リンク（まだ一度もサイドバーを開いていないとき用）
const DEFAULT_LINKS = [
  { name: "GitHub (Lumiere2110)", url: "https://github.com/Lumiere2110" },
  { name: "Lumiere Mods（配布サイト）", url: "https://lumiere2110.github.io/mod-site/" },
  { name: "一問一答クイズ", url: "https://lumiere2110.github.io/ichimon-ittou-quiz/" },
  { name: "Remember（用語クイズ）", url: "https://lumiere2110.github.io/remember/" },
  { name: "カレンダー", url: "https://lumiere2110.github.io/calendar/" },
  { name: "CurseForge", url: "https://www.curseforge.com/minecraft" },
  { name: "NeoForge", url: "https://neoforged.net/" },
];

// 時計
const clock = document.getElementById("clock");
const dateEl = document.getElementById("date");
function tick() {
  const d = new Date();
  clock.textContent = d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  dateEl.textContent = d.toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
}
tick();
setInterval(tick, 1000);

// 検索欄：URLっぽい入力ならそのまま開く
document.querySelector(".search").addEventListener("submit", (e) => {
  const v = document.getElementById("q").value.trim();
  if (!v) { e.preventDefault(); return; }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) || /^[^\s]+\.[a-z]{2,}(\/\S*)?$/i.test(v)) {
    e.preventDefault();
    location.href = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : "https://" + v;
  }
});

// サイドバーのリンク集をショートカットとして表示
const tiles = document.getElementById("tiles");
function hostOf(u) { try { return new URL(u).hostname; } catch { return u; } }
function renderTiles(links) {
  tiles.replaceChildren();
  for (const l of links || []) {
    const a = document.createElement("a");
    a.className = "tile";
    a.href = l.url;
    a.title = l.url;
    const ico = document.createElement("div");
    ico.className = "ico";
    const img = document.createElement("img");
    img.alt = "";
    img.src = `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(hostOf(l.url))}`;
    ico.append(img);
    const name = document.createElement("span");
    name.textContent = l.name || hostOf(l.url);
    a.append(ico, name);
    tiles.append(a);
  }
}
const hasStorage = typeof chrome !== "undefined" && chrome.storage?.local;
if (hasStorage) {
  chrome.storage.local.get(["links", "addedDefaultLinks"], (r) => {
    // sidepanel.js の NEW_DEFAULT_LINKS と同じ：保存済みのリンク集に一度だけ追加
    const list = r.links ?? DEFAULT_LINKS;
    const added = r.addedDefaultLinks ?? [];
    if (r.links && !added.includes("calendar")) {
      added.push("calendar");
      if (!list.some((l) => l.url === "https://lumiere2110.github.io/calendar/")) list.push({ name: "カレンダー", url: "https://lumiere2110.github.io/calendar/" });
      chrome.storage.local.set({ links: list, addedDefaultLinks: added });
    }
    renderTiles(list);
  });
  chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.links) renderTiles(c.links.newValue); });
} else {
  renderTiles(DEFAULT_LINKS);
}
