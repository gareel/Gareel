---
title: Getting started
description: Install Gareel, connect a model and start your first chat.
---

## Install Gareel

Gareel runs on Windows.

1. [Download Gareel](https://get.microsoft.com/installer/download/9MTL3J7TBHJ8) and open the file. It comes from Microsoft.
2. It gets Gareel from the Microsoft Store and installs it.

You can also install it from its [page in the Microsoft Store](https://apps.microsoft.com/detail/9MTL3J7TBHJ8). The Store keeps Gareel up to date. Uninstalling keeps your chats and settings.

### Install from GitHub

Choose this version when your computer blocks the Store, or when the agent should install programs that you also use outside Gareel.

1. Open the [newest version on GitHub](https://github.com/gareel/Gareel/releases/latest).
2. Under **Assets**, download `Gareel-Setup-<version>.exe` and open it.
3. This installer is not signed yet, so Windows may warn about an unknown publisher. Choose **More info**, then **Run anyway**.

This version updates itself. Uninstalling keeps your chats and settings here too.

### How the two versions differ

They do the same, with two differences:

- **Their data is in different places.** The Store version keeps chats and settings in the folder `.gareel` in your user folder, the version from GitHub in `%APPDATA%\gareel`. The first time the Store version starts, it copies those of the version from GitHub, if you have that. After that the two do not share chats. A chat that works in [its own copy of a project](/guides/code-and-projects/#a-chats-own-copy) is best finished first in the version where you started it.
- **In the Store version, programs you install with a command may stay inside Gareel.** Windows keeps new files in AppData and changes in the registry apart for a Store app, and deletes them when you uninstall it. After `npm install -g`, for example, the program works in Gareel but your own terminal does not find it. Install such programs in your own terminal, or use the version from GitHub. Files in your projects are not affected.

## Connect a model

Gareel needs an AI model to work with, and has none built in. The first time you start it, it asks which one. Later you find the same under **Models** in the sidebar.

### Use my ChatGPT plan

If you already pay for ChatGPT, Gareel can use that plan. You need no key.

1. Choose **Continue with ChatGPT**. Your browser opens at OpenAI.
2. Sign in there and allow Gareel to use your plan. Then go back to Gareel.

What Gareel uses counts toward your plan's limits.

### Try a free model

[OpenRouter](https://openrouter.ai) offers models of many companies, some of them free. You need an account there, but no payment details.

1. Choose **Sign in with OpenRouter**. Your browser opens at OpenRouter.
2. Sign in or make an account there, and allow Gareel. Then go back to Gareel.

OpenRouter allows 50 free requests a day, and one task takes several. The company that runs a free model may keep what you send and train on it, so don't use it for private files.

### Use an API key

A key lets Gareel use a provider's models. You pay the provider for what you use, so you may need to buy credit there first.

1. Choose **Anthropic**, **OpenAI** or **OpenRouter**. **Other** is for any other service with an OpenAI-compatible API, and also asks for its **Endpoint URL**.
2. No key yet? **Get a key** opens the provider's page where you create one.
3. Paste it under **API key**. Gareel then loads the models the key can use.
4. Choose one under **Model**, then **Save**. You can switch models in every chat.

### Run a model on my computer

Free, and without a key. Your computer does the work, so it needs a good graphics card to be quick.

1. Choose **Ollama**. If you do not have it, **Get Ollama** opens its download page. Install it, start it and choose **Try again**.
2. No models yet? Choose **Add model** and download the one marked **Best fit**.
3. Choose **Connect**.

See [Models](/guides/models/) for more.

## Try an example

Above the message box are three tasks to start with. Choosing one fills in the message; you send it with Enter. They are gone once you have a chat.

- **Compare three apps**: the agent searches the web and compares what it finds.
- **Summarize a document**: choose a file to go with it, such as a PDF or Word document.
- **Explain a folder**: choose a folder. The agent reads what is in it.

The first time you use a folder, Gareel asks how to handle changes in it: **Ask before each change** or **Allow changes**. You can switch this below the message box at any time.

## Chat or Code

The switch at the top of the sidebar picks what a new chat can do:

- **Chat**: answers, research and questions about files you attach. It can make new files for you, and does not touch the ones on your computer.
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
| Ctrl+B | Show or hide the sidebar |
| Ctrl+S | Save the file you edit in the File tab |

The first five do not work while you type in the Console, or while a window or menu is open.

## Run it from the source code

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
npm install
npm run dev
```

`npm install` also downloads the Python runtime that Gareel uses to run code.

To build the installer yourself, run `npm run dist`. It ends up in the `dist` folder. Chats and settings are the same as in the installed app.

## Next

- [Approvals and safety](/guides/approvals/): what Gareel asks before doing.
- [Skills](/guides/skills/) and [Memory](/guides/memory/): teach the agent how you work.
- [Connectors](/guides/connectors/): give it access to other services.
