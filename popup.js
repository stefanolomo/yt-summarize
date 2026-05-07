/**
 * popup.js — Extension popup logic
 *
 * Detects if the current tab is a YouTube video, shows a preview,
 * and triggers the summarization flow when the user clicks "Analyze".
 * Also handles multiple named system prompts via chrome.storage.sync.
 *
 * Storage schema (chrome.storage.sync):
 *   systemPrompts     — Array of { id, name, body } objects
 *   activePromptId    — The `id` of the currently selected prompt
 *
 * Legacy migration: if `customPrompt` exists from a previous version,
 * it is migrated into the new schema on first load.
 */

(() => {
  'use strict';

  // ── Default prompt template ────────────────────────────────────────────────
  // The video URL is always prepended automatically at runtime.
  const DEFAULT_PROMPT = `Act as a deep thinker, intensely curious and rigorously analytical, in the spirit of Lex Fridman's philosophy. Your goal is to uncover the fundamental truth of any topic, exploring complexity with intellectual empathy and always seeking objectivity.

Analyze in detail the content of this YouTube video.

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

  // Prompt management DOM refs
  const $promptSelector = document.getElementById('prompt-selector');
  const $promptName = document.getElementById('prompt-name');
  const $promptTemplate = document.getElementById('prompt-template');
  const $btnNewPrompt = document.getElementById('btn-new-prompt');
  const $btnDeletePrompt = document.getElementById('btn-delete-prompt');
  const $btnSavePrompt = document.getElementById('btn-save-prompt');
  const $btnDuplicatePrompt = document.getElementById('btn-duplicate-prompt');
  const $btnResetPrompt = document.getElementById('btn-reset-prompt');
  const $saveFeedback = document.getElementById('save-feedback');

  // ── In-memory prompts state ────────────────────────────────────────────────
  /** @type {{ id: string, name: string, body: string }[]} */
  let prompts = [];
  let activePromptId = '';

  // ── State management ───────────────────────────────────────────────────────
  function showState(stateEl) {
    [$stateNotYoutube, $stateReady, $stateProcessing, $stateDone, $stateError]
      .forEach((el) => el.classList.add('hidden'));
    stateEl.classList.remove('hidden');
  }

  // ── Init ───────────────────────────────────────────────────────────────────
  init();

  async function init() {
    // Load prompts (with legacy migration)
    await loadPrompts();

    // Render the UI for the current prompt
    renderPromptSelector();
    loadActivePromptIntoEditor();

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

  // ── Prompt persistence ────────────────────────────────────────────────────

  /** Generate a short unique id */
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /** Load prompts from storage, migrating legacy format if needed. */
  async function loadPrompts() {
    const data = await chrome.storage.sync.get(['systemPrompts', 'activePromptId', 'customPrompt']);

    if (data.systemPrompts && data.systemPrompts.length > 0) {
      // New format already exists
      prompts = data.systemPrompts;
      activePromptId = data.activePromptId || prompts[0].id;
    } else if (data.customPrompt) {
      // Legacy migration: move the old single custom prompt into the new schema
      prompts = [
        { id: 'default', name: 'Default (Lex Fridman)', body: DEFAULT_PROMPT },
        { id: 'custom-legacy', name: 'Custom (migrated)', body: data.customPrompt },
      ];
      activePromptId = 'custom-legacy';
      await chrome.storage.sync.remove('customPrompt');
      await savePrompts();
    } else {
      // First-time setup
      prompts = [
        { id: 'default', name: 'Default (Lex Fridman)', body: DEFAULT_PROMPT },
      ];
      activePromptId = 'default';
      await savePrompts();
    }
  }

  /** Persist the current prompts array and active id to storage. */
  async function savePrompts() {
    await chrome.storage.sync.set({ systemPrompts: prompts, activePromptId });
  }

  /** Get the currently active prompt object. */
  function getActivePrompt() {
    return prompts.find((p) => p.id === activePromptId) || prompts[0];
  }

  // ── UI rendering ──────────────────────────────────────────────────────────

  /** Rebuild the <select> options from the prompts array. */
  function renderPromptSelector() {
    $promptSelector.innerHTML = '';
    for (const p of prompts) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      if (p.id === activePromptId) opt.selected = true;
      $promptSelector.appendChild(opt);
    }
  }

  /** Load the active prompt's name & body into the editor fields. */
  function loadActivePromptIntoEditor() {
    const p = getActivePrompt();
    if (!p) return;
    $promptName.value = p.name;
    $promptTemplate.value = p.body;
  }

  /** Flash the "✓ Saved" feedback message. */
  function flashSaved() {
    $saveFeedback.classList.remove('hidden');
    setTimeout(() => $saveFeedback.classList.add('hidden'), 2000);
  }

  // ── Summarize action ───────────────────────────────────────────────────────
  async function handleSummarize(tab) {
    showState($stateProcessing);

    try {
      // Build the final prompt: URL is always prepended, then the system prompt
      const activePrompt = getActivePrompt();
      const prompt = `${tab.url}\n\n${activePrompt.body}`;

      // Send everything to the background service worker in a SINGLE message.
      // The background will: store in session → create Gemini tab → inject content.js.
      // We MUST do this because the popup closes as soon as a new tab opens,
      // so any async work after chrome.tabs.create() would be lost.
      await chrome.runtime.sendMessage({
        type: 'DO_SUMMARIZE',
        prompt,
        videoUrl: tab.url,
      });

      // Show done state (the popup will close shortly as the Gemini tab opens)
      showState($stateDone);
    } catch (err) {
      console.error('[YT-Summarize] Error:', err);
      $errorMessage.textContent = err.message || 'Something went wrong.';
      showState($stateError);
    }
  }

  // ── Event handlers: Prompt management ─────────────────────────────────────

  // Switch active prompt when the dropdown changes
  $promptSelector.addEventListener('change', () => {
    activePromptId = $promptSelector.value;
    loadActivePromptIntoEditor();
    savePrompts(); // persist the active selection
  });

  // Create a new blank prompt
  $btnNewPrompt.addEventListener('click', async () => {
    const newPrompt = {
      id: uid(),
      name: `New Prompt #${prompts.length + 1}`,
      body: 'Analyze this YouTube video in detail.',
    };
    prompts.push(newPrompt);
    activePromptId = newPrompt.id;
    await savePrompts();
    renderPromptSelector();
    loadActivePromptIntoEditor();
    $promptName.focus();
    $promptName.select();
  });

  // Delete the current prompt (prevent deleting the last one)
  $btnDeletePrompt.addEventListener('click', async () => {
    if (prompts.length <= 1) {
      // Don't allow deleting the very last prompt
      return;
    }
    const idx = prompts.findIndex((p) => p.id === activePromptId);
    if (idx === -1) return;
    prompts.splice(idx, 1);
    activePromptId = prompts[Math.min(idx, prompts.length - 1)].id;
    await savePrompts();
    renderPromptSelector();
    loadActivePromptIntoEditor();
    flashSaved();
  });

  // Save the current name + body edits
  $btnSavePrompt.addEventListener('click', async () => {
    const p = getActivePrompt();
    if (!p) return;

    const newName = $promptName.value.trim();
    const newBody = $promptTemplate.value.trim();

    if (newName) p.name = newName;
    if (newBody) {
      p.body = newBody;
    } else {
      p.body = DEFAULT_PROMPT;
      $promptTemplate.value = DEFAULT_PROMPT;
    }

    await savePrompts();
    renderPromptSelector();
    flashSaved();
  });

  // Duplicate the active prompt
  $btnDuplicatePrompt.addEventListener('click', async () => {
    const source = getActivePrompt();
    if (!source) return;
    const dup = {
      id: uid(),
      name: `${source.name} (copy)`,
      body: source.body,
    };
    prompts.push(dup);
    activePromptId = dup.id;
    await savePrompts();
    renderPromptSelector();
    loadActivePromptIntoEditor();
    flashSaved();
  });

  // Reset the active prompt body to the built-in default
  $btnResetPrompt.addEventListener('click', async () => {
    const p = getActivePrompt();
    if (!p) return;
    p.body = DEFAULT_PROMPT;
    $promptTemplate.value = DEFAULT_PROMPT;
    await savePrompts();
    flashSaved();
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
