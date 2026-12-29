---
title: Memory
description: What the agent remembers between chats, and how to change it.
sidebar:
  order: 6
---

The agent keeps a short memory that it sees in every chat: lasting facts and preferences, such as "Prefers British spelling" or "Works on a chess app in TypeScript".

## How it fills

The agent adds a line, without asking first, when you state a lasting preference or fact, or ask it to remember something. It changes or removes lines that turn out wrong or out of date. Details of one task are not saved; they stay in that chat, and the agent can search earlier chats when you refer to them.

Memory holds at most 3,000 characters, so it stays cheap to include in every chat. When it is full, the agent combines or removes lines before adding.

## Change it yourself

Open **Memory** in the sidebar to see every line. **Add memory** adds a line, **Edit** changes one and **Forget** removes it. **Edit all** opens the whole text.

Memory is a plain file, `MEMORY.md`, in Gareel's data folder.
