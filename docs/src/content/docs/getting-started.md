---
title: Getting started
description: Install Gareel, connect a model and start your first chat.
---

## Install Gareel

Gareel runs on Windows.

1. Open the [newest version on GitHub](https://github.com/gareel/Gareel/releases/latest).
2. Under **Assets**, download `Gareel-Setup-<version>.exe` and open it.
3. The installer is not signed yet, so Windows may warn about an unknown publisher. Choose **More info**, then **Run anyway**.

Gareel updates itself after that. Uninstalling keeps your chats and settings.

## Run it from the source code

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
npm install
npm run dev
```

`npm install` also downloads the Python runtime that Gareel uses to run code.

To build the installer yourself, run `npm run dist`. It ends up in the `dist` folder. Chats and settings are the same as in the installed app.

## Add a model

Gareel has no built-in model. Connect your own:

1. Open **Models** in the sidebar.
2. Choose **Add API key**.
3. Pick a provider:
   - **Anthropic**: paste your Anthropic API key.
   - **OpenAI-compatible endpoint**: enter the base URL, the model name and the key. This works for OpenAI, OpenRouter and other services that speak the same API.

Or run a model on your own computer: under **Models > Local models**, connect [Ollama](/guides/models/#local-models). No key needed.

Gareel stores keys encrypted with your operating system's key store. See [Models](/guides/models/) for more.

## Chat or Code

The switch at the top of the sidebar picks what a new chat can do:

- **Chat**: answers, research and documents. It does not touch the files on your computer.
- **Code**: the agent works in a project folder. It reads and changes files and runs commands there.

Type a message and press Enter. In Code, first choose a project folder in the menu above the question. See [Chats](/guides/chats/) and [Code and projects](/guides/code-and-projects/).

## Shortcuts

| Keys | What it does |
| --- | --- |
| Ctrl+K | Search chats |
| Ctrl+1 | Models |
| Ctrl+2 | Connectors |
| Ctrl+3 | Skills |
| Ctrl+4 | Memory |

They do not work while you type in the Console.

## Next

- [Approvals and safety](/guides/approvals/): what Gareel asks before doing.
- [Skills](/guides/skills/) and [Memory](/guides/memory/): teach the agent how you work.
- [Connectors](/guides/connectors/): give it access to other services.
