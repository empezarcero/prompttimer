/// <reference path="./types.d.ts" />

import { mkdir, readFile, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import type { Plugin, PluginInput } from "@opencode-ai/plugin"
import { tool, type ToolContext } from "@opencode-ai/plugin/tool"

type DeliveryMode = "tui" | "session"

type PendingTimer = {
  id: string
  key: string
  prompt: string
  sessionID: string
  fireAt: number
  mode: DeliveryMode
}

type PendingState = {
  timers: PendingTimer[]
}

const MAX_DELAY_SECONDS = 2_000_000

class PromptTimerRuntime {
  private readonly pendingById = new Map<string, PendingTimer>()
  private readonly pendingByKey = new Map<string, string>()
  private readonly handles = new Map<string, ReturnType<typeof setTimeout>>()
  private persistChain: Promise<void> = Promise.resolve()

  constructor(private readonly input: PluginInput) {}

  async initialize() {
    const state = await this.readState()
    for (const timer of state.timers) {
      this.pendingById.set(timer.id, timer)
      this.pendingByKey.set(timer.key, timer.id)
      this.arm(timer)
    }
  }

  async dispose() {
    for (const handle of this.handles.values()) {
      clearTimeout(handle)
    }
    this.handles.clear()
    await this.persist()
  }

  async schedule(input: {
    sessionID: string
    prompt: string
    amountOfSeconds: number
    mode: DeliveryMode
  }) {
    const key = this.makeKey(input.sessionID, input.prompt)
    if (this.pendingByKey.has(key)) {
      return "already created"
    }

    const timer: PendingTimer = {
      id: crypto.randomUUID(),
      key,
      prompt: input.prompt,
      sessionID: input.sessionID,
      fireAt: Date.now() + input.amountOfSeconds * 1000,
      mode: input.mode,
    }

    this.pendingById.set(timer.id, timer)
    this.pendingByKey.set(timer.key, timer.id)
    this.arm(timer)
    await this.persist()
    return "scheduled"
  }

  list() {
    const now = Date.now()
    const timers = [...this.pendingById.values()]
      .sort((a, b) => a.fireAt - b.fireAt)
      .map((timer) => ({
        id: timer.id,
        prompt: timer.prompt,
        session_id: timer.sessionID,
        scheduled_for: new Date(timer.fireAt).toISOString(),
        seconds_remaining: Math.max(0, Math.ceil((timer.fireAt - now) / 1000)),
        delivery_mode: timer.mode,
      }))

    return JSON.stringify(timers, null, 2)
  }

  async cancel(timerID: string) {
    const timer = this.pendingById.get(timerID)
    if (!timer) {
      return "not found"
    }

    this.remove(timer)
    await this.persist()
    return "cancelled"
  }

  private arm(timer: PendingTimer) {
    const delay = Math.max(0, timer.fireAt - Date.now())
    const handle = setTimeout(() => {
      void this.fire(timer.id)
    }, delay)
    this.handles.set(timer.id, handle)
  }

  private async fire(timerID: string) {
    const timer = this.pendingById.get(timerID)
    if (!timer) {
      return
    }

    this.remove(timer)
    await this.persist()

    try {
      if (timer.mode === "tui") {
        await this.deliverToTui(timer)
        await this.toast({
          message: "Delayed prompt submitted in TUI",
          variant: "success",
          title: "Prompttimer",
        })
        return
      }

      await this.deliverToSession(timer)
      await this.toast({
        message: `Delayed prompt sent to ${timer.sessionID}`,
        variant: "info",
        title: "Prompttimer",
      })
    } catch (error) {
      if (timer.mode === "tui") {
        try {
          await this.clearPrompt()
          await this.deliverToSession(timer)
          await this.toast({
            message: `TUI injection failed; sent to ${timer.sessionID} via session API`,
            variant: "warning",
            title: "Prompttimer",
          })
          return
        } catch (fallbackError) {
          await this.toast({
            message: this.errorMessage(fallbackError),
            variant: "error",
            title: "Prompttimer delivery failed",
          })
          return
        }
      }

      await this.toast({
        message: this.errorMessage(error),
        variant: "error",
        title: "Prompttimer delivery failed",
      })
    }
  }

  private async deliverToSession(timer: PendingTimer) {
    await this.input.client.session.promptAsync({
      path: { id: timer.sessionID },
      body: {
        parts: [{ type: "text", text: timer.prompt }],
      },
      throwOnError: true,
    })
  }

  private async deliverToTui(timer: PendingTimer) {
    await this.input.client.tui.appendPrompt({
      body: { text: timer.prompt },
      throwOnError: true,
    })
    await this.input.client.tui.submitPrompt({
      throwOnError: true,
    })
  }

  private async clearPrompt() {
    await this.input.client.tui.clearPrompt({
      throwOnError: true,
    })
  }

  private async toast(input: {
    title: string
    message: string
    variant: "info" | "success" | "warning" | "error"
  }) {
    try {
      await this.input.client.tui.showToast({
        body: {
          title: input.title,
          message: input.message,
          variant: input.variant,
          duration: 4000,
        },
        throwOnError: true,
      })
    } catch (_error) {
      return
    }
  }

  private remove(timer: PendingTimer) {
    const handle = this.handles.get(timer.id)
    if (handle) {
      clearTimeout(handle)
      this.handles.delete(timer.id)
    }
    this.pendingById.delete(timer.id)
    this.pendingByKey.delete(timer.key)
  }

  private makeKey(sessionID: string, prompt: string) {
    return `${sessionID}\u0000${prompt}`
  }

  private async persist() {
    const state: PendingState = {
      timers: [...this.pendingById.values()].sort((a, b) => a.fireAt - b.fireAt),
    }

    this.persistChain = this.persistChain
      .catch(() => undefined)
      .then(async () => {
        await mkdir(path.dirname(this.stateFile()), { recursive: true })
        await writeFile(this.stateFile(), JSON.stringify(state, null, 2), "utf8")
      })

    return this.persistChain
  }

  private async readState(): Promise<PendingState> {
    try {
      const raw = await readFile(this.stateFile(), "utf8")
      const parsed = JSON.parse(raw) as PendingState
      return {
        timers: Array.isArray(parsed.timers)
          ? parsed.timers.filter((timer) =>
              typeof timer?.id === "string" &&
              typeof timer?.key === "string" &&
              typeof timer?.prompt === "string" &&
              typeof timer?.sessionID === "string" &&
              typeof timer?.fireAt === "number" &&
              Number.isFinite(timer.fireAt) &&
              (timer?.mode === "tui" || timer?.mode === "session"),
            )
          : [],
      }
    } catch (_error) {
      return { timers: [] }
    }
  }

  private stateFile() {
    const base = process.env.XDG_STATE_HOME ?? path.join(os.homedir(), ".local", "state")
    return path.join(base, "prompttimer", "pending.json")
  }

  private errorMessage(error: unknown) {
    if (error instanceof Error) {
      return error.message
    }
    return String(error)
  }
}

const schedulePromptArgs = {
  session_id: tool.schema
    .string()
    .optional()
    .describe("Optional exact target session ID. Omit this for visible delayed follow-up in current interactive session."),
  prompt: tool.schema
    .string()
    .describe("Prompt text to inject later, such as a reminder, follow-up, or instruction to resume work."),
  amount_of_seconds: tool.schema
    .number()
    .int()
    .describe("Delay in seconds before sending the delayed follow-up prompt."),
}

export const PromptTimerPlugin: Plugin = async (input) => {
  const runtime = new PromptTimerRuntime(input)
  await runtime.initialize()

  return {
    dispose: async () => {
      await runtime.dispose()
    },
    tool: {
      current_time: tool({
        description: "Returns current UTC time in RFC 3339 format. Useful when deciding how long to delay a follow-up with schedule_prompt.",
        args: {},
        async execute() {
          return new Date().toISOString()
        },
      }),
      list_timers: tool({
        description:
          "List all pending delayed prompts, ordered by delivery time. Returns timer IDs, target sessions, delivery times, remaining seconds, and delivery modes. Use the timer ID with cancel_timer.",
        args: {},
        async execute() {
          return runtime.list()
        },
      }),
      cancel_timer: tool({
        description:
          "Cancel a pending delayed prompt by timer ID. Get timer IDs from list_timers. A cancelled prompt will not be delivered and may be scheduled again.",
        args: {
          timer_id: tool.schema
            .string()
            .describe("ID of the pending timer to cancel, as returned by list_timers."),
        },
        async execute(args) {
          const timerID = args.timer_id.trim()
          if (!timerID) {
            return "error: timer_id must not be empty"
          }

          return runtime.cancel(timerID)
        },
      }),
      schedule_prompt: tool({
        description:
          "Schedule a delayed follow-up prompt. Use this when you want OpenCode to remind itself later, resume a task after waiting, or re-enter context without manual waiting. Omit session_id for visible delivery in the current interactive session. Provide session_id only when you need exact delivery to another session and can accept non-TUI fallback delivery.",
        args: schedulePromptArgs,
        async execute(args, context: ToolContext) {
          if (args.amount_of_seconds < 1) {
            return "error: delay must be at least 1 second"
          }

          if (args.amount_of_seconds > MAX_DELAY_SECONDS) {
            return `error: delay must be at most ${MAX_DELAY_SECONDS} seconds`
          }

          const prompt = args.prompt.trim()
          if (!prompt) {
            return "error: prompt must not be empty"
          }

          const requestedSessionID = args.session_id?.trim()
          const sessionID = requestedSessionID || context.sessionID
          if (!sessionID) {
            return "error: session_id must not be empty"
          }

          const mode: DeliveryMode =
            requestedSessionID && requestedSessionID !== context.sessionID ? "session" : "tui"

          return runtime.schedule({
            sessionID,
            prompt,
            amountOfSeconds: args.amount_of_seconds,
            mode,
          })
        },
      }),
    },
  }
}

export default PromptTimerPlugin
