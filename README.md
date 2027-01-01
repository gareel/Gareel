# Gareel

A small desktop AI agent for work on your own files. You bring the model: Gareel has no default provider, no account and no telemetry.

**[gareel.dev](https://gareel.dev)**

![A new chat in Gareel, using a local Ollama model](.github/screenshot.webp)

**[Download Gareel for Windows](https://get.microsoft.com/installer/download/9MTL3J7TBHJ8)**. It installs from the [Microsoft Store](https://apps.microsoft.com/detail/9mtl3j7tbhj8), which also keeps it up to date.

Without the Store, or when programs the agent installs with `npm install -g` must also work in your own terminal: use `Gareel-Setup-<version>.exe` from the [newest version on GitHub](https://github.com/gareel/Gareel/releases/latest). That installer is not signed yet, so Windows may warn about an unknown publisher: choose **More info > Run anyway**.

Gareel is early. It is developed and tested on Windows.

## What it does

- **Chat**: talk to a model, attach images, PDFs, Word files and spreadsheets, and get finished files back.
- **Code**: give a chat a project folder. The agent reads, edits and creates files there, also Word, Excel and PDF, runs commands, and you approve changes or allow them per folder.
- **Undo**: puts back what a step or a whole reply changed in the project, also by a command. The Changes tab shows what a chat changed.
- **Own copy**: a chat can work in its own copy of a Git project, on its own branch, so several can work at once.
- **Browser**: a built-in browser that you and the agent share.
- **Python**: the agent runs Python in a sandbox without network or disk access.
- **Skills and memory**: instructions for recurring tasks ([Agent Skills](https://agentskills.io)) and a plain `MEMORY.md`.
- **Connectors**: MCP servers, hosted or local.

## Principles

1. **Lightweight.** A small codebase. No daemon, database, Docker or account.
2. **Bring your own key.** Anthropic or any OpenAI-compatible endpoint. Or go without a key: with your ChatGPT plan, or a local model in Ollama. Keys and sign-ins are stored encrypted by the operating system.
3. **No server of ours.** Gareel connects only to the model, web search, pages and connectors you or the agent use, and to GitHub for updates and skills. [What goes online](docs/src/content/docs/guides/approvals.md#what-goes-online) lists it all.
4. **Human in control.** Changes to files and commands wait for your approval unless you allow them for a folder.
5. **Plain files.** Chats, settings and memory are readable files in the app's data folder.

## Run it from source

You need [Node.js](https://nodejs.org/) 22 or newer.

```
npm install
npm run dev
```

`npm install` also downloads the Python runtime (Pyodide) and a few Python packages into `resources/python`.

Then open **Models** in the app and connect a provider.

## Develop

| Command | Does |
| --- | --- |
| `npm run dev` | Starts the app. UI changes reload; changes in `src/main` need a restart |
| `npm run typecheck` | Checks types |
| `npm test` | Runs the tests in `tests` |
| `npm run format` | Formats `src`, `scripts` and `tests` with Prettier |
| `npm run build` | Type-checks and builds into `out` |
| `npm run dist` | Builds the Windows installer into `dist` |
| `npm run update-connectors` | Refreshes the connector catalog |

Where things are:

- `src/main`: the Electron main process. It runs the agent and a local server on `127.0.0.1` that the window talks to.
- `src/renderer`: the window, in React with Tailwind.
- `src/renderer/src/components/ui` and `components/ai-elements`: components copied in from [shadcn/ui](https://ui.shadcn.com) and [AI Elements](https://elements.ai-sdk.dev).
- `docs`: the user guide, a [Starlight](https://starlight.astro.build) site. Run it with `npm install` and `npm run dev` inside `docs`; this needs Node.js 22.23.4 or newer. The agent reads the same pages to answer questions about Gareel.

Built with [Electron](https://www.electronjs.org), [electron-vite](https://electron-vite.org) and the [AI SDK](https://ai-sdk.dev).

## Build the installer

`npm run dist` makes `dist/Gareel-Setup-<version>.exe`. It installs for the current user, without administrator rights. The settings are in `electron-builder.yml`.

- It puts the licences of the packages inside it in `THIRD-PARTY-LICENSES.txt`, next to the installed app.
- The installed app and `npm run dev` share one data folder, `%APPDATA%\gareel`, and only one of them runs at a time.
- Uninstalling keeps that folder, with your chats and settings.
- `npm run dist:store` makes the package for the Microsoft Store, `dist/Gareel-Store-<version>.appx`. That version keeps its data in `%USERPROFILE%\.gareel`, because Windows deletes what a Store app saves in AppData when you uninstall it.
- The installed app updates itself from this project's GitHub releases. [CONTRIBUTING.md](CONTRIBUTING.md#release-a-version) explains how to make one.
- The build puts the parts of packages that Gareel uses in its own code, so packages go in `devDependencies`. Only the few that must stay files of their own go in `dependencies`: a native module, ripgrep, Pyodide and the updater.

## Contribute

Changes go through a branch and a pull request. [CONTRIBUTING.md](CONTRIBUTING.md) has the steps.

Found a security problem? Report it privately, as [SECURITY.md](SECURITY.md) explains.

## Notes

- The `xlsx` package installs from SheetJS's own site, because current versions are not published on npm.
- The connector catalog is generated from Docker's MCP registry (MIT). Service names and logos belong to their owners.

## Licence

[Apache 2.0](LICENSE). It grants no trademark rights to the Gareel name.
