# Traits

Trait definitions are local to each checkout. To use a private trait collection, copy its Markdown files into `.agents/traits/`. The definitions and SQLite state are ignored by Git; do not force-add them.

In pi, use `check_traits` on explicitly selected changed files. Start with a small selection: checks call the decision provider, and a fresh worktree may not have cached results.
