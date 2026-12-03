// ページの右端に「マイサイドバー」のボタンを常に表示し、押すと右からサイドバーを出す
(() => {
  if (window.top !== window || document.getElementById("my-sidebar-edge-host")) return;

  const MIN_W = 260;
  let width = 360;
  const host = document.createElement("div");
  host.id = "my-sidebar-edge-host";
  host.style.cssText = "all:initial;position:fixed;right:0;top:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .wrap {
        position: fixed; right: 0; top: 0; height: 100vh; width: var(--w, 360px); max-width: 95vw;
        box-shadow: -4px 0 18px rgba(0,0,0,.35); background: #1b1c1f;
        transform: translateX(105%); transition: transform .2s ease;
      }
      .wrap.open { transform: none; }
      .wrap.dragging { transition: none; }
      .wrap.dragging iframe { pointer-events: none; }
      iframe { width: 100%; height: 100%; border: 0; display: block; }
      .grip {
        position: absolute; left: -6px; top: 0; bottom: 0; width: 12px;
        cursor: ew-resize; z-index: 1;
      }
      .grip::after {
        content: ""; position: absolute; left: 5px; top: 50%; width: 2px; height: 40px;
        margin-top: -20px; border-radius: 2px; background: rgba(255,255,255,.25);
        transition: background .15s;
      }
      .grip:hover::after, .wrap.dragging .grip::after { background: #2563eb; height: 100%; top: 0; margin-top: 0; }
      button {
        position: fixed; right: 0; top: var(--y, 40%);
        width: 22px; height: 80px; padding: 0;
        border: 0; border-radius: 12px 0 0 12px;
        background: #2563eb; color: #fff; opacity: .9;
        cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.3);
        font: 600 15px/1 "Segoe UI","Yu Gothic UI",sans-serif;
        transition: width .15s, opacity .15s, right .2s ease;
        overflow: hidden; white-space: nowrap;
      }
      button:hover, button:focus-visible { width: 34px; opacity: 1; outline: none; }
      button.open { right: min(var(--w, 360px), 95vw); }
      .wrap.dragging ~ button { transition: none; }
    </style>
    <div class="wrap">
      <div class="grip" title="ドラッグで幅を変更（ダブルクリックで元の幅）"></div>
      <iframe title="マイサイドバー"></iframe>
    </div>
    <button title="マイサイドバーを開く／閉じる（上下にドラッグで移動）">☰</button>`;
  const wrap = root.querySelector(".wrap");
  const panel = root.querySelector("iframe");
  const grip = root.querySelector(".grip");
  const btn = root.querySelector("button");

  // サイドバーの幅だけページを左に寄せて、サイトに重ならないようにする
  const html = document.documentElement;
  const orig = { marginRight: html.style.marginRight, width: html.style.width, transition: html.style.transition };
  function pushPage() {
    if (isOpen) {
      const w = Math.min(width, window.innerWidth * 0.95);
      html.style.setProperty("margin-right", w + "px", "important");
      html.style.setProperty("width", "auto", "important");
    } else {
      html.style.marginRight = orig.marginRight;
      html.style.width = orig.width;
    }
  }

  function setWidth(w) {
    width = Math.round(Math.min(Math.max(w, MIN_W), window.innerWidth * 0.95));
    host.style.setProperty("--w", width + "px");
    wrap.style.setProperty("--w", width + "px");
    btn.style.setProperty("--w", width + "px");
    pushPage();
  }

  let isOpen = false;
  function setOpen(v) {
    isOpen = v;
    pushPage();
    if (v && !panel.src) panel.src = chrome.runtime.getURL("sidepanel.html");
    wrap.classList.toggle("open", v);
    btn.classList.toggle("open", v);
    btn.textContent = v ? "›" : "☰";
  }

  // 保存した位置と幅を読み込む（全ページ共通）
  chrome.storage.local.get(["edgeY", "panelWidth"], (r) => {
    if (r.edgeY) btn.style.setProperty("--y", r.edgeY);
    setWidth(r.panelWidth || width);
  });
  setWidth(width);

  // ---- 幅の変更（左端のつまみをドラッグ） ----
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    wrap.classList.add("dragging");
  });
  grip.addEventListener("pointermove", (e) => {
    if (!wrap.classList.contains("dragging")) return;
    setWidth(document.documentElement.clientWidth - e.clientX);
  });
  grip.addEventListener("pointerup", () => {
    if (!wrap.classList.contains("dragging")) return;
    wrap.classList.remove("dragging");
    try { chrome.storage.local.set({ panelWidth: width }); } catch {}
  });
  grip.addEventListener("dblclick", () => {
    setWidth(360);
    try { chrome.storage.local.set({ panelWidth: width }); } catch {}
  });

  // ---- ボタン（クリックで開閉、上下ドラッグで移動） ----
  let dragStartY = null, moved = false;
  btn.addEventListener("pointerdown", (e) => {
    dragStartY = e.clientY; moved = false; btn.setPointerCapture(e.pointerId);
  });
  btn.addEventListener("pointermove", (e) => {
    if (dragStartY == null) return;
    if (Math.abs(e.clientY - dragStartY) > 4) moved = true;
    if (moved) {
      const y = Math.min(Math.max(e.clientY - 40, 0), window.innerHeight - 80);
      btn.style.setProperty("--y", (y / window.innerHeight * 100).toFixed(1) + "%");
    }
  });
  btn.addEventListener("pointerup", () => {
    dragStartY = null;
    if (moved) {
      try { chrome.storage.local.set({ edgeY: btn.style.getPropertyValue("--y") }); } catch {}
    }
  });
  btn.addEventListener("click", (e) => {
    if (moved) { e.preventDefault(); moved = false; return; }
    try {
      chrome.runtime.getURL("");
      setOpen(!isOpen);
    } catch {
      alert("マイサイドバーが更新されました。このページを再読み込み（F5）してからもう一度押してください。");
    }
  });
  window.addEventListener("resize", pushPage);
  // Esc で閉じる
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen) setOpen(false); });

  // 別のタブで幅を変えたら合わせる
  try {
    chrome.storage.onChanged.addListener((c, area) => {
      if (area === "local" && c.panelWidth && !wrap.classList.contains("dragging")) setWidth(c.panelWidth.newValue);
    });
  } catch {}

  (document.body || document.documentElement).appendChild(host);
})();
