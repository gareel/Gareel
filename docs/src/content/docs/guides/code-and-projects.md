---
title: Code and projects
description: Working in a folder, the file panel, project instructions, undo, commands, the task list and helpers.
sidebar:
  order: 2
---

In **Code**, the agent works in a project folder: it reads, writes and edits files and runs commands there.

## Projects

**New chat** opens a chat without a project. Choose one in the menu above the question: a recent project, or **Open folder…** to add another. Each project in the sidebar lists its chats; the **+** on a project starts a new chat in it.

Right-click a project and choose **Remove from Projects** to take it off the sidebar. Its chats go to the Recycle Bin; the folder and its files stay on your computer.

## The file panel

In Code, a panel beside the chat shows the project's files. It updates when files change.

- **New file** and **New folder** at the top. A name such as `src/notes.md` creates folders on the way.
- Right-click a file for **Add to chat**, **Cut**, **Copy** and **Delete**. Right-click a folder for **Cut**, **Copy**, **Paste** and **Delete**, or the empty area for **New file**, **New folder** and **Paste**.
- Deleted files go to the Recycle Bin.
- Click a file to open it in the **File** tab of the control pane. Text files open in an editor (**Save** or Ctrl+S); Markdown and HTML show a preview first, with **Edit** to change them. Images show, and PDF, Word and spreadsheet files show their text. Unsaved edits stay while you switch files. An HTML preview runs its scripts but does not load files it links to by a relative path.

## The Console

The **Console** tab of the control pane is your own terminal (PowerShell), opened in the project's folder. Without a project it opens in your home folder.

- Only you type in it. The agent runs its own commands, [with your approval](/guides/approvals/), and does not see the Console.
- Each project has its own. It goes on while you look at another tab or chat, and stops when you quit Gareel.
- Ctrl+C stops a program, or copies when text is selected. Ctrl+V pastes. Type `exit` to close it.

## Instructions for a project

Two faded items at the top of the file panel, with a **+**, add what the agent should know about this folder. Each shows as long as the folder does not have it yet:

- **AGENTS.md**: instructions the agent reads in every chat in this project, such as how to build and test, or conventions to follow. Gareel also reads `CLAUDE.md` when there is no `AGENTS.md`. Other coding agents read the same files.
- **.agents/skills**: skills that only this project uses. See [Skills](/guides/skills/).

## Approving changes

Below the message box, the approval mode decides whether file changes wait for you:

- **Asks first**: every change shows what it will do, with **Approve** and **Decline**.
- **Changes allowed**: the agent edits files without asking.
- **Works on its own**: the agent also runs commands. Your model checks each new one first, and [risky ones ask you](/guides/approvals/#working-on-its-own).

Each change has an **Undo** button that puts the file back. If the file changed again since, undo the later change first. In the first two modes, each new command asks, unless it only looks, such as `git status`, or you chose **Always allow** for it; see [Approvals and safety](/guides/approvals/).

The **Changes** tab of the control pane lists every file this chat changed, as one diff from before its first change to now. **Undo** there puts the file back as it was before the chat; when one step also changed other files, those go back too. **Open** shows the file in the File tab.

### Planning first

Type `/plan` in the message box, alone or with a task after it. The agent then only looks around and shows a plan. Nothing changes until you choose **Start**. The message box shows **Plan mode** meanwhile; click it, or type `/plan` again, to stop planning.

While planning, the agent reads files, searches and reads web pages. Changing files, running commands, using connectors and clicking on web pages are blocked. To change the plan, type what should be different, or choose **Keep planning**. **Start** ends planning, and the approval mode applies again: **Asks first**, **Changes allowed** or **Works on its own**.

### Git

When the project is a Git repository, the **Changes** tab also lists the other files that differ from the last commit, such as what a command changed. Undo does not cover those.

To commit, tick the files, type what changed and choose **Commit**. Files this chat changed are ticked to begin with; others are not, since they can be your own work. Only ticked files are committed, with your own Git name and settings. The agent's own Git commands ask first, as any command does.

**Push** sends the branch's commits with your own Git, which also takes care of signing in. Gareel keeps no GitHub key and never pushes by force. If the remote has commits you do not have, Git refuses, and its message shows.

For a project on GitHub, **Create pull request** then opens GitHub in your browser with the branch filled in.

## Checking its work

After a change, the agent does the smallest check that can prove it worked: it runs the tests that cover the code, or reads a document or spreadsheet back. When it wants to finish without checking, Gareel reminds it once; the steps then show **Gareel asked it to check the result**. Plain text (`.md` and `.txt`) needs no check.

Tests are commands, so a new one still asks first. Choose **Always allow** for the ones you trust. To name the right check for a project, put it in its `AGENTS.md`.

## Commands

The agent can run commands in the project folder, such as installing packages, running tests or starting a development server. Commands that keep running show above the message box with a **Stop** button. Click one to see its output. A server also has a button with its address, which opens it in the Browser tab.

They run on your computer, or [in Docker](/guides/approvals/#running-commands-in-docker) if you choose that.

## Word and PDF files

The agent can read Word, PDF and spreadsheet files in the project folder, and write new Word (.docx) and PDF files with headings, lists, tables and links, but without images.

## Python

In Code, the agent can run Python to calculate, analyse data or make charts. It has numpy, pandas (also for Excel files) and matplotlib; nothing else can be installed. Python runs in a sandbox without network or disk access. It saves files in the project folder only with your approval in **Asks first**; Undo puts them back.

## Images

The agent can open PNG, JPEG, GIF and WebP images in the project folder and look at them, including charts it just made. Click the **Read** step in the chat to see the image it opened. Large PNG and JPEG images are made smaller first; your files stay as they are.

This needs a model that can see images. With a model that cannot, the agent is told the image was left out and goes on without it. Some providers do not say what a model can do; Gareel then tries once, and remembers the answer until you close it.

## The task list

For work with several steps, the agent keeps a task list. It shows above the message box while the agent works, with the item in progress highlighted. When the agent forgets to update it, Gareel reminds it.

## Helpers

The agent can hand a side task to a helper, such as reading through files or researching a question, so its own context stays small. Several helpers can run at once; each shows its steps and its answer in the chat.

Helpers can read but never change anything: they read and search files, search the web, read pages and search earlier chats. They open only addresses that already came up in a search or the chat. A helper stops after 15 steps or 5 minutes, at most 3 run at once, and **Stop** stops them too. Their tokens count towards the reply.
