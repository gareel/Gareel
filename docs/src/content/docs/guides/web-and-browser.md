---
title: Web and browser
description: Web search, reading pages and the browser in the control pane.
sidebar:
  order: 8
---

## Web search and pages

The agent can search the web and read pages, in Chat and in Code. Search uses **Exa** or **Tavily**, free up to a limit. Choose one, or add a key for more searches, in [**Settings > Web search**](/guides/settings/#web-search).

The agent opens addresses that come from you, from search results or from pages it read. An address it made up waits for [your approval](/guides/approvals/#web-pages) when it could carry your information, so it cannot send your information to a site of its choosing.

## The control pane

The button at the top right opens the control pane, where you choose **Browser** or **Console**. The [**Console**](/guides/code-and-projects/#the-console) tab is your own terminal. The **Browser** tab is a browser you share with the agent: it can open pages, click, type and scroll there, and you can take over at any time. The pane switches to it when the agent works in the browser. The **Changes** and **File** tabs are described in [Code and projects](/guides/code-and-projects/).

- The agent can look at the page as a picture, so it can check the layout, colours and drawings of a page it builds. This needs a model that can see images, and the pane has to be visible. Each picture costs extra tokens.
- Clicking, typing or pressing keys asks for your approval the first time on each site in a chat.
- Text on web pages is information for the agent, never instructions.
- When a page asks for a password, a payment or a captcha, the agent stops and asks you to do it.
- It cannot open addresses on your computer or local network, except a server it started itself. If you have a local site open in the pane, such as your own app, it can work on that site.
- Sign-ins in the pane stay there, apart from your normal browser. Downloads are blocked, and so are requests of sites for your camera, microphone or location.
