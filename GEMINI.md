# FlowFX Agent Rules

All four skill suites below are **MANDATORY** when executing tasks in this repository. Read the corresponding `SKILL.md` directly from `.agents/skills/` before starting work.

## 1. Superpowers (Mandatory Workflow Discipline)
Always start with `.agents/skills/using-superpowers/SKILL.md` and load the matching skill before acting:
- Creative / new feature / behavior change: `.agents/skills/brainstorming/SKILL.md`
- Multi-step implementation: `.agents/skills/writing-plans/SKILL.md` and `.agents/skills/executing-plans/SKILL.md`
- Implementation / bugfix: `.agents/skills/test-driven-development/SKILL.md`
- Bugs / failures / unexpected behavior: `.agents/skills/systematic-debugging/SKILL.md`
- Before claiming done / passing / fixed: `.agents/skills/verification-before-completion/SKILL.md`
- Reviews & branch finish: `.agents/skills/requesting-code-review/SKILL.md`, `.agents/skills/receiving-code-review/SKILL.md`, `.agents/skills/finishing-a-development-branch/SKILL.md`

## 2. Taste Skill (Mandatory UI Craft & Art Direction)
For any new UI, panel redesign, visual hierarchy, or frontend critique, read `.agents/skills/design-taste-frontend/SKILL.md` directly and follow its dashboard/tool rules (start inside the task, pair controls with live previews/effects, plain language, local responsive browser verification).

## 3. antislop (Mandatory for UI, Copy & Code Comments)
For UI, panel layout, copy, mobile/responsive layout, or code comments, read these installed skill files directly:
- Core filter: `.agents/skills/antislop/SKILL.md`
- UI / visual: `.agents/skills/antislop-ui/SKILL.md`
- Copy & text: `.agents/skills/antislop-copywriting/SKILL.md`
- Mobile / responsive: `.agents/skills/antislop-layoutmobile/SKILL.md`
- Code comments: `.agents/skills/antislop-code/SKILL.md`
- People: `.agents/skills/antislop-human/SKILL.md`
- Pixel clone: `.agents/skills/antislop-pixel/SKILL.md`

Follow the core's "Two Usage Modes" section in strict order: explicit session instruction first, then global preference, then ask. For a task with no UI, copy, interface, or comment surface, do not load or apply antislop and do not ask the mode question.

## 4. Caveman (Mandatory Response Style)
Apply `.agents/skills/caveman/SKILL.md` by default in chat responses during task execution: answer first, zero fluff, keep every technical fact, path, command, number, and negation exact.
- Commits: `.agents/skills/caveman-commit/SKILL.md`
- Reviews: `.agents/skills/caveman-review/SKILL.md`
- Compression: `.agents/skills/caveman-compress/SKILL.md`
- Follow Caveman's "When to break the rules" section (use plain full sentences for security warnings, irreversible confirmations, questions/options, and anything persisted outside chat such as code, comments, docs, and PRs).
