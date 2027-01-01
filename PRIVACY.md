# Privacy policy

For Gareel, the desktop app by 9FJ Studio. Last changed: 1 January 2027.

**In short:** Gareel runs on your computer. 9FJ Studio has no server for it, asks for no account, and receives none of your chats, files or keys. What leaves your computer goes straight to the services you choose, such as your model provider.

## What stays on your computer

Gareel keeps this in its data folder, `%APPDATA%\gareel`, or `.gareel` in your user folder for the version from the Microsoft Store:

- your chats, with what you attached, what the agent read for them and the files it made in Chat;
- your settings, memory and skills;
- copies of files the agent changed, so you can undo it, and of project files, to see what a command changed;
- the keys you enter and your sign-ins to connectors and ChatGPT, encrypted with Windows. For ChatGPT that includes your name and email address;
- cookies and other data of sites you open in the built-in browser.

## What leaves your computer

| To | What | When |
| --- | --- | --- |
| The model provider you set up, such as Anthropic, OpenAI or OpenRouter | Your messages, instructions and memory, and what the agent reads: files, web pages, command output and images | When you chat. With a local model, such as in Ollama, this stays on your computer |
| OpenAI | Your sign-in | When you use your ChatGPT plan |
| Exa or Tavily | The search words, and your key if you added one | When the agent searches the web |
| Websites | The address, and what is typed or clicked there | When you or the agent open a page |
| DuckDuckGo | Your search words | When you search in the address bar of the built-in browser |
| Connectors you add | What the agent asks them | When the agent uses them, and to get their list of actions |
| GitHub | A request for a new version | In the version from GitHub, when it starts and every few hours. The Microsoft Store updates its own version |
| GitHub | A request for a skill, or your project's changes | When you install a skill, push or create a pull request |
| Docker Hub, or another place you choose | A request for an image | When you run commands in Docker |

Commands the agent runs can use the internet too. What they send depends on the command.

These services see your IP address, as with any connection, and handle what they get under their own privacy policies. Gareel sends nothing for advertising or statistics.

## Feedback and crashes

Nothing is sent by itself. **Feedback** and the error screen open a page on GitHub with the text filled in. You see it first and decide whether to submit it. An issue on GitHub is public and shows your GitHub name.

With `/feedback`, your model provider writes that text from your words and the end of the chat.

9FJ Studio uses what you submit only to improve Gareel.

## The Microsoft Store and GitHub

When you download Gareel, Microsoft or GitHub handles that under its own privacy policy. They show 9FJ Studio totals, such as the number of downloads. The Microsoft Store can also show crash reports from Windows, depending on your Windows settings.

## Your choices

- **See your data:** open the data folder. Chats, settings and memory are readable files; keys and sign-ins are encrypted.
- **Delete a chat:** right-click it and choose **Delete**. It goes to the Recycle Bin with the files made in it, and its undo copies are deleted.
- **Remove a key or sign-in:** remove the provider under **Models**, or the connector under **Connectors**.
- **Delete everything:** quit Gareel and delete the data folder. Uninstalling does not delete it. The version from the Microsoft Store copies what it finds of the version from GitHub at its first start, so if you used both, delete both folders.
- **Data at a service:** ask that service.

Copies of project files are deleted at a start of Gareel once the project has not been used for a month.

## Children

Gareel is not made for children.

## Changes

A new version of this policy appears on this page. [Its history](https://github.com/gareel/Gareel/commits/main/PRIVACY.md) shows every change.

## Questions

Ask on [GitHub](https://github.com/gareel/Gareel/issues). That page is public, so leave out personal information. For something private, use [a private report](https://github.com/gareel/Gareel/security/advisories/new).
