---
title: Models
description: Adding API keys or local models, choosing a model and what each provider supports.
sidebar:
  order: 4
---

Gareel has no built-in model and no account. You bring a key from a model provider, and you pay that provider for what you use. Or you run a model on your own computer with [Ollama](#local-models), without a key.

## Add an API key

Open **Models > API keys** and choose **Add API key**:

1. Choose the **Provider**: **Anthropic**, **OpenAI**, **OpenRouter** or **Other**. **Other** is for any other service with an OpenAI-compatible API: enter its **Endpoint URL**, such as `https://api.example.com/v1`.
2. Paste the key. **Get a key** opens the provider's page where you create one.
3. Choose a **Model** from the list, then **Save**. If a provider gives no list, type the model's name.

You can add several providers. **Edit** changes a provider's name or key, and **Remove** in there deletes it.

## Local models

[Ollama](https://ollama.com) runs models on your own computer. What you type then stays there, except for the web searches, pages and connectors a chat uses. Models with `cloud` in their name are the exception: those run at Ollama.

1. Install and start Ollama. **Get Ollama** opens its download page.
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

The model menu below the message box shows the models that are switched on, and the one in use. With several providers, each has its own submenu, under **API models** or **Local models** when you use both.

At first, the newest model of each Claude family is on. For other providers all models are on, or only the chosen one when there are more than ten. To change this, open **Models**, click the provider or Ollama and switch models on or off. **Reset** goes back to the automatic choice.

Keys are stored encrypted with your operating system's key store and only sent to the provider they belong to.

## Prompt caching

Providers charge less for input they have seen before. Gareel keeps the start of each chat the same from message to message, so providers can reuse it:

- Anthropic: Gareel turns caching on for every chat.
- OpenAI, DeepSeek, Gemini and most others cache on their own.

The token count under a reply shows how much input was cached.
