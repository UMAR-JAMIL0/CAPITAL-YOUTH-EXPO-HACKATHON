# GitHub checkpoint workflow

This repository is configured for checkpoint-based development.

Before each meaningful milestone:

1. Run the relevant self-tests and checks.
2. Run \`git diff --check\`.
3. Confirm \`.env.local\` and other secret files are ignored.
4. Review \`git status\`.
5. Create a focused commit.
6. Push the commit to the configured GitHub remote.

The repository keeps \`.env.example\` with placeholders only. Never commit \`.env.local\`, API keys, cookies, provider tokens, or generated private data.

Recommended checkpoint format:

    phase-N: short description

A checkpoint should be small enough to revert safely. The current project uses the \`main\` branch unless a different branch is explicitly selected.

