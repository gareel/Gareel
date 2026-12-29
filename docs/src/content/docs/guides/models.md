---
title: Models
description: Adding API keys or local models, choosing a model and what each provider supports.
sidebar:
  order: 4
---

Gareel has no built-in model and no account. You bring a key from a model provider, and you pay that provider for what you use. Or you run a model on your own computer with [Ollama](#local-models), without a key.

## Add an API key

Open **Models > API keys** and choose **Add API key**:

- **Anthropic**: your Anthropic API key. Gareel lists the models the key can use.
- **OpenAI-compatible endpoint**: a base URL such as `https://openrouter.ai/api/v1`, a key and a model. This covers OpenAI, OpenRouter and other services with the same API.

## Local models

[Ollama](https://ollama.com) runs models on your own computer. What you type then stays there, except for the web searches, pages and connectors a chat uses. Models with `cloud` in their name are the exception: those run at Ollama.

1. Install and start Ollama.
2. In Gareel, open **Models > Local models**. If Ollama has no models yet, choose **Add model** first.
3. Choose **Connect**. No key or address needed.
4. Pick the model in the menu below the message box.

**Add model** downloads a model through Ollama. Enter its name, such as `qwen3:4b`, from [Ollama's list of models that can use tools](https://ollama.com/search?c=tools). The download goes on while you chat, as long as Gareel is open. To delete a model, use Ollama, for example with `ollama rm qwen3:4b`.

Good to know:

- Models marked **No tools** cannot be chosen, because the agent needs tools for its work.
- Gareel gives a model a context window of 32,768 tokens, or less if it cannot take that much. This needs more memory than the size of the download. If your computer runs short, choose a smaller model, and check that Ollama's `OLLAMA_NUM_PARALLEL` setting is not above 1: Ollama reserves the memory that many times.
- Without a strong graphics card, answers are slow. Small models answer simple questions, but make more mistakes in long tasks in Code.
- If Ollama listens at another address, Gareel follows its `OLLAMA_HOST` setting.

## Choose a model

The model menu below the message box shows a shortlist, with the rest under **More models**. With several providers, each has its own submenu.

The shortlist starts as the newest model of each Claude family. For other providers it is the whole list, or only the model in use when there are more than ten. To choose the shortlist yourself, open **Models**, click the provider or Ollama and switch models on or off. **Reset** goes back to the automatic list.

Keys are stored encrypted with your operating system's key store and only sent to the provider they belong to.

## Prompt caching

Providers charge less for input they have seen before. Gareel keeps the start of each chat the same from message to message, so providers can reuse it:

- Anthropic: Gareel turns caching on for every chat.
- OpenAI, DeepSeek, Gemini and most others cache on their own.

The token count under a reply shows how much input was cached.
