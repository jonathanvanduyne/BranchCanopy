# Security

## Report a problem

Please don't open a public issue. On the repository's **Security** tab, choose **Report a vulnerability**: only the maintainer sees it.

Say what can go wrong, how to reproduce it, and your system (macOS, Linux or Windows). Leave out real tokens.

## Supported version

Only the newest `main` gets fixes. To update: settings, `Releases`, `Update`. Or `git pull`, then install again.

## Most useful to hear about

- A Jira or Azure DevOps token that ends up in a file, a log, an error message or at the wrong site
- Text from a ticket, a pull request, a comment or a branch name that runs as a command
- A file of a branch that loads something from the web, runs something, or ends the app, only because you opened it to read
- An update that installs anything else than a branch of this repository, or without a click
- Anything that deletes or pushes work without being asked
