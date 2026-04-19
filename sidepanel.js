// ─── DOM refs ──────────────────────────────────────────────────────────────
const apiKeyInput    = document.getElementById("apiKeyInput");
const saveKeyBtn     = document.getElementById("saveKeyBtn");
const apiStatus      = document.getElementById("apiStatus");
const apiLabel       = document.getElementById("apiLabel");
const modelBadge     = document.getElementById("modelBadge");
const summarizeBtn   = document.getElementById("summarizeBtn");
const loading        = document.getElementById("loading");
const loadingText    = document.getElementById("loadingText");
const resultCard     = document.getElementById("resultCard");
const resultBadge    = document.getElementById("resultBadge");
const errorCard      = document.getElementById("errorCard");
const pageTitle      = document.getElementById("pageTitle");
const summaryLines   = document.getElementById("summaryLines");
const headerSub      = document.getElementById("headerSub");

// チャット用 DOM refs
const chatMessages      = document.getElementById("chatMessages");
const chatInput         = document.getElementById("chatInput");
const sendBtn           = document.getElementById("sendBtn");
const contextTitle      = document.getElementById("contextTitle");
const providerMiniBadge = document.getElementById("providerMiniBadge");
const reloadContextBtn  = document.getElementById("reloadContextBtn");
const clearChatBtn      = document.getElementById("clearChatBtn");

// ─── プロバイダー設定 ──────────────────────────────────────────────────────
const PROVIDERS = {
  claude: {
    label:          "🔑 Anthropic APIキー",
    placeholder:    "sk-ant-...",
    model:          "claude-haiku-4-5",
    storageKey:     "claudeApiKey",
    accent:         "#667eea",
    accentGradient: "linear-gradient(135deg, #667eea, #764ba2)",
    headerBg:       "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
    headerSub:      "Claude で要約 / チャット",
    badgeBg:        "linear-gradient(135deg, #667eea, #764ba2)",
    name:           "Claude",
    validate:       (k) => k.startsWith("sk-ant-"),
    validationMsg:  "有効なAnthropicのAPIキーを入力してください"
  },
  openai: {
    label:          "🔑 OpenAI APIキー",
    placeholder:    "sk-...",
    model:          "gpt-4o-mini",
    storageKey:     "openaiApiKey",
    accent:         "#10a37f",
    accentGradient: "linear-gradient(135deg, #10a37f, #0d8a6b)",
    headerBg:       "linear-gradient(135deg, #10a37f 0%, #0d8a6b 100%)",
    headerSub:      "OpenAI で要約 / チャット",
    badgeBg:        "linear-gradient(135deg, #10a37f, #0d8a6b)",
    name:           "GPT-4o mini",
    validate:       (k) => k.startsWith("sk-"),
    validationMsg:  "有効なOpenAIのAPIキーを入力してください"
  }
};

// ─── State ─────────────────────────────────────────────────────────────────
let currentProvider = "claude";
let activeTab       = "summary";
let chatHistory     = [];   // { role: "user"|"assistant", content: string }[]
let pageContext     = null; // { text, title, url }
let isStreaming     = false;

// ─── 初期化 ────────────────────────────────────────────────────────────────
chrome.storage.local.get(["provider", "claudeApiKey", "openaiApiKey"], (data) => {
  currentProvider = data.provider || "claude";
  applyProvider(currentProvider, data);
});

// ─── タブ切り替え ──────────────────────────────────────────────────────────
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    if (tab === activeTab) return;
    activeTab = tab;

    document.querySelectorAll(".tab-btn").forEach((b) =>
      b.classList.toggle("active", b.dataset.tab === tab)
    );
    document.getElementById("summaryTab").classList.toggle("active", tab === "summary");
    document.getElementById("chatTab").classList.toggle("active", tab === "chat");

    // チャットタブを初めて開いたときにページを自動読み込み
    if (tab === "chat" && !pageContext) loadPageContext();
  });
});

// ─── プロバイダー切り替え ──────────────────────────────────────────────────
document.querySelectorAll(".provider-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentProvider = btn.dataset.p;
    chrome.storage.local.set({ provider: currentProvider });
    chrome.storage.local.get(["claudeApiKey", "openaiApiKey"], (data) => {
      applyProvider(currentProvider, data);
    });
    hideAll();
  });
});

function applyProvider(provider, data) {
  const cfg = PROVIDERS[provider];

  document.querySelectorAll(".provider-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.p === provider)
  );

  document.documentElement.style.setProperty("--accent", cfg.accent);
  document.documentElement.style.setProperty("--accent-gradient", cfg.accentGradient);

  document.getElementById("header").style.background = cfg.headerBg;
  headerSub.textContent   = cfg.headerSub;
  apiLabel.textContent    = cfg.label;
  apiKeyInput.placeholder = cfg.placeholder;
  modelBadge.textContent  = cfg.model;
  apiStatus.textContent   = "";
  apiStatus.className     = "api-status";

  const saved = data[cfg.storageKey];
  if (saved) {
    apiKeyInput.value = saved;
    showApiStatus("✅ APIキー設定済み", "ok");
  } else {
    apiKeyInput.value = "";
  }

  resultBadge.textContent   = cfg.name;
  resultBadge.style.background = cfg.badgeBg;

  providerMiniBadge.textContent       = cfg.name;
  providerMiniBadge.style.background  = cfg.accentGradient;
}

// ─── APIキー保存 ───────────────────────────────────────────────────────────
saveKeyBtn.addEventListener("click", () => {
  const key = apiKeyInput.value.trim();
  const cfg = PROVIDERS[currentProvider];
  if (!cfg.validate(key)) {
    showApiStatus(`❌ ${cfg.validationMsg}`, "ng");
    return;
  }
  chrome.storage.local.set({ [cfg.storageKey]: key }, () => {
    showApiStatus("✅ 保存しました", "ok");
  });
});

// ─── 要約 ──────────────────────────────────────────────────────────────────
summarizeBtn.addEventListener("click", async () => {
  const cfg  = PROVIDERS[currentProvider];
  const data = await chrome.storage.local.get(cfg.storageKey);
  if (!data[cfg.storageKey]) {
    showError(`${cfg.label.replace("🔑 ", "")}を設定してください`);
    return;
  }

  setLoading(true);
  hideAll();
  loadingText.textContent = `${cfg.name} が読み込み中...`;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageContent
    });

    const response = await chrome.runtime.sendMessage({
      type: "SUMMARIZE",
      text: result.text, title: result.title, url: result.url,
      provider: currentProvider
    });

    if (!response.success) throw new Error(response.error);
    showResult(result.title, result.url, response.summary);
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// Chat with Page
// ═══════════════════════════════════════════════════════════════════════════

// ─── ページコンテキスト読み込み ────────────────────────────────────────────
async function loadPageContext() {
  contextTitle.textContent = "ページを読み込んでいます...";
  contextTitle.className   = "context-title loading";
  sendBtn.disabled = true;
  pageContext = null;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageContent
    });

    pageContext = result;
    contextTitle.textContent = result.title || result.url;
    contextTitle.className   = "context-title";
    sendBtn.disabled = false;

    if (chatHistory.length === 0) showWelcomeMessage();
  } catch (err) {
    contextTitle.textContent = "読み込みに失敗しました";
    contextTitle.className   = "context-title";
    appendErrorBubble(`ページの読み込みに失敗しました: ${err.message}`);
    removeChatEmpty();
  }
}

// ウェルカムメッセージ + 提案ボタン
function showWelcomeMessage() {
  removeChatEmpty();

  const title = pageContext?.title ? `「${pageContext.title}」` : "このページ";
  chatMessages.appendChild(
    createMessageEl("ai", `${title}を読み込みました！\nこのページについて何でも質問してください 😊`)
  );

  const suggestions = ["要点をまとめて", "重要なポイントは？", "わかりやすく説明して"];
  const suggestionsEl = document.createElement("div");
  suggestionsEl.className = "suggestions";
  suggestions.forEach((text) => {
    const pill = document.createElement("button");
    pill.className = "suggestion-pill";
    pill.textContent = text;
    pill.addEventListener("click", () => {
      suggestionsEl.remove();
      handleSendMessage(text);
    });
    suggestionsEl.appendChild(pill);
  });
  chatMessages.appendChild(suggestionsEl);
  scrollToBottom(true);
}

// ─── チャット操作 ──────────────────────────────────────────────────────────
reloadContextBtn.addEventListener("click", () => {
  resetChat();
  loadPageContext();
});

clearChatBtn.addEventListener("click", () => {
  chatHistory = [];
  chatMessages.innerHTML = "";
  if (pageContext) showWelcomeMessage();
});

sendBtn.addEventListener("click", () => {
  const text = chatInput.value.trim();
  if (text && !isStreaming) handleSendMessage(text);
});

chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (text && !isStreaming) handleSendMessage(text);
  }
});

// textarea の高さを内容に合わせて自動調整
chatInput.addEventListener("input", () => {
  chatInput.style.height = "auto";
  chatInput.style.height = Math.min(chatInput.scrollHeight, 100) + "px";
  sendBtn.disabled = isStreaming || !chatInput.value.trim();
});

function handleSendMessage(text) {
  if (isStreaming || !pageContext) return;

  chatInput.value = "";
  chatInput.style.height = "auto";
  sendBtn.disabled = true;

  document.querySelector(".suggestions")?.remove();

  chatMessages.appendChild(createMessageEl("user", text));
  chatHistory.push({ role: "user", content: text });
  scrollToBottom(true);

  startStreamingResponse();
}

// ─── ストリーミング応答 ────────────────────────────────────────────────────
function startStreamingResponse() {
  isStreaming = true;

  const aiEl    = createMessageEl("ai", "", true); // streaming=true でカーソル表示
  const bubbleEl = aiEl.querySelector(".msg-bubble");
  chatMessages.appendChild(aiEl);
  scrollToBottom(true);

  let fullText = "";

  // バックグラウンドとポート接続を確立
  const port = chrome.runtime.connect({ name: "chat-stream" });

  port.onMessage.addListener((msg) => {
    if (msg.type === "chunk") {
      fullText += msg.content;
      bubbleEl.textContent = fullText;
      bubbleEl.classList.add("streaming");
      scrollToBottom();

    } else if (msg.type === "done") {
      finalizeStreamingBubble(bubbleEl, fullText, aiEl);
      if (fullText) chatHistory.push({ role: "assistant", content: fullText });
      // 直近 40 件 (20 往復) を上限にメモリを抑える
      if (chatHistory.length > 40) chatHistory = chatHistory.slice(-40);
      port.disconnect();
      finishStreaming();

    } else if (msg.type === "error") {
      aiEl.remove();
      appendErrorBubble(msg.message);
      port.disconnect();
      finishStreaming();
    }
  });

  port.onDisconnect.addListener(() => {
    if (!isStreaming) return;
    // 接続が突然切れた場合 — 受信済みテキストがあればそのまま確定
    finalizeStreamingBubble(bubbleEl, fullText, aiEl);
    if (!fullText) appendErrorBubble("接続が切れました。再度お試しください。");
    finishStreaming();
  });

  port.postMessage({
    type:         "CHAT",
    provider:     currentProvider,
    messages:     chatHistory.slice(-20), // 最新 20 件を送信
    systemPrompt: buildSystemPrompt(pageContext)
  });
}

function finalizeStreamingBubble(bubbleEl, text, aiEl) {
  bubbleEl.classList.remove("streaming");
  if (!text) aiEl.remove();
}

function finishStreaming() {
  isStreaming = false;
  sendBtn.disabled = !chatInput.value.trim();
}

// ─── システムプロンプト ────────────────────────────────────────────────────
function buildSystemPrompt(context) {
  return `あなたは、ユーザーが閲覧しているWebページについて質問に答えるAIアシスタントです。

## 閲覧中のページ
タイトル: ${context.title}
URL: ${context.url}

## ページの内容
${context.text.slice(0, 8000)}

---
回答ルール:
- ページの内容に基づいて正確に答えてください
- ページに記載がない情報は「このページには記載がありません」とお伝えください
- 簡潔でわかりやすい日本語で答えてください
- マークダウン記法は使わず、プレーンテキストで答えてください`;
}

// ─── チャット UI ヘルパー ──────────────────────────────────────────────────
function createMessageEl(role, text, streaming = false) {
  const msg = document.createElement("div");
  msg.className = `msg msg-${role}`;

  if (role === "ai") {
    const avatar = document.createElement("div");
    avatar.className = "msg-avatar";
    avatar.textContent = "✨";
    msg.appendChild(avatar);
  }

  const bubble = document.createElement("div");
  bubble.className = `msg-bubble${streaming ? " streaming" : ""}`;
  bubble.textContent = text;
  msg.appendChild(bubble);
  return msg;
}

function appendErrorBubble(message) {
  const el = document.createElement("div");
  el.className = "msg-error";
  el.textContent = `⚠️ ${message}`;
  chatMessages.appendChild(el);
  scrollToBottom(true);
}

function removeChatEmpty() {
  chatMessages.querySelector(".chat-empty")?.remove();
}

function resetChat() {
  pageContext  = null;
  chatHistory  = [];
  chatMessages.innerHTML = `
    <div class="chat-empty">
      <div class="chat-empty-icon">💬</div>
      <div>読み込み中...</div>
    </div>`;
}

// ユーザーが上にスクロール中は強制スクロールしない
function scrollToBottom(force = false) {
  const el = chatMessages;
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  if (force || nearBottom) el.scrollTop = el.scrollHeight;
}

// ═══════════════════════════════════════════════════════════════════════════
// 共通ユーティリティ
// ═══════════════════════════════════════════════════════════════════════════

// chrome.scripting.executeScript で注入する関数（シリアライズされて渡る）
function extractPageContent() {
  const selectors = ["main", "article", '[role="main"]', "#content", ".content", "body"];
  let el = null;
  for (const sel of selectors) {
    el = document.querySelector(sel);
    if (el) break;
  }
  const clone = (el || document.body).cloneNode(true);
  clone.querySelectorAll("script, style, nav, footer, header, aside, .ad, [aria-hidden='true']")
    .forEach((n) => n.remove());
  return {
    text:  clone.innerText.replace(/\s+/g, " ").trim(),
    title: document.title,
    url:   location.href
  };
}

function showResult(title, url, summary) {
  pageTitle.textContent = title || url;

  const lines = summary
    .split("\n")
    .map((l) => l.replace(/^[・•\-\d.]+\s*/, "").trim())
    .filter((l) => l.length > 0)
    .slice(0, 3);

  summaryLines.innerHTML = lines
    .map((line, i) => `
      <li class="summary-line">
        <span class="line-dot">${i + 1}</span>
        <span>${escapeHtml(line)}</span>
      </li>`)
    .join("");

  resultCard.classList.add("visible");
}

function showError(msg) {
  errorCard.textContent = `⚠️ ${msg}`;
  errorCard.classList.add("visible");
}

function hideAll() {
  resultCard.classList.remove("visible");
  errorCard.classList.remove("visible");
}

function setLoading(on) {
  loading.classList.toggle("visible", on);
  summarizeBtn.disabled = on;
}

function showApiStatus(msg, type) {
  apiStatus.textContent = msg;
  apiStatus.className   = `api-status ${type}`;
}

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
