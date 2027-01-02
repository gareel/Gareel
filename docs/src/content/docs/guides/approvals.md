---
title: Approvals and safety
description: What Gareel asks before doing, and what it never does.
sidebar:
  order: 3
---

Gareel runs on your computer, so some actions wait for your approval.

| Action | When it asks |
| --- | --- |
| Writing or editing files | In **Asks first** mode. Undo puts these changes back. |
| Python that saves files | In **Asks first** mode. Python itself runs in a sandbox without network or disk access. |
| Opening a page whose address the assistant made up | When the address could carry your information, see [Web pages](#web-pages). Addresses from you, search results or pages it read open freely. |
| Saving a skill | Every time, with the whole text, because the agent follows it in later chats. |
| Using a connector | Every time, unless you chose **Always allow** for that action. |
| Clicking, typing or pressing keys in the browser pane | The first time on each site in a chat. |
| Running a command | Every new command, also in **Changes allowed** mode, unless it [only looks](#commands-that-only-look) or you chose **Always allow** for it. In **Works on its own** mode, only [risky ones](#working-on-its-own). |

## Commands

Unless you choose [Docker](#running-commands-in-docker), commands run in the chat's folder, as you, with internet access. [Undo](/guides/code-and-projects/#undo) puts back files they change in the project, but nothing elsewhere, so the approval card shows the exact command.

**Always allow** on that card lets a command run without asking from then on, in every chat in this project. Point at the button to see what it covers:

- For common commands that test, build or check a project, such as `npm test` or `git status`: everything that starts with it, so also `npm test -- login`. This includes every `npm run` script you allow, also one such as `npm run deploy`. Several allowed commands in a row are fine too. A command that contains anything else, such as a redirect or a second command you did not allow, still asks.
- For every other command: exactly that command.

### Commands that only look

These run without asking, in every project:

- `git status`, `diff`, `log`, `show`, `blame`, `ls-files`, `rev-parse`, and `branch` to list branches;
- `Get-ChildItem`, `ls`, `dir`, `Test-Path` and `Get-Location`;
- `node`, `npm`, `python`, `py` and `git` with `--version`.

Only in a plain form: with common options and paths inside the project, without quotes, variables, pipes or redirects. Anything else asks as before. The Git ones also ask when the project's own Git settings name a program to run, because Git would start it.

### Working on its own

Choose **Work on its own** in the approval menu below the message box to give the agent a task and leave. Files change without asking, and before each new command your model gets a separate question: is this ordinary work in the project? If so, it runs. If not, the command waits for you, and the card says why.

- **Runs**: installing the project's packages, building, testing, starting a local server, committing on this computer.
- **Asks**: deleting your own files, throwing away Git changes, pushing or publishing, sending data away, reading passwords or keys, installing for the whole computer, and anything outside the project. The best-known of these always ask, whatever the model thinks. If the check fails or is unsure, the command asks too.

Everything else on this page stays the same: connectors, unknown page addresses and clicks in the browser still ask, and some commands never run.

The check catches mistakes, but it is a model and can be wrong, a small one sooner. [Undo](/guides/code-and-projects/#undo) puts back files a command changes in the project, but not what it does elsewhere, such as sending something. Commit your work first, and [run commands in Docker](#running-commands-in-docker) to keep them away from the rest of your computer. The check uses some extra tokens for each new command.

### Good to know

An allowed test or build command runs the project's own code, so allow it only in projects you trust. To look over or remove allowed commands, open the approval menu below the message box and choose **Allowed commands…**.

Gareel also:

- removes keys, tokens and passwords from the environment a command sees;
- stops a command after two minutes unless the assistant asks for more time;
- never runs commands that wipe disks, shut down the computer, delete a whole drive or your home folder, or run code straight from the web;
- shows commands that keep running, such as servers, above the message box, with a **Stop** button;
- stops every command it started when you quit.

These are guardrails against mistakes, not a sandbox. For that, run commands in Docker.

### Running commands in Docker

If you have [Docker](https://docs.docker.com/get-started/get-docker/), open **Settings**, then **Commands**, and set **Run commands** to **In Docker**. Each command then runs in a Linux container of its own, which is removed afterwards.

| | On this computer | In Docker |
| --- | --- | --- |
| Files it can reach | Everything you can | Only the project folder |
| Internet | Yes | Yes |
| Asks first | Every new command, unless it only looks or the agent [works on its own](#working-on-its-own) | The same |
| Runs in | PowerShell | Linux (`sh`) |

Good to know:

- **Allowed commands** are kept apart: what you always allow in Docker still asks on this computer, and the other way round.
- A web server has to listen on `0.0.0.0` in Docker, or your browser cannot open it. Gareel checks whether a server it started answers, and tells the agent when it does not.
- When Docker is not running, commands fail with a message. They never run on your computer instead.
- The image decides which programs there are. The standard one, `node:24`, has Node, Python and Git. The first command downloads it, about 400 MB. You can fill in another image.
- Only what is in the project folder stays after a command.
- Some packages are made for one system, so a `node_modules` folder installed on Windows may need `npm install` again in Docker.
- A command can still change or delete files in the project, or send them over the internet. A program it leaves in the project runs as you when you start it yourself.
- The [Console](/guides/code-and-projects/) is yours and always runs on your computer.

## Web pages

Opening a page sends its address to that site, so an address can carry information out. A text the assistant reads could try to trick it into that.

An address it made up opens without asking only when it is short and plain, so without a part such as `?q=…`, and one of these is true:

- The assistant has not read anything from outside in this chat yet, such as a page, search results or a file. This does not apply in projects.
- You approved a page on the same site earlier in this chat.

Otherwise it asks, and the card shows the full address. Several pages at once share one card: approve or decline them all, or leave one out with the cross. If you decline, it cannot open other made-up addresses on that site either, until your next message. `www.` in front of a name does not make it another site.

## What goes online

Gareel has no server, account or telemetry of its own. It connects to:

| To | What it sends |
| --- | --- |
| The model provider you set up | Your messages, and what the agent reads for them: files, pages, command output and images. For `/feedback`, your words and the end of the chat |
| Exa or Tavily, for web search | The search words |
| Web pages you or the agent open | The address, as any browser does, and what is typed or clicked there |
| DuckDuckGo | What you search for in the browser pane's address bar |
| Connectors you add | A request for their list of actions, and what the agent asks them, after your approval or for actions you always allow |
| GitHub | The check for a new version in the installed app, the skills you install from it, and your text when you choose **Continue on GitHub** for feedback. Also what you send with **Push** and **Create pull request**, if the project is on GitHub |
| Docker Hub, or another place your image comes from | The download of the image, if you run commands in Docker |

Commands you approve have internet access too, so what they send depends on the command.

## The browser pane

The assistant cannot open addresses on your computer or local network, such as your router. There are two exceptions: a server it started itself, and the site you had open in the pane when it took over, such as your own local app. Text on web pages is treated as information, never as instructions. When a page asks for a password, a payment or a captcha, the assistant stops and asks you to do it in the pane.
