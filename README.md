# prompttimer

`prompttimer` is an OpenCode plugin that lets the agent schedule a prompt for later delivery.

It is useful when OpenCode should:
- remind itself to resume after waiting
- re-enter task context later in the same session
- schedule a delayed follow-up instead of manually idling

The plugin exposes two tools:
- `schedule_prompt`
- `current_time`

## How it works

`schedule_prompt` stores a pending timer on disk and delivers the prompt later.

- If you omit `session_id`, delivery targets the current interactive session and uses the TUI path so the delayed prompt is visible.
- If you provide `session_id`, delivery uses exact session injection and falls back to the session API.

Pending timers are persisted under XDG state so they survive OpenCode restarts.

## Install

Requirements:
- [OpenCode](https://opencode.ai)
- [Bun](https://bun.sh)

Clone the repo and install the plugin:

```bash
git clone <repo-url>
cd prompttimer/opencode-plugin
./install.sh
```

The installer:
- installs plugin dependencies
- adds the plugin to `~/.config/opencode/opencode.jsonc`
- removes the old standalone `session-id-plugin` entry if present

Restart OpenCode after installation.

## Usage

### Visible delayed follow-up in the current session

```text
schedule_prompt(
  prompt="come back in 10 minutes and check whether the build finished",
  amount_of_seconds=600
)
```

### Exact delivery to another session

```text
schedule_prompt(
  session_id="ses_abc123",
  prompt="resume investigation and summarize findings",
  amount_of_seconds=300
)
```

### Use current UTC time when planning a delay

```text
current_time()
```

## Development

Plugin source lives in `opencode-plugin/`.

Run tests:

```bash
cd opencode-plugin
bun test
```

## Notes

- The old Rust MCP implementation is no longer the active path for this project.
- Public agent guidance for when to use `schedule_prompt` lives in `AGENTS.md`.
