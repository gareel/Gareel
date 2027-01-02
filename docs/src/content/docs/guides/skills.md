---
title: Skills
description: Teaching the agent how to do specific tasks, for all chats or one project.
sidebar:
  order: 5
---

A skill is a set of instructions for one kind of task, such as writing meeting notes in your format or releasing your app. Gareel uses the [Agent Skills](https://agentskills.io) format, so skills work across agents that support it.

Every chat sees each skill's name and description. The agent loads the full instructions only when a task matches, so many skills cost little. To ask for one yourself, type **/** at the start of a message and pick it.

## Your skills

Open **Skills** in the sidebar:

- **Suggested** lists ten widely used skills, such as tidying a folder, meeting notes and reviewing code. Choose **+** to read one and add it. They are made by others and come from GitHub, in a fixed version.
- **New skill** opens an editor for its `SKILL.md`. It needs a `name` and a `description`; the description tells the agent when to use it.
- **Add from GitHub** installs a skill from a public repository: enter `owner/repo` or a link to a skill folder. You see it before adding it. Gareel warns when a skill contains scripts: in Code the agent can run those as commands, so add such a skill only if you trust its maker.
- Deleting a skill moves it to the Recycle Bin.

## Let the agent write one

When a chat went well, type "make a skill of this", or start a message with **/create-skill** and say what the skill should do. The agent writes the name, when to use it and the steps. You read the text and choose **Approve**; only then is it saved. Ask it to change one of your skills in the same way.

## Skills for one project

Skills in a project's `.agents/skills` folder apply only to chats in that project. Add the first one with the **+** on `.agents/skills` in the file panel. For the next one, choose **New file** and enter `.agents/skills/<name>/SKILL.md`. A project skill wins over one of yours with the same name.

## Writing a good skill

- Write the description as when to use it: "Use when the user asks for meeting notes."
- Keep `SKILL.md` short. Put long reference material in other files in the skill's folder; the agent reads them when needed.

## Built in

Gareel has two built-in skills:

- **using-gareel**: this documentation. The agent reads it when you ask how something in Gareel works.
- **create-skill**: how to write a good skill.
