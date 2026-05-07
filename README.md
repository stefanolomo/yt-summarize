<p align="center">
  <img src="icons/icon128.png" alt="YT Summarize logo" width="96" />
</p>

<h1 align="center">YT Summarize with Gemini</h1>

<p align="center">
  A Chrome extension that sends any YouTube video to Google Gemini for a deep, structured analysis — in one click.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/manifest-v3-blue" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License" />
  <img src="https://img.shields.io/badge/chrome-%3E%3D120-orange" alt="Chrome 120+" />
</p>

---

## How it works

```
YouTube tab  →  Click extension icon  →  Gemini opens  →  Prompt auto-submitted
```

1. **You click** the extension icon while watching a YouTube video.
2. The **background service worker** captures the video URL and opens a new Gemini tab.
3. A **content script** injects a structured analysis prompt into Gemini's editor and submits it automatically.

The prompt asks Gemini to provide:
- An objective summary of the video
- Deep analysis of the underlying topic
- Blind spots and counter-arguments the creator may have missed
- A philosophical reflection on the broader implications
- A metrics table rating bias, sensationalism, rigor, and more

## Installation

Since this extension is not on the Chrome Web Store, you'll need to install it manually:

1. **Clone the repository**
   ```bash
   git clone https://github.com/YOUR_USERNAME/yt-summarize.git
   ```

2. **Open Chrome Extensions page**
   - Navigate to `chrome://extensions/`
   - Enable **Developer mode** (toggle in the top-right corner)

3. **Load the extension**
   - Click **"Load unpacked"**
   - Select the `yt-summarize` folder

4. **Pin it** — Click the puzzle piece icon in Chrome's toolbar and pin "YT Summarize with Gemini" for easy access.

## Usage

1. Navigate to any YouTube video (`youtube.com/watch?v=...`)
2. Click the extension icon in your toolbar
3. A new Gemini tab opens and the analysis prompt is submitted automatically
4. Wait for Gemini to generate the analysis

## Supported URL formats

| Format | Supported |
|:---|:---:|
| `youtube.com/watch?v=...` | ✅ |
| `www.youtube.com/watch?v=...` | ✅ |
| `youtu.be/...` | ❌ (planned) |
| `youtube.com/shorts/...` | ❌ (planned) |
| `youtube.com/live/...` | ❌ (planned) |

## Known limitations

> [!IMPORTANT]
> This extension works by interacting directly with Gemini's web interface DOM. Google can change their UI at any time, which may break the extension. This is inherent to the approach and cannot be fully mitigated.

- **DOM fragility** — The content script uses CSS selectors and aria-labels to find Gemini's input field and send button. If Google updates the Gemini UI, the extension may stop working until updated.
- **Language dependency** — Some DOM selectors reference aria-labels that may differ based on your Google account language settings.
- **Service worker lifecycle** — Chrome may terminate the background service worker before the Gemini tab finishes loading on very slow connections.
- **No customization UI** — The analysis prompt is currently hardcoded. A settings page is planned.

## Project structure

```
yt-summarize/
├── manifest.json      # Extension manifest (MV3)
├── background.js      # Service worker — handles icon click, opens Gemini
├── content.js         # Content script — injects prompt into Gemini's editor
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── LICENSE
└── README.md
```

## Contributing

Contributions are welcome! Here's how to get started:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Load the extension in developer mode (see [Installation](#installation))
4. Make your changes and test them
5. Commit with clear messages (`git commit -m "feat: add youtu.be support"`)
6. Push and open a Pull Request

### Development tips

- Open `chrome://extensions/` and click the reload button (🔄) after making changes
- Check the **Service Worker** console for `background.js` logs (click "Inspect views: service worker" on the extensions page)
- Check the **Gemini tab's** DevTools console for `content.js` logs (filter by `[YT-Summarize]`)
- Content script changes require reloading the Gemini tab after reloading the extension

## Roadmap

- [ ] Settings popup with customizable prompt
- [ ] Support for `youtu.be`, shorts, and live URLs
- [ ] Multi-language prompt support (i18n)
- [ ] Visual feedback when the extension succeeds or fails
- [ ] Persist pending URL via `chrome.storage.session` instead of in-memory
- [ ] Conditional content script injection (only when needed)

## License

[MIT](LICENSE) © Stefano
