# Contributing to Gareel

Every change reaches `main` through a branch and a pull request, including the maintainer's own.

For anything bigger than a small fix, open an issue first, so we agree on the idea before you build it.

## Report a problem or an idea

Choose **Feedback** in Gareel, or [open an issue](https://github.com/gareel/Gareel/issues/new) on GitHub.

- One problem or idea per issue.
- Say what you saw and what you expected. A screenshot helps.
- Issues are public, so leave out keys and private text. Report a security problem [privately](SECURITY.md).

## Set up

Follow [Run it from source](README.md#run-it-from-source) in the README.

If you can't push to this repository, [fork it](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/fork-a-repo) on GitHub and clone your fork. The steps below are the same, except that you first bring your fork up to date with **Sync fork** on GitHub.

## Make a change

1. Get the latest `main`:

   ```
   git switch main
   git pull
   ```

2. Create a branch, named after the change:

   ```
   git switch -c fix-chat-scroll
   ```

3. Make the change and commit it. Several small commits are fine:

   ```
   git add -A
   git commit -m "Fix scroll when switching chats"
   ```

4. Check it:

   ```
   npm run format
   npm run typecheck
   npm test
   npm run build
   ```

   Then run the app with `npm run dev` and try what you changed. Commit anything the formatter changed.

5. Push the branch:

   ```
   git push -u origin fix-chat-scroll
   ```

6. Open a pull request into `main` on GitHub. Say what changed, why, and how you tested it. Add a screenshot if it is visible. GitHub runs the checks of step 4 on it and builds the docs.

7. After review it is merged on GitHub and the branch is deleted. Start the next change at step 1.

## What makes a change easy to merge

- **One thing per pull request.** Smaller ones are reviewed sooner.
- **Few dependencies.** Gareel stays lightweight, so give the reason for each new package.
- **Docs move along.** If behaviour changes, update the page in `docs/src/content/docs`. The agent answers questions from those pages.
- **No secrets.** Never commit API keys or `.env` files.

## Release a version

For maintainers. GitHub builds the installer; nobody gets it until you publish it.

1. Raise the version in a pull request, and merge it:

   ```
   npm version patch --no-git-tag-version
   ```

2. On GitHub, open **Actions > Release** and choose **Run workflow** on `main`. It runs the tests, builds the installer and makes a draft release.
3. Open the draft under **Releases**. Download the installer, try it, and edit the notes.
4. Choose **Publish release**. New users can download it, and installed copies update to it.

If something is wrong before step 4, delete the draft, fix it and run the workflow again.

## Licence

Contributions are licensed under [Apache 2.0](LICENSE), like the rest of the project.
