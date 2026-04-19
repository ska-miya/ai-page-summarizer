chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});

// ─── One-shot summarization ────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "SUMMARIZE") {
    summarizePage(message.text, message.title, message.url, message.provider)
      .then((summary) => sendResponse({ success: true, summary }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

// ─── Streaming chat via persistent port ───────────────────────────────────
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "chat-stream") return;

  port.onMessage.addListener(async (msg) => {
    if (msg.type !== "CHAT") return;
    try {
      if (msg.provider === "openai") {
        await streamOpenAI(msg.messages, msg.systemPrompt, port);
      } else {
        await streamClaude(msg.messages, msg.systemPrompt, port);
      }
    } catch (err) {
      try { port.postMessage({ type: "error", message: err.message }); } catch {}
    }
  });
});

async function streamClaude(messages, systemPrompt, port) {
  const { claudeApiKey } = await chrome.storage.local.get("claudeApiKey");
  if (!claudeApiKey) throw new Error("Claude APIキーが設定されていません");

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": claudeApiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1024,
      stream: true,
      system: systemPrompt,
      messages
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `Claude APIエラー: ${response.status}`);
  }

  await parseSSEStream(response.body, (event) => {
    if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
      port.postMessage({ type: "chunk", content: event.delta.text });
    }
  });

  port.postMessage({ type: "done" });
}

async function streamOpenAI(messages, systemPrompt, port) {
  const { openaiApiKey } = await chrome.storage.local.get("openaiApiKey");
  if (!openaiApiKey) throw new Error("OpenAI APIキーが設定されていません");

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${openaiApiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      max_tokens: 1024,
      stream: true,
      messages: [{ role: "system", content: systemPrompt }, ...messages]
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `OpenAI APIエラー: ${response.status}`);
  }

  await parseSSEStream(response.body, (event) => {
    const content = event.choices?.[0]?.delta?.content;
    if (content) port.postMessage({ type: "chunk", content });
  }, "[DONE]");

  port.postMessage({ type: "done" });
}

// SSE ストリームを行単位でパースして onEvent に渡す
async function parseSSEStream(body, onEvent, doneSignal = null) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (doneSignal && data === doneSignal) return;
        try { onEvent(JSON.parse(data)); } catch {}
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// ─── 要約（既存ロジック） ────────────────────────────────────────────────
async function summarizePage(text, title, url, provider) {
  const truncated = text.slice(0, 8000);
  const prompt = `以下のウェブページを日本語で必ず3行に要約してください。各行は「・」で始めてください。

タイトル: ${title}
URL: ${url}

本文:
${truncated}`;

  return provider === "openai" ? callOpenAI(prompt) : callClaude(prompt);
}

async function callClaude(prompt) {
  const { claudeApiKey } = await chrome.storage.local.get("claudeApiKey");
  if (!claudeApiKey) throw new Error("Claude APIキーが設定されていません");

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": claudeApiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      messages: [{ role: "user", content: prompt }]
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `Claude APIエラー: ${response.status}`);
  }
  return (await response.json()).content[0].text;
}

async function callOpenAI(prompt) {
  const { openaiApiKey } = await chrome.storage.local.get("openaiApiKey");
  if (!openaiApiKey) throw new Error("OpenAI APIキーが設定されていません");

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${openaiApiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      max_tokens: 300,
      messages: [{ role: "user", content: prompt }]
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `OpenAI APIエラー: ${response.status}`);
  }
  return (await response.json()).choices[0].message.content;
}
