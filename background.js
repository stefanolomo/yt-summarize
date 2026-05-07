/**
 * background.js — Service Worker (Manifest V3)
 *
 * Orchestrates the summarization flow:
 *   1. Popup sends DO_SUMMARIZE with the prompt + URL
 *   2. This worker stores data in session storage, creates the Gemini tab,
 *      waits for it to load, and injects content.js
 *   3. Content script reads from session storage and does its thing
 *   4. Content script reports STATUS_REPORT back here for user feedback
 *
 * IMPORTANT: chrome.storage.session.setAccessLevel() must be called at the
 * top level so content scripts can read session storage.
 */

// ── Allow content scripts to access session storage ─────────────────────────
// By default, session storage is only available to trusted contexts (this
// service worker and the popup). Content scripts need explicit access.
chrome.storage.session.setAccessLevel({
  accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS',
});

// ── Message handler ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, _sendResponse) => {

  // ── Popup requests a full summarization flow ────────────────────────────
  if (message.type === 'DO_SUMMARIZE') {
    handleSummarize(message.prompt, message.videoUrl);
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

// ── Summarize orchestration ─────────────────────────────────────────────────

/**
 * Full flow: store data → open Gemini tab → wait for load → inject content.js
 */
async function handleSummarize(prompt, videoUrl) {
  try {
    // Store the prompt for the content script to pick up
    await chrome.storage.session.set({
      pendingVideoUrl: videoUrl,
      pendingPrompt: prompt,
    });

    console.log('[YT-Summarize] Prompt stored. Opening Gemini…');

    // Open Gemini in a new tab
    const geminiTab = await chrome.tabs.create({ url: 'https://gemini.google.com/app' });

    // Wait for the tab to finish loading, then inject
    chrome.tabs.onUpdated.addListener(function listener(tabId, changeInfo) {
      if (tabId === geminiTab.id && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);

        chrome.scripting.executeScript({
          target: { tabId: geminiTab.id },
          files: ['content.js'],
        }).then(() => {
          console.log('[YT-Summarize] Content script injected into tab', geminiTab.id);
        }).catch((err) => {
          console.error('[YT-Summarize] Failed to inject content script:', err);
          showUserFeedback('error', 'Failed to inject into Gemini page.');
        });
      }
    });
  } catch (err) {
    console.error('[YT-Summarize] handleSummarize error:', err);
    showUserFeedback('error', err.message);
  }
}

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
