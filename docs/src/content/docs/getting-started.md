---
title: Getting started
description: Run Gareel, connect a model and start your first chat.
---

There is no download yet. Run Gareel from the source code, or build the Windows installer from it.

## Run Gareel

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
npm install
npm run dev
```

`npm install` also downloads the Python runtime that Gareel uses to run code.

To install Gareel like any other Windows program, run `npm run dist` and open the installer it makes in the `dist` folder. Chats and settings are the same either way, and uninstalling keeps them.

## Add a model

Gareel has no built-in model. Connect your own:

1. Open **Models** in the sidebar.
2. Choose **Add API key**.
3. Pick a provider:
   - **Anthropic**: paste your Anthropic API key.
   - **OpenAI-compatible endpoint**: enter the base URL, the model name and the key. This works for OpenAI, OpenRouter, local servers such as Ollama, and other services that speak the same API.

Gareel stores keys encrypted with your operating system's key store. See [Models](/guides/models/) for more.

## Chat or Code

The switch at the top of the sidebar picks what a new chat can do:

- **Chat**: answers, research and documents. It does not touch the files on your computer.
- **Code**: the agent works in a project folder. It reads and changes files and runs commands there.

Type a message and press Enter. In Code, first choose a project folder in the menu above the message box. See [Chats](/guides/chats/) and [Code and projects](/guides/code-and-projects/).

## Next

- [Approvals and safety](/guides/approvals/): what Gareel asks before doing.
- [Skills](/guides/skills/) and [Memory](/guides/memory/): teach the agent how you work.
- [Connectors](/guides/connectors/): give it access to other services.
