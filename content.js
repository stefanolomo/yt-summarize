/**
 * content.js — Injected into gemini.google.com/*
 *
 * 1. Asks the background/popup for a pending prompt (via chrome.storage.session).
 * 2. Waits for Gemini's Quill-based input field to appear in the DOM.
 * 3. Inserts the prompt using Selection API + execCommand so that Quill's
 *    internal model stays in sync and enables the send button.
 * 4. Clicks the send button once it becomes enabled.
 *
 * SELECTOR STRATEGY (based on actual Gemini DOM, May 2026):
 *   - Input:  rich-textarea > .ql-editor[contenteditable="true"][role="textbox"]
 *   - Send:   button with aria-label matching /send|enviar|senden|envoyer|invia|送信/i
 *   - Gemini uses a Quill editor — we MUST go through the editing pipeline
 *     (Selection API + execCommand) so Quill detects the mutation.
 */

(() => {
  'use strict';

  const CONFIG = {
    POLL_INTERVAL_MS: 500,
    MAX_WAIT_MS: 20_000,       // 20s — Gemini can be slow on first load
    POST_INSERT_WAIT_MS: 1500, // wait for Quill to process & enable send button
    DEBUG: false,              // set to true for verbose logging
  };

  function log(...args) {
    if (CONFIG.DEBUG) console.log('[YT-Summarize]', ...args);
  }

  function logAlways(...args) {
    console.log('[YT-Summarize]', ...args);
  }

  // ── Entry point ──────────────────────────────────────────────────────────
  main();

  async function main() {
    // Small delay to let the page settle after navigation
    await sleep(1000);

    const { pendingPrompt, pendingVideoUrl } = await getSessionData();
    if (!pendingPrompt) {
      log('No pending prompt. Doing nothing.');
      return;
    }

    logAlways('Starting prompt injection for:', pendingVideoUrl);

    try {
      // Step 1: Wait for the Quill editor to appear
      const editor = await waitForElement(findQuillEditor, CONFIG.MAX_WAIT_MS);
      log('Quill editor found:', editor.tagName, editor.className);

      // Step 2: Insert text via the browser's editing pipeline
      await insertTextIntoQuill(editor, pendingPrompt);
      log('Text inserted. Waiting for send button to enable…');

      // Step 3: Wait for the send button to become enabled
      await sleep(CONFIG.POST_INSERT_WAIT_MS);

      // Step 4: Find and click the send button
      const sendBtn = findSendButton();
      if (sendBtn) {
        log('Send button found. aria-disabled=', sendBtn.getAttribute('aria-disabled'));
        await submitPrompt(editor, sendBtn);
        logAlways('Prompt submitted successfully.');
      } else {
        // Fallback: try Enter key on the editor
        log('Send button not found. Trying Enter key…');
        pressEnterOnEditor(editor);
        logAlways('Prompt submitted via Enter key.');
      }

      // Report success to background for visual user feedback
      reportStatus('success');
    } catch (err) {
      console.error('[YT-Summarize] Failed:', err.message);
      // Report failure to background so the user sees a notification
      reportStatus('error', err.message);
    }
  }

  // ── Messaging ─────────────────────────────────────────────────────────────
  async function getSessionData() {
    try {
      const result = await chrome.storage.session.get(['pendingPrompt', 'pendingVideoUrl']);
      if (result.pendingPrompt) {
        // Clear after reading so it doesn't get reused
        await chrome.storage.session.remove(['pendingPrompt', 'pendingVideoUrl']);
      }
      return {
        pendingPrompt: result.pendingPrompt ?? null,
        pendingVideoUrl: result.pendingVideoUrl ?? null,
      };
    } catch (e) {
      console.warn('[YT-Summarize] Could not read session storage:', e);
      return { pendingPrompt: null, pendingVideoUrl: null };
    }
  }

  /**
   * Report status back to the background script so it can show
   * user-visible feedback (badge icon, Chrome notification).
   */
  function reportStatus(status, errorMessage = '') {
    try {
      chrome.runtime.sendMessage({
        type: 'STATUS_REPORT',
        status,       // 'success' | 'error'
        error: errorMessage,
      });
    } catch {
      // Extension context may be invalidated — nothing we can do
    }
  }

  // ── DOM finders ───────────────────────────────────────────────────────────

  /**
   * Find the Quill editor element inside Gemini's <rich-textarea>.
   *
   * Target (from actual DOM):
   *   <rich-textarea>
   *     <div class="ql-editor textarea ..." contenteditable="true"
   *          role="textbox" aria-label="...">
   *       <p><br></p>
   *     </div>
   *     <div class="ql-clipboard" contenteditable="true" tabindex="-1"></div>
   *   </rich-textarea>
   *
   * We must specifically target .ql-editor to avoid grabbing .ql-clipboard.
   */
  function findQuillEditor() {
    // Strategy 1: Most specific — ql-editor inside rich-textarea
    const qlEditor = document.querySelector('rich-textarea .ql-editor[contenteditable="true"]');
    if (qlEditor && isVisible(qlEditor)) {
      return qlEditor;
    }

    // Strategy 2: role=textbox inside rich-textarea (excludes ql-clipboard)
    const textbox = document.querySelector('rich-textarea [role="textbox"][contenteditable="true"]');
    if (textbox && isVisible(textbox)) {
      return textbox;
    }

    // Strategy 3: aria-label containing instruction-related text (multilingual)
    const candidates = document.querySelectorAll('[contenteditable="true"][role="textbox"]');
    for (const el of candidates) {
      const label = getAccessibleLabel(el);
      if (label && /instruc|prompt|input|message|pregunt|escribe|eingabe|saisir|inserisci|入力/i.test(label) && isVisible(el)) {
        return el;
      }
    }

    // Strategy 4: data-placeholder attribute (Gemini uses this)
    const withPlaceholder = document.querySelectorAll('[contenteditable="true"][data-placeholder]');
    for (const el of withPlaceholder) {
      if (isVisible(el) && !el.classList.contains('ql-clipboard')) {
        return el;
      }
    }

    return null;
  }

  /**
   * Find the send button.
   *
   * From actual DOM:
   *   <button class="... send-button ... submit ..."
   *           aria-label="Send message"
   *           aria-disabled="true">
   *     <mat-icon fonticon="send">send</mat-icon>
   *   </button>
   *
   * Supports multiple languages for the aria-label.
   */
  function findSendButton() {
    // Multilingual pattern for "send message" in various languages
    const sendPattern = /enviar|send|submit|senden|envoyer|invia|verzenden|skicka|送信|발송|отправить/i;

    // Strategy 1: button with send-related aria-label
    const allButtons = document.querySelectorAll('button');
    for (const btn of allButtons) {
      const label = getAccessibleLabel(btn);
      if (label && sendPattern.test(label) && isVisible(btn)) {
        return btn;
      }
    }

    // Strategy 2: button with class "send-button"
    const sendByClass = document.querySelector('button.send-button');
    if (sendByClass && isVisible(sendByClass)) return sendByClass;

    // Strategy 3: button containing a mat-icon with fonticon="send"
    const sendIcon = document.querySelector('button mat-icon[fonticon="send"]');
    if (sendIcon) {
      const btn = sendIcon.closest('button');
      if (btn && isVisible(btn)) return btn;
    }

    return null;
  }

  // ── Text insertion (Quill-aware) ──────────────────────────────────────────

  /**
   * Insert text into the Quill editor using the browser's editing pipeline.
   *
   * CRITICAL: We must NOT set innerText/textContent directly — that destroys
   * Quill's internal Delta model and the send button will never enable.
   *
   * Instead we:
   *   1. Focus the editor
   *   2. Select all existing content via Selection API
   *   3. Delete it with execCommand('delete')
   *   4. Insert our text with execCommand('insertText')
   *
   * This goes through the browser's editing stack, which Quill observes via
   * MutationObserver, so its internal model stays in sync.
   */
  async function insertTextIntoQuill(editor, text) {
    // Focus the editor
    editor.focus();
    await sleep(300);

    // Select all content in the editor
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);
    await sleep(100);

    // Delete existing content (the default <p><br></p>)
    document.execCommand('delete', false, null);
    await sleep(100);

    // Insert our text through the editing pipeline
    const inserted = document.execCommand('insertText', false, text);
    log('execCommand insertText result:', inserted);

    if (!inserted) {
      log('execCommand failed. Trying fallback strategies…');
      await insertTextFallback(editor, text);
    }

    // Dispatch synthetic events as additional signal for Angular/Lit
    dispatchInputEvents(editor);

    // Give Quill time to process the mutation
    await sleep(500);

    // Verify text was actually inserted
    const currentText = editor.textContent?.trim();
    if (!currentText || currentText.length < 10) {
      log('Text verification failed. Trying clipboard strategy…');
      await insertViaClipboard(editor, text);
    }
  }

  /**
   * Fallback: Insert text by simulating typing character-by-character.
   * Slower but more reliable for some editor implementations.
   */
  async function insertTextFallback(editor, text) {
    editor.focus();

    // Clear existing content
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('delete', false, null);
    await sleep(100);

    // Type character by character using InputEvent (the most modern approach)
    for (let i = 0; i < text.length; i++) {
      const char = text[i];

      editor.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        composed: true,
        inputType: 'insertText',
        data: char,
      }));

      // Let the browser insert the character
      document.execCommand('insertText', false, char);

      editor.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        cancelable: false,
        composed: true,
        inputType: 'insertText',
        data: char,
      }));

      // Only add delay every N chars to avoid being too slow
      if (i % 20 === 0) await sleep(10);
    }
  }

  /**
   * Last resort: Paste text from a synthetic clipboard event.
   * If even this fails, we insert via DOM manipulation as an absolute
   * last resort (which may not enable the send button).
   */
  async function insertViaClipboard(editor, text) {
    editor.focus();
    await sleep(200);

    // Select all and delete
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('delete', false, null);
    await sleep(100);

    // Create and dispatch a paste event
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);

    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: clipboardData,
    });

    editor.dispatchEvent(pasteEvent);
    await sleep(200);

    // If paste didn't work, use safe DOM insertion as absolute last resort
    const currentText = editor.textContent?.trim();
    if (!currentText || currentText.length < 10) {
      log('All insertion methods failed. Setting content via DOM nodes…');
      // Use safe DOM creation instead of innerHTML to avoid XSS vectors
      editor.replaceChildren();
      const p = document.createElement('p');
      p.textContent = text;
      editor.appendChild(p);
      editor.classList.remove('ql-blank');
      dispatchInputEvents(editor);
    }
  }

  /**
   * Dispatch input-related events to notify Angular/Lit of changes.
   */
  function dispatchInputEvents(el) {
    const opts = { bubbles: true, cancelable: true, composed: true };

    el.dispatchEvent(new InputEvent('input', {
      ...opts,
      inputType: 'insertText',
    }));

    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));

    // Quill uses 'text-change' internally but we can't fire custom Quill events
    // from the content script. The mutation observer inside Quill should handle it.
  }

  // ── Submit / send ─────────────────────────────────────────────────────────

  /**
   * Submit the prompt. If the button is enabled, click it.
   * If still disabled, try pressing Enter on the editor (Gemini supports
   * Enter-to-send via the enterkeyhint="send" attribute).
   */
  async function submitPrompt(editor, sendBtn) {
    const isDisabled = sendBtn.getAttribute('aria-disabled') === 'true';

    if (!isDisabled) {
      // Button is enabled — just click it
      sendBtn.click();
      return;
    }

    // Button is still disabled. Try a few strategies to enable it:
    log('Send button still disabled. Attempting to activate…');

    // Strategy A: Dispatch more input events to trigger re-validation
    dispatchInputEvents(editor);
    await sleep(800);

    // Re-check
    const btn = findSendButton();
    if (btn && btn.getAttribute('aria-disabled') !== 'true') {
      btn.click();
      return;
    }

    // Strategy B: Press Enter on the editor (enterkeyhint="send")
    pressEnterOnEditor(editor);
  }

  /**
   * Simulate pressing Enter on the editor element.
   * The <rich-textarea> has enterkeyhint="send", which means Enter should submit.
   */
  function pressEnterOnEditor(editor) {
    // Find the rich-textarea parent to dispatch on
    const richTextarea = editor.closest('rich-textarea') || editor;

    const enterEventInit = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
      composed: true,
    };

    // Dispatch on the editor
    editor.dispatchEvent(new KeyboardEvent('keydown', enterEventInit));
    editor.dispatchEvent(new KeyboardEvent('keypress', enterEventInit));
    editor.dispatchEvent(new KeyboardEvent('keyup', enterEventInit));

    // Also dispatch on rich-textarea (Angular might listen there)
    if (richTextarea !== editor) {
      richTextarea.dispatchEvent(new KeyboardEvent('keydown', enterEventInit));
      richTextarea.dispatchEvent(new KeyboardEvent('keypress', enterEventInit));
      richTextarea.dispatchEvent(new KeyboardEvent('keyup', enterEventInit));
    }
  }

  // ── Polling / waiting ──────────────────────────────────────────────────────

  /**
   * Wait for a finder function to return a truthy value.
   * Uses MutationObserver + polling for reliability.
   */
  function waitForElement(finderFn, maxWaitMs) {
    return new Promise((resolve, reject) => {
      // Try immediately
      const immediate = finderFn();
      if (immediate) return resolve(immediate);

      let resolved = false;
      const startTime = Date.now();

      // MutationObserver for quick detection
      const observer = new MutationObserver(() => {
        if (resolved) return;
        const el = finderFn();
        if (el) {
          resolved = true;
          observer.disconnect();
          clearInterval(intervalId);
          resolve(el);
        }
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
      });

      // Polling fallback
      const intervalId = setInterval(() => {
        if (resolved) return;

        if (Date.now() - startTime >= maxWaitMs) {
          resolved = true;
          observer.disconnect();
          clearInterval(intervalId);
          reject(new Error(`Element not found after ${maxWaitMs}ms`));
          return;
        }

        const el = finderFn();
        if (el) {
          resolved = true;
          observer.disconnect();
          clearInterval(intervalId);
          resolve(el);
        }
      }, CONFIG.POLL_INTERVAL_MS);
    });
  }

  // ── Utilities ──────────────────────────────────────────────────────────────

  function isVisible(el) {
    if (!el) return false;
    // Fast check: if element has no size, it's not visible
    if (el.offsetWidth === 0 && el.offsetHeight === 0) return false;
    const style = window.getComputedStyle(el);
    return (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.opacity !== '0'
    );
  }

  function getAccessibleLabel(el) {
    return (
      el.getAttribute('aria-label') ||
      el.getAttribute('aria-placeholder') ||
      el.getAttribute('placeholder') ||
      el.getAttribute('title') ||
      el.getAttribute('data-placeholder') ||
      ''
    );
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
})();
