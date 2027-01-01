# Agent Toolkit proof

The app is built with Claude Code and the Agent Toolkit for AWS skill `aws-amplify` (v3).

## Installed skills (`aws agent-toolkit list-installed-skills`, 2026-12-24)

```json
{
    "skills": [
        {
            "agent": "Claude Code",
            "name": "aws-amplify",
            "path": "~/.claude/skills/aws-amplify/SKILL.md"
        }
    ]
}

```

## Log

- 2026-12-24: scaffolded with create-next-app, `aws amplifygen3 create` and the Next.js adapter, following the skill's getting-started reference; first preview deploy succeeded.
- 2027-01-01: milestone 2 (the app: patient card, timeline, "Your questions" with decisions kept in the browser). Claude Code loaded the `aws-amplify` skill before deploying and followed its Gen 3 rules: the project check (`amplify.jsonc` present, so Gen 3), critical rule 1 (verify credentials first with `aws amplifygen3 app list`), the `deployment-deploy.md` pre-deploy checklist (local `npm run build` passed; `.env*` and `.amplify/` are ignored, so not uploaded) and the `preview` environment only (no production deploy without the owner's yes). `aws amplifygen3 app list` answered that the AWS SSO session had expired, so, as the skill and the task say, the deploy was not attempted and no login was tried; the next step is `aws amplifygen3 deploy` (default environment `preview`) once the owner refreshes the session.
