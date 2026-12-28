# Security

Gareel runs commands, changes files and keeps API keys, so security problems matter here.

## Report a problem

Please report it privately, not in a public issue: on GitHub, open the **Security** tab of this repository and choose **Report a vulnerability**. Only the maintainer sees your report.

Say what goes wrong, which version you use (**Settings > Updates** shows it) and how to repeat it. Leave out real keys and private files.

You get an answer in that report, and credit for the find if you want it. Please keep it private until a fixed version is out.

## Which versions

Fixes go into the newest version. The installed app updates to it.

## What counts

For example:

- something runs, changes files or leaves your computer without the approval that [Approvals and safety](docs/src/content/docs/guides/approvals.md) describes;
- the agent gets outside the project folder with its file tools, or out of the Python sandbox;
- a web page, file or connector reaches your keys or Gareel's local server;
- a way to get around the checks on an update.

Known limits, which do not count by themselves:

- A command you approve runs as you, with your rights. The checks on commands are guardrails against mistakes, not a sandbox.
- A model can be misled by text it reads. It does count when that gets something past an approval.
- The Windows installer is not signed yet.
