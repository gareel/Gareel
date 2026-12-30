---
title: Connectors
description: Giving the agent access to other services and programs through MCP.
sidebar:
  order: 7
---

Connectors give the agent tools from other services, such as your calendar, a database or an issue tracker. They use the [Model Context Protocol](https://modelcontextprotocol.io) (MCP).

## Add a connector

Open **Connectors** in the sidebar. **Suggested** lists common connectors you can search and add. To add another, choose **Add connector**:

- **Server address**: the URL of a remote MCP server, such as `https://mcp.example.com/mcp`. It must start with `https://`, unless it runs on this computer, and use MCP's current connection type (Streamable HTTP), not the older SSE. If the service has you sign in, leave the key empty and choose **Sign in**.
- **Program on this computer**: the command from the connector's instructions, such as `npx -y @modelcontextprotocol/server-memory`. Put keys it needs under **Settings** as `NAME=value` lines; they are stored encrypted. Such a program runs as you and can reach everything you can, so add only what you trust.

The switch turns a connector off without removing it.

A connector that cannot be reached shows why. The agent is told which connectors failed, so it can tell you.

## Many actions

Up to 10 actions, from all connectors together, go to the model in full with every message. With more, it gets only their names and looks an action up when it needs it. That uses fewer tokens, at the cost of an extra step. To keep the list short, turn off connectors you do not use.

## Approvals

Every connector action waits for your approval, because it can read or change things in another service. The approval card shows what it sends. Gareel does ask each connector that is on for its list of actions without your approval, at the start of a reply and when you open **Connectors**.

**Always allow** runs that one action without asking from then on, in every chat and whatever it sends. Use it for actions that only read, such as searching your issues. To take it back, open **Connectors** and click **without asking** under the connector's name. Removing a connector also removes what you allowed for it. While the agent [plans first](/guides/code-and-projects/#planning-first), connectors stay off.
