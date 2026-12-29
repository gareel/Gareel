---
title: Models
description: Adding API keys, choosing a model and what each provider supports.
sidebar:
  order: 4
---

Gareel has no built-in model and no account. You bring a key from a model provider, and you pay that provider for what you use.

## Add a provider

Open **Models** and choose **Add API key**:

- **Anthropic**: your Anthropic API key. Gareel lists the models the key can use.
- **OpenAI-compatible endpoint**: a base URL such as `https://openrouter.ai/api/v1`, a key and a model. This covers OpenAI, OpenRouter, Ollama and other services with the same API.

## Choose a model

The model menu below the message box shows a shortlist, with the rest under **More models**. With several providers, each has its own submenu.

The shortlist starts as the newest model of each Claude family. For other providers it is the whole list, or only the model in use when there are more than ten. To choose the shortlist yourself, open **Models**, click the provider and switch models on or off. **Reset** goes back to the automatic list.

Keys are stored encrypted with your operating system's key store and only sent to the provider they belong to.

## Prompt caching

Providers charge less for input they have seen before. Gareel keeps the start of each chat the same from message to message, so providers can reuse it:

- Anthropic: Gareel turns caching on for every chat.
- OpenAI, DeepSeek, Gemini and most others cache on their own.

The token count under a reply shows how much input was cached.
