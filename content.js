chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_PAGE_CONTENT") {
    const text = extractMainText();
    sendResponse({ text, title: document.title, url: location.href });
  }
});

function extractMainText() {
  const selectors = ["main", "article", '[role="main"]', "#content", ".content", "body"];
  let el = null;
  for (const sel of selectors) {
    el = document.querySelector(sel);
    if (el) break;
  }

  const clone = (el || document.body).cloneNode(true);
  clone.querySelectorAll("script, style, nav, footer, header, aside, .ad, [aria-hidden='true']")
    .forEach((n) => n.remove());

  return clone.innerText.replace(/\s+/g, " ").trim();
}
