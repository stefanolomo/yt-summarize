/**
 * background.js — Service Worker (Manifest V3)
 *
 * Handles content script injection when the popup triggers a summarization.
 * The popup stores the prompt in chrome.storage.session, creates a Gemini tab,
 * and sends a WATCH_AND_INJECT message. This service worker then watches for
 * the tab to finish loading and injects content.js.
 *
 * Also receives STATUS_REPORT messages from the content script to show
 * user-visible feedback (badge + Chrome notification) on success or failure.
 *
 * Note: With a popup defined in the manifest, chrome.action.onClicked does NOT
 * fire. The popup.js handles the user interaction directly.
 */

// ── Message handler ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, _sendResponse) => {

  // ── Popup requests tab watching + injection ─────────────────────────────
  if (message.type === 'WATCH_AND_INJECT' && message.tabId) {
    const targetTabId = message.tabId;

    chrome.tabs.onUpdated.addListener(function listener(tabId, changeInfo) {
      if (tabId === targetTabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);

        chrome.scripting.executeScript({
          target: { tabId: targetTabId },
          files: ['content.js'],
        }).then(() => {
          console.log('[YT-Summarize] Content script injected into tab', targetTabId);
        }).catch((err) => {
          console.error('[YT-Summarize] Failed to inject content script:', err);
          showUserFeedback('error', 'Failed to inject into Gemini page.');
        });
      }
    });
  }

  // ── Content script reports success or failure ───────────────────────────
  if (message.type === 'STATUS_REPORT') {
    const tabId = sender.tab?.id;
    if (message.status === 'success') {
      showUserFeedback('success', 'Analysis prompt submitted!', tabId);
    } else {
      showUserFeedback('error', message.error || 'Prompt injection failed.', tabId);
    }
  }
});

// ── User feedback ───────────────────────────────────────────────────────────

/**
 * Show visible feedback to the user via badge icon and Chrome notification.
 *
 * @param {'success' | 'error'} type
 * @param {string} detail
 * @param {number} [tabId]
 */
function showUserFeedback(type, detail, tabId) {
  const isSuccess = type === 'success';

  // Badge on the extension icon
  const badgeOpts = tabId ? { tabId } : {};
  chrome.action.setBadgeText({ text: isSuccess ? '✓' : '✗', ...badgeOpts });
  chrome.action.setBadgeBackgroundColor({
    color: isSuccess ? '#34d399' : '#f87171',
    ...badgeOpts,
  });

  // Clear badge after 4 seconds
  setTimeout(() => {
    chrome.action.setBadgeText({ text: '', ...badgeOpts });
  }, 4000);

  // Chrome notification (non-intrusive, auto-dismisses)
  const notifId = `yt-summarize-${Date.now()}`;
  chrome.notifications.create(notifId, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: isSuccess ? 'YT Summarize ✓' : 'YT Summarize — Error',
    message: isSuccess
      ? 'Your analysis prompt was submitted to Gemini.'
      : `Something went wrong: ${detail}`,
    priority: isSuccess ? 0 : 2,
  });

  // Auto-clear notification after 6 seconds
  setTimeout(() => {
    chrome.notifications.clear(notifId);
  }, 6000);
}
