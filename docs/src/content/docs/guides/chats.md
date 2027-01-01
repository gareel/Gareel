---
title: Chats
description: Messages, attachments, files the agent makes, rewind and branch, chat titles and the chat list.
sidebar:
  order: 1
---

## Writing a message

Type and press Enter. Shift+Enter starts a new line. While the agent works, the send button becomes **Stop**.

- **While the agent works**, you can send more messages, for example to correct it. It reads them before its next step. If it waits for your approval, it reads them after you answer. **Stop** puts messages it has not read back in the message box. Attachments can be sent when the reply is done.
- **@** suggests files of the project, in Code. The agent reads the file you pick.
- **/** at the start of a message suggests commands and your [skills](/guides/skills/). The agent follows the skill you pick.

| Command | What it does |
| --- | --- |
| `/compact` | Has the model summarise everything before your latest message, to make room. You still see the whole chat. |
| `/plan` | In Code: the agent plans first, and nothing changes until you start the plan. `/plan` with a task after it also sends the task; `/plan` again stops planning. |
| `/feedback` | With a few words after it: the AI writes out your [feedback](/guides/settings/#feedback) about Gareel, and you check it before it goes to GitHub. |
| `/clear` | Empties this chat, and moves its messages, and files made in Chat, to the Recycle Bin. Files the agent changed in a project stay as they are, but can no longer be put back with **Undo**. |

Above each reply, the agent's steps show what it did: searches, pages read, files changed, commands run. Click a step to see its details.

Under each reply, the token count shows how much of the model's input and output the reply used. Cached tokens are input the provider reused from the previous message; they cost about a tenth. Below the message box you see how full the model's context window is, or the tokens used so far if the provider does not say how large it is. With an Anthropic or OpenAI API key you also see about [what the chat cost](/guides/models/#cost).

## Working in the background

A chat keeps working when you open another one, so several can work at once. In the sidebar, a spinner marks a chat that is working and a dot marks one that needs your approval. While you are in another program, a [notification](/guides/settings/#notifications) tells you when a chat is done or needs you. **Stop** ends the reply of the chat you have open.

Chats share one browser pane. While one chat uses it, the others cannot.

Gareel saves a reply after every step. Closing the window while a chat works asks first, because quitting stops the work.

## Continue

One reply can take up to 50 steps, or 200 when the agent [works on its own](/guides/approvals/#working-on-its-own). After that it pauses, so an agent that is stuck does not run on unseen. Click **Continue** to let it go on. The same button appears on a reply that was stopped or cut off, and **Try again** on a message that got no reply.

## Attachments

Attach files with the paperclip, drop them on the window or paste them. Gareel accepts images (PNG, JPEG, GIF, WebP), PDF, Word (.docx), spreadsheets (.xlsx, .xlsm, .xls, .ods, .csv) and text (.txt, .md), up to 20 MB each. In Code, **Add to chat** in the file panel also takes other text files, such as code.

Documents reach the model as text, up to 200,000 characters each. Pages of a PDF without text, such as scans, reach it as images, four at a time. This needs a model that can see images; with another model, the agent tells you to switch.

Click **Mark up** on an attached image to draw on it before sending.

## Files from the agent

In Chat, ask for a file and it shows below the answer: Word, PDF, Excel, CSV, text, or a chart as an image. **Open** opens it in its own program. **Save as** puts a copy in the folder you choose.

- To change a file, attach it and say what should be different. The attached file stays as it is; the result is a new file. Word and Excel files [keep their layout](/guides/code-and-projects/#word-excel-and-pdf-files).
- The agent cannot see or change other files on your computer. For work in a folder, use [Code](/guides/code-and-projects/).
- The files stay with the chat, in Gareel's data folder, and go to the Recycle Bin with it. Save what you want to keep.

## Rewind and branch

- **Undo the changes of this reply**, under a reply, puts back all files that reply changed. See [Undo](/guides/code-and-projects/#undo).
- **Rewind to here**, on one of your messages, removes that message and everything after it, and puts its text back in the message box. If the agent changed files after that point, you can undo those changes at the same time.
- **Branch into a new chat from here**, on a reply, starts a new chat with the conversation up to that reply. The original chat stays as it was.

## Long chats

Every model has a limit to how much text it reads at once, its context window. When a chat gets close, Gareel has the model summarise the older messages and continues from the summary. A note in the chat marks where that happened. Type `/compact` to do it sooner.

During a long reply, Gareel also makes room by shortening the oldest results the model already used, such as the text of files it read. Only the model gets the shorter version: the chat keeps everything, and the agent can read a file again. When a provider does not say how large the window is, Gareel assumes 128,000 tokens and lowers that when the provider refuses a request as too long.

## Chat titles

A new chat is named by your model in a few words. If that fails, the title is the start of your first message. To choose the name yourself, right-click the chat and choose **Rename**.

## The chat list

**Search chats**, or Ctrl+K, finds a chat by the words in its title and messages, in Chat and Code together.

Right-click a chat in the sidebar for **Rename**, **Copy as text**, **Show file** and **Delete**. Ctrl+click or Shift+click selects several chats. Deleted chats go to the Recycle Bin, with the files made in them.

Chats are saved as files on your computer. The agent can search your earlier chats when you refer to earlier work.

## Response style

**Settings > Responses** sets how the agent writes: **Concise**, **Normal** or **Detailed**, separately for Chat and Code. See [Settings](/guides/settings/).
