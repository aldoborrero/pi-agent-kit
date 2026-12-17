# pi-agent-kit

Aggregator package for the `@aldoborrero/pi-*` Pi extensions.

Install with:

```bash
pi install npm:@aldoborrero/pi-agent-kit
```

The package imports and activates the bundled extension factories from their npm packages so a single install enables the toolkit.

## Bundled external extensions

The bundle directly activates these pinned upstream factories (npm dependencies
are not automatically activated by Pi):

| Capability | Package | Entry |
| --- | --- | --- |
| Structured questions | `@juicesharp/rpiv-ask-user-question@2.12.0` | package export |
| Web search and extraction | `pi-web-access@0.35.0` | `dist/index.js` |
| Notifications | `@bacnh85/pi-notify@0.1.8` | `extensions/index.js` |
| Local voice dictation | `@earendil-works/pi-voice@0.2.0` | `index.ts` |
| Background processes (Linux and macOS) | `@aliou/pi-processes@0.14.0` | process manager, logs overlay, and dock |

The kit loads official Pi Voice instead of the local `@aldoborrero/pi-voice`. Open `/voice-settings` to choose and download a model, then use `/voice` or `Ctrl+Alt+Z` to dictate.

Use `/ps` to inspect background jobs. Do not separately install `@aliou/pi-processes` alongside the kit. The kit supplies its own manager so process launches honor the same OS sandbox as `bash`.

The question, web and notification extensions replace the former local factories, whose sources were removed
from the repository. Do not also load the replacements as standalone Pi packages. The question tool is now
`ask_user_question`; fetching uses `fetch_content` instead of `web_fetch`.
On Linux install `libnotify` (`notify-send`) for desktop delivery.
