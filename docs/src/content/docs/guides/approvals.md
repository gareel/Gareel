---
title: Approvals and safety
description: What Gareel asks before doing, and what it never does.
sidebar:
  order: 3
---

Gareel runs on your computer, so some actions wait for your approval.

| Action | When it asks |
| --- | --- |
| Writing or editing files | In **Asks first** mode. Undo puts changes back. |
| Python that saves files | In **Asks first** mode. Python itself runs in a sandbox without network or disk access. |
| Opening a page whose address the assistant made up | When the address could carry your information, see [Web pages](#web-pages). Addresses from you, search results or pages it read open freely. |
| Using a connector | Every time. |
| Clicking, typing or pressing keys in the browser pane | The first time on each site in a chat. |
| Running a command | Every new command, also in **Changes allowed** mode, unless you chose **Always allow** for it. |

## Commands

Commands run in the chat's folder, as you, with internet access. Undo cannot put back what they change, so the approval card shows the exact command.

**Always allow** on that card lets a command run without asking from then on, in every chat in this project. The card says what it covers:

- For common commands that test, build or check a project, such as `npm test` or `git status`: everything that starts with it, so also `npm test -- login`. Several allowed commands in a row are fine too. A command that contains anything else, such as a redirect or a second command you did not allow, still asks.
- For every other command: exactly that command.

An allowed test or build command runs the project's own code, so allow it only in projects you trust. To look over or remove allowed commands, open the approval menu below the message box and choose **Allowed commands…**.

Gareel also:

- removes keys, tokens and passwords from the environment a command sees;
- stops a command after two minutes unless the assistant asks for more time;
- never runs commands that wipe disks, shut down the computer, delete a whole drive or your home folder, or run code straight from the web;
- shows commands that keep running, such as servers, above the message box, with a **Stop** button;
- stops every command it started when you quit.

These are guardrails against mistakes, not a sandbox.

## Web pages

Opening a page sends its address to that site, so an address can carry information out. A text the assistant reads could try to trick it into that.

An address it made up opens without asking only when it is short and plain, so without a part such as `?q=…`, and one of these is true:

- The assistant has not read anything from outside in this chat yet, such as a page, search results or a file. This does not apply in projects.
- You approved a page on the same site earlier in this chat.

Otherwise it asks, and the card shows the full address.

## What goes online

Gareel has no server, account or telemetry of its own. It connects to:

| To | What it sends |
| --- | --- |
| The model provider you set up | Your messages, and what the agent reads for them: files, pages, command output and images |
| Exa or Tavily, for web search | The search words |
| Web pages you or the agent open | The address, as any browser does, and what is typed or clicked there |
| DuckDuckGo | What you search for in the browser pane's address bar |
| Connectors you add | What the agent asks them, after your approval |
| GitHub | The check for a new version in the installed app, and the skills you install from it |

Commands you approve have internet access too, so what they send depends on the command.

## The browser pane

The assistant cannot open addresses on your computer or local network, such as your router, except a server it started itself. Text on web pages is treated as information, never as instructions. When a page asks for a password, a payment or a captcha, the assistant stops and asks you to do it in the pane.
