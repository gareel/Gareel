---
title: Models
description: Using a ChatGPT plan, API keys or local models, choosing a model and what each provider supports.
sidebar:
  order: 4
---

Gareel has no built-in model and no account of its own. You use [your ChatGPT plan](#use-your-chatgpt-plan), or bring a key from a model provider and pay that provider for what you use. Or you run a model on your own computer with [Ollama](#local-models), without a key.

## Use your ChatGPT plan

Open **Models > Subscriptions** and choose **Continue with ChatGPT**. Sign in at OpenAI in your browser and allow Gareel to use your plan. This is OpenAI's own way for open-source apps; Gareel does not see your password or your chats in ChatGPT.

- **Limits**: what Gareel uses counts toward your plan, together with other apps you allowed. **Manage usage**, below ChatGPT's models in the model menu, opens ChatGPT's settings. There you see what is used and can set how much Gareel may use.
- **Models**: OpenAI decides which models your account can use here.
- **Signing out**: open the **⋯** menu next to ChatGPT and choose **Sign out**. This also ends Gareel's access at OpenAI. If you were offline, remove Gareel in ChatGPT's settings as well.
- **Not every account works**: a workspace or region can be excluded. Gareel then shows what OpenAI answered.

The sign-in is stored encrypted, like a key. OpenAI ends it after 30 days without use; then choose **⋯ > Edit** and **Sign in again**.

## Sign in with OpenRouter

[OpenRouter](https://openrouter.ai) gives one account access to the models of many companies. Open **Models > API keys**, choose **Add API key** and then the provider **OpenRouter**. With **Sign in with OpenRouter** you approve Gareel in your browser, and OpenRouter makes a key for it. You can set a spending limit for that key on the same page.

- **Free models**: you start with one of these, and need no payment details. OpenRouter allows 50 free requests a day, or 1,000 once you have bought 10 credits. One task takes several requests. When they are used up, Gareel says from what time you can go on.
- **Privacy**: the company that runs a free model may keep what you send and train on it. OpenRouter's [privacy settings](https://openrouter.ai/settings/privacy) let you refuse that, but then some free models do not work.
- **Paid models**: buy credits at OpenRouter first. Then click OpenRouter under **Models** and switch on the models you want in the chat's menu.
- **Stopping**: **⋯ > Remove** takes the key out of Gareel. Delete it at [OpenRouter](https://openrouter.ai/keys) as well, as it keeps working there.

## Add an API key

Open **Models > API keys** and choose **Add API key**:

1. Choose the **Provider**: **Anthropic**, **OpenAI**, **OpenRouter** or **Other**. **Other** is for any other service with an OpenAI-compatible API: enter its **Endpoint URL**, such as `https://api.example.com/v1`.
2. Paste the key. **Get a key** opens the provider's page where you create one.
3. Choose a **Model** from the list, then **Save**. If a provider gives no list, type the model's name.

You can add several providers. The **⋯** menu next to a provider has **Edit**, to change its name or key, and **Remove**.

## Local models

[Ollama](https://ollama.com) runs models on your own computer. What you type then stays there, except for the web searches, pages and connectors a chat uses. Models with `cloud` in their name are the exception: those run at Ollama.

1. Install and start Ollama. **Get Ollama** opens its download page.
2. In Gareel, open **Models > Local models**. If Ollama has no models yet, choose **Add model** first and download the one marked **Best fit**.
3. Choose **Connect**. No key or address needed.
4. Pick the model in the menu below the message box.

**Add model** downloads a model through Ollama. It suggests a few that can use tools and see images, and marks the one that fits your computer best. Gareel looks at the memory of your computer and graphics card for this; that stays on your computer. **Slow** means that the model does not fit on your graphics card, so the processor does part of the work.

For another model, enter its name from [Ollama's list of models that can use tools](https://ollama.com/search?c=tools). The download goes on while you chat, as long as Gareel is open. To delete a model, use Ollama, for example with `ollama rm qwen3.5:4b`.

Good to know:

- Models marked **No tools** cannot be chosen, because the agent needs tools for its work.
- Gareel gives a model a context window of 32,768 tokens, or less if it cannot take that much. This needs more memory than the size of the download. If your computer runs short, choose a smaller model, and check that Ollama's `OLLAMA_NUM_PARALLEL` setting is not above 1: Ollama reserves the memory that many times.
- Without a strong graphics card, answers are slow. Small models answer simple questions, but make more mistakes in long tasks in Code.
- If Ollama listens at another address, Gareel follows its `OLLAMA_HOST` setting.

## Choose a model

The model menu below the message box shows the models that are switched on, and the one in use. With several providers, each has its own submenu, under **Subscriptions**, **API keys** or **Local models** when you use more than one kind. It shows five models at once; the others are under **More models**.

At first, the newest model of each Claude family is on. For other providers all models are on, or only the chosen one when there are more than ten. To change this, open **Models**, click the provider or Ollama and switch models on or off. **⋯ > Reset models** goes back to the automatic choice.

## Choose how much the model thinks

The menu with the light bulb, next to the model menu, sets how much the model thinks before it answers. **Low** is quick and fits small jobs. **High** and up fit hard problems, but take longer and use more tokens. **Default** leaves it to the provider.

- The levels differ per model, and the menu is not there for models without them. Gareel uses what the provider says about each model.
- If a provider says nothing about it, the menu has **Low**, **Medium** and **High**. If the model turns out to refuse a level, Gareel asks again without it and takes the level out of the menu until you restart.
- Models in Ollama only have **Off** and **On**.
- Gareel remembers your choice for each model. You can change it during a chat; it counts from your next message.

Keys are stored encrypted with your operating system's key store and only sent to the provider they belong to.

## A cheaper model for helpers

[Helpers](/guides/code-and-projects/#helpers) read and search for the agent, which a smaller model can often do too. Under **Models**, click a provider to open its list and pick one at **Model for helpers**. **Same as chat** goes back to how it was.

- You choose from the models of the same provider, so a helper sends your files nowhere else.
- It counts from your next message, in every chat that uses this provider.
- A small model can miss something. If the agent's answers get worse, choose a better one.
- Models on your own computer do not have this choice, because a second model needs memory of its own.

## Prompt caching

Providers charge less for input they have seen before. Gareel keeps the start of each chat the same from message to message, so providers can reuse it:

- Anthropic: Gareel turns caching on for every chat.
- OpenAI, DeepSeek, Gemini and most others cache on their own. Gareel sends them a random number for each chat, which helps some of them find what they cached.

The token count under a reply shows how much input was cached.

## Cost

With an API key from Anthropic or OpenAI, the amount below the message box is about what the chat has cost so far, in US dollars. It includes helpers and summaries. Point at it to see the tokens.

- It is an estimate from a price list that comes with Gareel, so a price that changed since the last update is not in it yet. Your provider's own overview shows what you pay.
- A step you stop halfway is not counted, though the provider may charge for it.
- There is no amount for other services, for models that are not in the list, or for a chat that used one of those. You see only tokens there.
- A ChatGPT plan and models on your own computer have no cost per message.

To set a limit on what you spend, use the spending settings of your account at the provider.
