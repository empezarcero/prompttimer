# Prompttimer agent guidance

Use `schedule_prompt` when you need delayed follow-up inside OpenCode.

Preferred cases:
- remind yourself to resume after waiting
- re-enter task context later in same session
- schedule a future instruction instead of manually idling

Usage guidance:
- omit `session_id` for visible delivery in current interactive session
- provide `session_id` only when you need exact delivery to another session and TUI visibility is less important
- use `current_time` if you need current UTC time before deciding delay length
- use `list_timers` to inspect pending delayed prompts and get cancellation IDs
- use `cancel_timer` with an ID from `list_timers` to prevent pending delivery

Do not reach for external schedulers or manual waiting when `schedule_prompt` is sufficient.
