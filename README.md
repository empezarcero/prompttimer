# prompttimer

`prompttimer` is an OpenCode plugin that lets the agent schedule a prompt for later delivery.

It is useful when OpenCode should:
- remind itself to resume after waiting
- re-enter task context later in the same session
- schedule a delayed follow-up instead of manually idling

The plugin exposes four tools:
- `schedule_prompt`
- `current_time`
- `list_timers`
- `cancel_timer`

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

### List pending timers

```text
list_timers()
```

Timers are ordered by delivery time. Each entry includes its ID, prompt, target
session, delivery time, remaining seconds, and delivery mode.

### Cancel a pending timer

```text
cancel_timer(timer_id="550e8400-e29b-41d4-a716-446655440000")
```

Use `list_timers` to get the timer ID. Cancelling removes the persisted timer,
prevents delivery, and allows the same prompt to be scheduled again.

## Development

Plugin source lives in `opencode-plugin/`.

Run tests:

```bash
cd opencode-plugin
bun test
```
