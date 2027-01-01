---
title: Settings
description: Appearance, response style, commands, notifications, web search and updates.
sidebar:
  order: 9
---

Open **Settings** at the bottom of the sidebar.

## Appearance

- **System**, **Light** or **Dark**.
- The accent colour: **Amber** or **Blue**.

## Responses

The response style sets how the agent writes, separately for **Chat** and **Code**:

- **Concise**: the point first, no filler.
- **Normal**: as the model answers by default.
- **Detailed**: reasoning, context, examples and caveats.

Point at a style in the list to see the exact instruction it adds. **Normal** adds none. A change reaches running chats at their next message.

## Commands

**Run commands** sets where the agent's commands run:

- **On this computer**: as you, so a command can reach everything you can.
- **In Docker**: each command gets its own Linux container with only the project folder in it, and internet access. Files outside the project stay out of reach.

Either way, a new command waits for your approval, unless it only looks. **Docker** shows whether it is running, and **Image** sets which programs a command can use. See [Running commands in Docker](/guides/approvals/#running-commands-in-docker).

## Notifications

When a chat finishes, fails, pauses or needs your approval while Gareel is not in front, Windows shows a notification. Click it to open that chat. Stopping a reply yourself shows none.

A notification shows the chat's title, but not the reply. Turn the switch off to get none.

If none appear, check that Windows allows notifications for Gareel and that **Do not disturb** is off.

## Web search

Choose which service the agent searches with: **Exa** or **Tavily**. Both work without a key, up to a free limit.

When that limit is reached, switch to the other service or add a key. Both give one for free, through **Get a key**.

## Updates

The Microsoft Store updates the version you got there. The rest of this section is about the version from GitHub.

It looks for a new version on GitHub shortly after it starts and every few hours, and downloads it in the background. When it is ready, **Restart to update** shows at the bottom of the sidebar. Gareel never restarts by itself: the new version installs when you click that button or quit Gareel. If a chat is still working, it asks first.

**Updates** shows the version you have. **Check now** looks for a new one right away.

A copy that runs from the source code does not update itself.

## Feedback

**Feedback**, above Settings, is for problems and ideas about Gareel itself. Type what happened or what would be better, and choose **Continue on GitHub**. Your browser opens a new issue with your text and the versions of Gareel and Windows. Add a screenshot if you like, and submit it with your GitHub account.

In a chat, `/feedback` with a few words after it does the same, but the AI writes it out for you, in English. For that, your model provider gets your words and the end of the chat, to see what you mean. The AI is told to leave out private details. Check the text in the window before you continue.

If Gareel itself crashes, its window says **Something went wrong** and shows the error. **Reload** starts the window again; your chats are saved. **Report a problem** opens an issue with the error, without your chats.

Issues are public, so leave out keys and private text. **Continue on GitHub** already sends the text to GitHub, to fill in the page; the issue is only made when you submit it.
