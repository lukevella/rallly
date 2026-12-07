# How we would like reports written

## Layout and length
- One root cause per report, under one page, with these sections in order:
  Summary, Impact, Affected code, Reproduction, Suggested fix.

## What every report should state
- The attacker's starting position (anonymous, guest, participant with a link,
  signed-in user, space member, API key holder) and the victim.
- The entry point (route, server action, tRPC procedure or API endpoint) and
  the file and function where the check is missing or wrong.
- Whether it affects the cloud deployment, self-hosted, or both.
- Reproduction as concrete HTTP requests or a test, run against a local instance.

## Style
- Plain text; start the title with the feature name (e.g. "poll: ...", "space: ...").
