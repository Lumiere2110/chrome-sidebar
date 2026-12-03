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
