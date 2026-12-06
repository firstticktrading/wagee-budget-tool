# How to run the build with agents

You are the one who decides what gets built and what gets merged. An agent is a
fresh Claude session with no memory of any other session. It only knows what the
repository says and what you type at it. That is why the repository carries
`GLOSSARY.md`, `AGENTS.md`, the ADRs and `TASKS.md` — they are the briefing.

## Step 1 — before any agent starts

The default branch must hold the project. An agent clones the default branch; if
the work is not there, it will find no glossary and no schema and invent its own.

Check: open the repository on GitHub. You should see `GLOSSARY.md`, `AGENTS.md`,
`TASKS.md`, `src/` and `docs/` on the branch GitHub shows you first. If you only
see a `.claude` folder, the work has not been merged yet — merge it before going
further.

## Step 2 — start a session per issue

Go to **claude.ai/code**, choose this repository, and paste one of the prompts
below. One session per issue. Start with two, not thirteen.

Two agents at once is the sane limit while you are learning. They are working in
the same repository, and two agents editing the same file produce a mess you then
have to untangle by hand. The pairs in `TASKS.md` marked as able to run together
touch different files on purpose.

## Step 3 — while they work

You do not have to watch. Each session pushes its own branch and opens a pull
request when it is done. You will have a list of pull requests to review.

When a pull request is ready, read what it says it did, then click Merge if you
are happy. **Merge the first one before starting anything downstream of it** —
the task list says what depends on what. Merging keeps every later agent working
from the same foundation.

If an agent goes quiet or goes wrong, say so in that session. It is a
conversation, not a machine you have to restart.

## What to say when something is off

You do not need technical words. These all work:

- "That is not what I asked for. Re-read issue #15 and tell me what you think it says."
- "Stop. Do not build that. Explain first."
- "You changed files outside this task. Put them back."
- "Does this still pass the tests?"

## The prompts

### Issue #15 — sign in

```
Work GitHub issue #15 in this repository.

Read TASKS.md, GLOSSARY.md and AGENTS.md first, in that order, before writing
any code. Use the glossary's words in code, tables and UI copy.

Do not build anything from any other issue. If you find something broken that
belongs to another task, say so and leave it.

Before you push: npm run typecheck && npm test && npm run build must all pass.
Then open a pull request describing what you built and what you chose not to.
```

### Issue #17 — menu and cart

```
Work GitHub issue #17 in this repository.

Read TASKS.md, GLOSSARY.md and AGENTS.md first, in that order, before writing
any code. Use the glossary's words in code, tables and UI copy.

All prices come from priceOrder in src/domain/pricing.ts. Do not compute a price
anywhere else. Money is integer cents, never floating point.

Do not build anything from any other issue, and do not touch
src/app/admin/ — another agent is working there.

Before you push: npm run typecheck && npm test && npm run build must all pass.
Then open a pull request describing what you built and what you chose not to.
```

## Two things every agent should be told, and why

**"Read TASKS.md, GLOSSARY.md and AGENTS.md first."** Without this an agent
starts typing immediately and guesses at the vocabulary. Then its code says
`customer` and `option` while the database says `account` and `choice`, and the
next agent has to reconcile the two.

**"Do not touch another task's files."** An agent asked to build a cart will
happily refactor your database schema on the way past. That is how two agents
produce one conflict.

## Issues #1 to #14

Those belong to the wage budget tool this repository held before. They are not
part of this build. If you ever tell an agent to "work the open issues", it may
pick one of those up and start building a budgeting app.
