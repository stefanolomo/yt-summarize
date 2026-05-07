/**
 * popup.js — Extension popup logic
 *
 * Detects if the current tab is a YouTube video, shows a preview,
 * and triggers the summarization flow when the user clicks "Analyze".
 * Also handles custom prompt settings via chrome.storage.sync.
 */

(() => {
  'use strict';

  // ── Default prompt template ────────────────────────────────────────────────
  // {{URL}} is replaced with the actual video URL at runtime.
  const DEFAULT_PROMPT = `Act as a deep thinker, intensely curious and rigorously analytical, in the spirit of Lex Fridman's philosophy. Your goal is to uncover the fundamental truth of any topic, exploring complexity with intellectual empathy and always seeking objectivity.

Analyze in detail the content of this YouTube video: {{URL}}

Apply these strict rules to your analysis:
1. Zero Hype or Sensationalism: Maintain a calm, contemplative, and measured tone. If the original video is alarmist, emotional, or exaggerated, distill the information to find the real facts and ground the analysis.
2. First Principles Thinking: Break down concepts (whether technological, scientific, social, or political) to their fundamental foundations.
3. Nuance Exploration ("Steel-manning" ideas): Identify the central thesis of the video, but actively explore its limitations, building the best version of criticisms or alternative perspectives.

Please format your response strictly with this structure:

[Objectively summarize what the video is about. What is the core message, discovery, or event? Explain it clearly and without embellishment in 2-3 sentences.]

[Develop the complexity of the topic. If it's technology/science: how does it really work under the surface? If it's geopolitics/society: what are the real incentives or historical forces moving the pieces beyond the official narrative?]

[What is the video's blind spot? Apply "steel-manning" to the opposing position. Mention legitimate criticisms, technical limitations, real obstacles, or crucial context that the video creator omitted or oversimplified.]

[A final, contemplative reflection. What does this mean for the future, for society, or for our understanding of the world? What fundamental, difficult, or philosophical question does this topic leave us with?]

Finally, strictly generate a table in Markdown format evaluating the following coefficients. Use your best analytical judgment to assign scores.

| Metric | Score | Brief Justification |
| :--- | :---: | :--- |
| **Political Bias** | [-1 to 1]* | [Why you gave this score] |
| **Sensationalism** | [0 to 1] | [Brief evidence of the tone used] |
| **Rigor & Evidence** | [0 to 1] | [Does it use empirical data or anecdotes?] |
| **Value Density** | [0 to 1] | [Is there a lot of filler or does it get to the point?] |
| **Listed Sponsors** | [List] | [Mention the brands or "None detected"] |
| **Conflicts of Interest** | [Yes/No] | [Does it sell its own product or personal agenda?] |

*Note: For Political Bias, -1 is Radical Left, 0 is Neutral Center, and 1 is Radical Right.`;

  // ── DOM refs ───────────────────────────────────────────────────────────────
  const $stateNotYoutube = document.getElementById('state-not-youtube');
  const $stateReady = document.getElementById('state-ready');
  const $stateProcessing = document.getElementById('state-processing');
  const $stateDone = document.getElementById('state-done');
  const $stateError = document.getElementById('state-error');
  const $errorMessage = document.getElementById('error-message');

  const $videoThumbnail = document.getElementById('video-thumbnail');
  const $videoTitle = document.getElementById('video-title');
  const $btnSummarize = document.getElementById('btn-summarize');
  const $btnRetry = document.getElementById('btn-retry');

  const $promptTemplate = document.getElementById('prompt-template');
  const $btnSavePrompt = document.getElementById('btn-save-prompt');
  const $btnResetPrompt = document.getElementById('btn-reset-prompt');
  const $saveFeedback = document.getElementById('save-feedback');

  // ── State management ───────────────────────────────────────────────────────
  function showState(stateEl) {
    [$stateNotYoutube, $stateReady, $stateProcessing, $stateDone, $stateError]
      .forEach((el) => el.classList.add('hidden'));
    stateEl.classList.remove('hidden');
  }

  // ── Init ───────────────────────────────────────────────────────────────────
  init();

  async function init() {
    // Load saved prompt
    const { customPrompt } = await chrome.storage.sync.get('customPrompt');
    $promptTemplate.value = customPrompt || DEFAULT_PROMPT;

    // Check current tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab?.url || !isYouTubeVideoUrl(tab.url)) {
      showState($stateNotYoutube);
      return;
    }

    // Extract video info and show ready state
    const videoId = extractVideoId(tab.url);
    if (videoId) {
      $videoThumbnail.src = `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
    }
    $videoTitle.textContent = tab.title?.replace(' - YouTube', '') || 'YouTube Video';
    showState($stateReady);

    // Wire up the summarize button
    $btnSummarize.addEventListener('click', () => handleSummarize(tab));
    $btnRetry.addEventListener('click', () => {
      showState($stateReady);
    });
  }

  // ── Summarize action ───────────────────────────────────────────────────────
  async function handleSummarize(tab) {
    showState($stateProcessing);

    try {
      // Build the prompt from the template
      const { customPrompt } = await chrome.storage.sync.get('customPrompt');
      const template = customPrompt || DEFAULT_PROMPT;
      const prompt = template.replace(/\{\{URL\}\}/g, tab.url);

      // Store the prompt and URL for the content script to read
      await chrome.storage.session.set({
        pendingVideoUrl: tab.url,
        pendingPrompt: prompt,
      });

      // Open Gemini in a new tab — the background service worker will handle
      // injecting the content script once the tab finishes loading.
      // We CANNOT use chrome.tabs.onUpdated here because the popup closes
      // as soon as the new tab opens, killing any listeners we register.
      const geminiTab = await chrome.tabs.create({ url: 'https://gemini.google.com/app' });

      // Tell the background script to watch this tab and inject when ready
      chrome.runtime.sendMessage({
        type: 'WATCH_AND_INJECT',
        tabId: geminiTab.id,
      });

      // Show done state (the popup will close shortly as the Gemini tab opens)
      showState($stateDone);
    } catch (err) {
      console.error('[YT-Summarize] Error:', err);
      $errorMessage.textContent = err.message || 'Something went wrong.';
      showState($stateError);
    }
  }

  // ── Settings handlers ──────────────────────────────────────────────────────
  $btnSavePrompt.addEventListener('click', async () => {
    const value = $promptTemplate.value.trim();
    if (!value) {
      $promptTemplate.value = DEFAULT_PROMPT;
      await chrome.storage.sync.remove('customPrompt');
    } else {
      await chrome.storage.sync.set({ customPrompt: value });
    }
    $saveFeedback.classList.remove('hidden');
    setTimeout(() => $saveFeedback.classList.add('hidden'), 2000);
  });

  $btnResetPrompt.addEventListener('click', async () => {
    $promptTemplate.value = DEFAULT_PROMPT;
    await chrome.storage.sync.remove('customPrompt');
    $saveFeedback.classList.remove('hidden');
    setTimeout(() => $saveFeedback.classList.add('hidden'), 2000);
  });

  // ── Helpers ────────────────────────────────────────────────────────────────
  function isYouTubeVideoUrl(url) {
    try {
      const parsed = new URL(url);
      if (
        (parsed.hostname === 'www.youtube.com' || parsed.hostname === 'youtube.com' || parsed.hostname === 'm.youtube.com') &&
        parsed.pathname === '/watch' &&
        parsed.searchParams.has('v')
      ) return true;
      if (parsed.hostname === 'youtu.be' && parsed.pathname.length > 1) return true;
      if (
        (parsed.hostname === 'www.youtube.com' || parsed.hostname === 'youtube.com') &&
        (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/live/'))
      ) return true;
      return false;
    } catch {
      return false;
    }
  }

  function extractVideoId(url) {
    try {
      const parsed = new URL(url);
      if (parsed.searchParams.has('v')) return parsed.searchParams.get('v');
      if (parsed.hostname === 'youtu.be') return parsed.pathname.slice(1);
      const match = parsed.pathname.match(/\/(shorts|live)\/([^/?]+)/);
      if (match) return match[2];
      return null;
    } catch {
      return null;
    }
  }
})();
