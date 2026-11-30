# Contributing

## Core philosophy

astack never vendors third-party skill code. Keep contributions to the registry,
thin routing wrappers in `skills/`, and the CLI or documentation needed to support
them. Upstream authors retain ownership of their work.

## Add or update an upstream skill

1. Add or update a source under `sources` in `registry.json`. Set its upstream
   GitHub `repo`, list required setup under `prerequisites`, and map each skill
   name under `skills` to one or more candidate paths relative to that repository's
   root.
2. Add the source name to `precedence`. Sources are checked in order; later sources
   take precedence when they provide the same skill name.
3. Add background skill names to the appropriate `commandSkills` entries, then
   update the wrapper to load each only when its context matches. Installers must
   link only the five astack workflows, never upstream skill names.
4. Update the corresponding thin wrapper under `skills/` if the workflow or
   instructions change. Do not copy upstream skill code into this repository.
5. Run the test suites:

   ```sh
   npm test
   ```

   On Windows, also run the PowerShell installer tests:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File tests/install.test.ps1
   ```

6. Open a pull request explaining the workflow fit, any overlap or precedence
   decisions, prerequisites, and evidence for the recommendation.
