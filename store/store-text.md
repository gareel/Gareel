# Text for the Microsoft Store

What goes in each field in Partner Center. The Store shows plain text, so copy without the `#` headings.

## Description

Gareel needs an AI model to work, and has none built in. Use your ChatGPT plan, an API key from Anthropic, OpenAI or another compatible provider, or a free local model with Ollama. Your provider may charge you for what you use. Running commands in Docker is optional and needs Docker Desktop.

Gareel is a small AI agent for work on your own files. Ask a question, or pick a folder and let it read documents, change code or create files.

You stay in control. Gareel shows what it wants to change and asks first, unless you allow it for a folder. You can undo one step or a whole reply.

There is no Gareel account and no tracking. Your chats stay on your computer, and what you send goes straight to the model you choose.

Gareel uses generative AI. Answers are made live by the model you choose, and can be wrong or inappropriate. Check what matters. To report a bad answer, choose Feedback in the sidebar.

Gareel is open source and still early. Your feedback decides what comes next.

## Short description

A small AI agent for work on your own files. Bring your own model: your ChatGPT plan, an API key or a local model with Ollama. Gareel asks before it changes files, and you can undo it. No account and no tracking.

## Product features

- Chat about images, PDFs, Word files and spreadsheets
- Let the agent read, edit and create files in a folder you pick
- See every change before it happens, and undo a step or a whole reply
- Run commands on your computer, or apart from it in Docker
- Search the web, and share a built-in browser with the agent
- Calculate and make charts with built-in Python
- Teach it recurring tasks with skills, and let it remember what you tell it
- Connect other services through MCP connectors
- Use your ChatGPT plan, an API key or a local model

## Search terms

AI agent, AI assistant, chat, coding agent, local AI, bring your own key, open source

## Pictures

Upload them in this order, each with its caption. They show example data.

1. `1-approve.png`: See each change before it happens, and approve or decline it.
2. `2-chart.png`: Turn a spreadsheet into a chart and a short explanation.
3. `3-document.png`: Ask about a document and get the points that matter.
4. `4-changes.png`: See what changed in a folder, and undo it.

Use `logo-300.png` as the app tile icon.

## Other fields

- Category: Productivity
- Privacy policy: https://github.com/gareel/Gareel/blob/main/PRIVACY.md
- Website: https://gareel.dev
- Support: https://github.com/gareel/Gareel/issues

## Why it needs restricted capabilities

runFullTrust: Gareel is a desktop app made with Electron. It reads and changes files in folders the user picks, and runs commands the user approves or allows.

unvirtualizedResources: Gareel runs developer commands in the user's own projects, which the user approves or allows. Such a command can install a tool, for example with npm install -g, or save a setting in AppData or the registry. Other programs, such as the user's own terminal and code editor, must be able to find these. With virtualization they would only exist inside Gareel, and the commands would seem to work but have no effect. It also keeps the user's chats and settings when the app is uninstalled or when they switch from the version on our website.

## Notes for certification

This app contains live generative AI. The user connects their own model provider. The app includes no model and no key. Without one it opens and all pages can be seen, but it cannot answer.

To test it for free, install Ollama, download a small model that can use tools (for example qwen3:4b), and choose Ollama on the first screen.

To report inappropriate content: Feedback in the sidebar, or /feedback in a chat. Both open a filled-in issue for the developer on GitHub, which needs a free GitHub account.

The app does not install Docker or Ollama. It only links to their websites for users who want them.
