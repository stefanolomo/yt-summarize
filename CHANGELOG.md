# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-05-07

### Added
- **Multi-language Support (i18n)**: Added a language toggle (EN/ES) to dynamically update the extension's UI text and set the default system prompt according to the selected language.
- **Prompt Presets**: Added the ability to manage multiple saved system prompts (presets) in the extension popup and easily switch between them.

### Changed
- **UI Simplification**: Removed icons from the main action button and renamed labels for improved clarity.

## [1.0.0] - 2026-05-07

### Added
- **Popup UI** with video thumbnail preview, state-based feedback (ready, processing, done, error), and customizable prompt settings
- **Custom prompt support** — users can edit the analysis prompt template via the popup settings, saved in `chrome.storage.sync`. Use `{{URL}}` as the video URL placeholder
- **Chrome notifications** — visible success/error feedback via badge icon and Chrome notification when the prompt is submitted or fails
- **Expanded URL support** — `youtu.be` short links, `youtube.com/shorts/`, `youtube.com/live/`, and `m.youtube.com`
- **MIT License**
- **README** with installation, usage, architecture, known limitations, and contribution guide
- `.gitignore`
- `CHANGELOG.md`

### Changed
- **Prompt language**: default prompt changed from Spanish to English for broader accessibility (still fully customizable)
- **Storage**: `pendingVideoUrl` moved from in-memory variable to `chrome.storage.session` to survive service worker restarts
- **Content script injection**: changed from declarative (`content_scripts` in manifest) to programmatic (`chrome.scripting.executeScript`) — only injected when there's an active summarization request
- **DOM selectors**: aria-label patterns now support 10+ languages (English, Spanish, German, French, Italian, Dutch, Swedish, Japanese, Korean, Russian)
- **Security**: replaced `innerHTML` fallback with safe DOM manipulation (`createElement`/`textContent`)
- **Logging**: configurable via `CONFIG.DEBUG` flag instead of always-on `console.log`

### Fixed
- Service worker could lose `pendingVideoUrl` if terminated by Chrome before Gemini finished loading
- Content script ran on every Gemini page visit, even without a pending summarization
- Send button selectors only matched Spanish aria-labels
