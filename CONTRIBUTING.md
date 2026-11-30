# Contributing

## Core philosophy

astack never vendors third-party skill code. Keep contributions to the registry,
thin routing wrappers in `skills/`, and the CLI or documentation needed to support
them. Upstream authors retain ownership of their work.

## Add or swap a skill

1. Edit `registry.json`: add the source and its skill paths, or update an existing
   entry. Later sources in `precedence` win name collisions.
2. Update the relevant thin wrapper in `skills/` if the skill name or workflow changes.
3. Run `node bin/cli.js init`, then `node bin/cli.js doctor` and `npm test`.
   Doctor checks the installed links; init fetches the current sparse checkouts.
4. Open a pull request describing the upstream skill and evidence for the change.
