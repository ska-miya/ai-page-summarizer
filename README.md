# AI Page Summarizer

> Chrome 拡張機能 — 今見ているページを AI が 3 行で要約 & チャットで深掘り

Claude / OpenAI の API を使い、任意の Web ページを瞬時に要約します。さらに **Chat with Page** 機能でページの内容について自由に質問できます。

---

## デモ

### 📝 要約

![要約デモ](demo/demo-summary.gif)

### 💬 Chat with Page

![チャットデモ](demo/demo-chat.gif)

> ストリーミング API を使用しているため、回答が文字単位でリアルタイムに表示されます。

---

## 機能

| 機能 | 説明 |
|------|------|
| **3 行要約** | ページ本文を AI が日本語 3 行に要約 |
| **Chat with Page** | ページ内容をコンテキストに持った複数ターン会話 |
| **ストリーミング表示** | SSE でトークンを逐次受信し、タイピング風に表示 |
| **Claude / OpenAI 切り替え** | サイドパネル内でワンタップ切り替え |
| **スマートな本文抽出** | `<main>` `<article>` 等を優先し、ナビや広告を除去 |
| **設定の永続化** | 選択したプロバイダーと API キーをブラウザに保存 |

---

## 技術スタック

- **Chrome Extension Manifest V3** — Service Worker / Side Panel / `chrome.scripting`
- **Anthropic Claude API** — `claude-haiku-4-5`、ストリーミング (`stream: true`)
- **OpenAI API** — `gpt-4o-mini`、ストリーミング (`stream: true`)
- **SSE (Server-Sent Events)** — バッファリング処理で行境界ずれに対応
- **`chrome.runtime.connect`** — ポートベースのメッセージングでストリーミングを実現

### ストリーミングの仕組み

```
sidepanel.js                background.js (Service Worker)
     |                              |
     |-- connect("chat-stream") --> |
     |                              |
     |-- postMessage(CHAT) -------> |-- fetch(..., { stream: true })
     |                              |        |
     |<-- postMessage(chunk) ------|<-- SSE chunk (delta.text)
     |<-- postMessage(chunk) ------|<-- SSE chunk
     |        ...                  |        ...
     |<-- postMessage(done)  ------|-- stream end
```

---

## セットアップ

### 1. リポジトリをクローン

```bash
git clone https://github.com/<your-username>/AI-Page-Summarizer.git
```

### 2. Chrome に読み込む

1. `chrome://extensions` を開く
2. 右上の「デベロッパーモード」を ON
3. 「パッケージ化されていない拡張機能を読み込む」→ クローンしたフォルダを選択

### 3. API キーを設定

| プロバイダー | 取得先 | キーの形式 |
|-------------|--------|-----------|
| Anthropic (Claude) | [console.anthropic.com](https://console.anthropic.com/) | `sk-ant-...` |
| OpenAI | [platform.openai.com](https://platform.openai.com/) | `sk-...` |

拡張機能を開き、使いたいプロバイダーを選んで API キーを入力・保存するだけです。  
キーは **ブラウザのローカルストレージ（`chrome.storage.local`）にのみ保存**され、外部には送信されません。

---

## 使い方

1. 要約したいページを開く
2. ツールバーの拡張機能アイコンをクリック → サイドパネルが開く
3. **要約タブ**: 「このページを要約する」ボタンを押すと 3 行要約が表示される
4. **チャットタブ**: 切り替えるとページを自動読み込み。質問を入力して Enter

---

## ファイル構成

```
AI-Page-Summarizer/
├── manifest.json       # Manifest V3 設定
├── background.js       # Service Worker — API 呼び出し & SSE ストリーミング
├── content.js          # コンテンツスクリプト — ページ本文抽出
├── sidepanel.html      # サイドパネル UI
├── sidepanel.js        # UI ロジック — タブ / チャット / ストリーミング表示
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── demo/
    ├── demo-summary.gif
    └── demo-chat.gif
```

---

## 注意事項

- API キーは各自で取得・管理してください（利用料金が発生します）
- `anthropic-dangerous-direct-browser-access` ヘッダーを使用しているため、Anthropic API をブラウザから直接呼び出しています。プロダクション用途にはサーバーサイドプロキシを推奨します
