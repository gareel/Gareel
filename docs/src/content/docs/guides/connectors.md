---
title: Connectors
description: Giving the agent access to other services and programs through MCP.
sidebar:
  order: 7
---

Connectors give the agent tools from other services, such as your calendar, a database or an issue tracker. They use the [Model Context Protocol](https://modelcontextprotocol.io) (MCP), so any MCP server works.

## Add a connector

Open **Connectors** in the sidebar. **Suggested** lists common connectors you can search and add. To add another:

- **Server address**: the URL of a remote MCP server, such as `https://mcp.example.com/mcp`. If the service has you sign in, leave the key empty and choose **Sign in**.
- **Program on this computer**: the command from the connector's instructions, such as `npx -y @modelcontextprotocol/server-memory`. Put keys it needs under **Settings** as `NAME=value` lines; they are stored encrypted.

A connector that cannot be reached shows why. The agent is told which connectors failed, so it can tell you.

## Approvals

Every connector action waits for your approval, because it can read or change things in another service. The approval card shows what it sends.
