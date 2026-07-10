import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import path from "node:path"

import PromptTimerPlugin from "./index.ts"

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function makeHarness() {
  const promptAsyncCalls = []
  const appendPromptCalls = []
  const submitPromptCalls = []
  const showToastCalls = []
  const clearPromptCalls = []
  let appendPromptError = null
  let writeCount = 0

  return {
    promptAsyncCalls,
      appendPromptCalls,
      clearPromptCalls,
      submitPromptCalls,
      showToastCalls,
      setAppendPromptError(error) {
        appendPromptError = error
      },
      input: {
        client: {
          session: {
          async promptAsync(options) {
            promptAsyncCalls.push(options)
            return { data: undefined }
          },
          },
          tui: {
            async appendPrompt(options) {
              if (appendPromptError) {
                throw appendPromptError
              }
              appendPromptCalls.push(options)
              return { data: true }
            },
            async submitPrompt(options = {}) {
              submitPromptCalls.push(options)
              return { data: true }
            },
            async clearPrompt(options = {}) {
              clearPromptCalls.push(options)
              return { data: true }
            },
            async showToast(options) {
              showToastCalls.push(options)
              return { data: true }
            },
          },
      },
      project: {},
      directory: "/tmp/project",
      worktree: "/tmp/project",
      experimental_workspace: {
        register() {},
      },
      serverUrl: new URL("http://127.0.0.1:4096"),
      $: {},
    },
    getWriteCount() {
      return writeCount
    },
  }
}

function makeContext(overrides = {}) {
  return {
    sessionID: "ses_current",
    messageID: "msg_1",
    agent: "build",
    directory: "/tmp/project",
    worktree: "/tmp/project",
    abort: new AbortController().signal,
    metadata() {},
    async ask() {},
    ...overrides,
  }
}

describe("prompttimer plugin", () => {
  beforeEach(() => {
    process.env.XDG_STATE_HOME = path.join(process.cwd(), ".tmp", crypto.randomUUID())
  })

  afterEach(() => {
    delete process.env.XDG_STATE_HOME
  })

  it("returns current time", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)

    const currentTime = await plugin.tool.current_time.execute({}, makeContext())

    expect(() => new Date(String(currentTime)).toISOString()).not.toThrow()

    await plugin.dispose?.()
  })

  it("rejects duplicates for same session and prompt", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)
    const context = makeContext()

    const first = await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 1, prompt: "same prompt" },
      context,
    )
    const second = await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 1, prompt: "same prompt" },
      context,
    )

    expect(first).toBe("scheduled")
    expect(second).toBe("already created")

    await plugin.dispose?.()
  })

  it("lists pending timers in delivery order", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)
    const context = makeContext()

    await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 10, prompt: "later" },
      context,
    )
    await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 5, prompt: "sooner", session_id: "ses_other" },
      context,
    )

    const timers = JSON.parse(await plugin.tool.list_timers.execute({}, context))

    expect(timers).toHaveLength(2)
    expect(timers.map((timer) => timer.prompt)).toEqual(["sooner", "later"])
    expect(timers[0]).toMatchObject({
      delivery_mode: "session",
      prompt: "sooner",
      session_id: "ses_other",
    })
    expect(timers[0].seconds_remaining).toBeGreaterThanOrEqual(4)
    expect(timers[0].seconds_remaining).toBeLessThanOrEqual(5)
    expect(timers[0].id).toBeString()
    expect(() => new Date(timers[0].scheduled_for).toISOString()).not.toThrow()
    expect(timers[1]).toMatchObject({
      delivery_mode: "tui",
      prompt: "later",
      session_id: "ses_current",
    })
    expect(timers[1].seconds_remaining).toBeGreaterThanOrEqual(9)
    expect(timers[1].seconds_remaining).toBeLessThanOrEqual(10)

    await plugin.dispose?.()
  })

  it("returns an empty list when no timers are pending", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)

    const timers = JSON.parse(
      await plugin.tool.list_timers.execute({}, makeContext()),
    )

    expect(timers).toEqual([])

    await plugin.dispose?.()
  })

  it("cancels a pending timer and prevents delivery", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)
    const context = makeContext()

    await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 1, prompt: "do not deliver" },
      context,
    )
    const [timer] = JSON.parse(
      await plugin.tool.list_timers.execute({}, context),
    )

    const result = await plugin.tool.cancel_timer.execute(
      { timer_id: timer.id },
      context,
    )

    expect(result).toBe("cancelled")
    expect(JSON.parse(await plugin.tool.list_timers.execute({}, context))).toEqual([])

    await wait(1100)

    expect(harness.appendPromptCalls).toHaveLength(0)
    expect(harness.promptAsyncCalls).toHaveLength(0)

    await plugin.dispose?.()
  })

  it("returns not found when cancelling an unknown or already cancelled timer", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)
    const context = makeContext()

    expect(
      await plugin.tool.cancel_timer.execute(
        { timer_id: "unknown" },
        context,
      ),
    ).toBe("not found")

    await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 10, prompt: "cancel once" },
      context,
    )
    const [timer] = JSON.parse(
      await plugin.tool.list_timers.execute({}, context),
    )

    expect(
      await plugin.tool.cancel_timer.execute({ timer_id: timer.id }, context),
    ).toBe("cancelled")
    expect(
      await plugin.tool.cancel_timer.execute({ timer_id: timer.id }, context),
    ).toBe("not found")

    await plugin.dispose?.()
  })

  it("rejects an empty timer id", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)

    const result = await plugin.tool.cancel_timer.execute(
      { timer_id: "  " },
      makeContext(),
    )

    expect(result).toBe("error: timer_id must not be empty")

    await plugin.dispose?.()
  })

  it("allows the same prompt to be scheduled again after cancellation", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)
    const context = makeContext()

    expect(
      await plugin.tool.schedule_prompt.execute(
        { amount_of_seconds: 10, prompt: "schedule again" },
        context,
      ),
    ).toBe("scheduled")
    const [timer] = JSON.parse(
      await plugin.tool.list_timers.execute({}, context),
    )
    expect(
      await plugin.tool.cancel_timer.execute({ timer_id: timer.id }, context),
    ).toBe("cancelled")
    expect(
      await plugin.tool.schedule_prompt.execute(
        { amount_of_seconds: 10, prompt: "schedule again" },
        context,
      ),
    ).toBe("scheduled")

    await plugin.dispose?.()
  })

  it("does not reload a cancelled timer from disk", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)
    const context = makeContext()

    await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 10, prompt: "remove from disk" },
      context,
    )
    const [timer] = JSON.parse(
      await plugin.tool.list_timers.execute({}, context),
    )
    expect(
      await plugin.tool.cancel_timer.execute({ timer_id: timer.id }, context),
    ).toBe("cancelled")

    await plugin.dispose?.()

    const reloaded = await PromptTimerPlugin(harness.input)
    expect(
      JSON.parse(await reloaded.tool.list_timers.execute({}, context)),
    ).toEqual([])

    await reloaded.dispose?.()
  })

  it("uses TUI delivery for current session scheduling", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)

    const result = await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 1, prompt: "hello tui" },
      makeContext(),
    )

    expect(result).toBe("scheduled")

    await wait(1100)

    expect(harness.appendPromptCalls).toHaveLength(1)
    expect(harness.appendPromptCalls[0]).toEqual({
      body: { text: "hello tui" },
      throwOnError: true,
    })
    expect(harness.submitPromptCalls).toHaveLength(1)
    expect(harness.promptAsyncCalls).toHaveLength(0)

    await plugin.dispose?.()
  })

  it("rejects delays above max bound", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)

    const result = await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 2_000_001, prompt: "too far" },
      makeContext(),
    )

    expect(result).toBe("error: delay must be at most 2000000 seconds")

    await plugin.dispose?.()
  })

  it("falls back to session delivery and clears prompt when TUI delivery fails", async () => {
    const harness = makeHarness()
    harness.setAppendPromptError(new Error("append failed"))
    const plugin = await PromptTimerPlugin(harness.input)

    const result = await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 1, prompt: "fallback prompt" },
      makeContext(),
    )

    expect(result).toBe("scheduled")

    await wait(1100)

    expect(harness.clearPromptCalls).toHaveLength(1)
    expect(harness.promptAsyncCalls).toHaveLength(1)
    expect(harness.promptAsyncCalls[0]).toEqual({
      path: { id: "ses_current" },
      body: {
        parts: [{ type: "text", text: "fallback prompt" }],
      },
      throwOnError: true,
    })

    await plugin.dispose?.()
  })

  it("uses exact-session delivery when session_id targets another session", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)

    const result = await plugin.tool.schedule_prompt.execute(
      {
        amount_of_seconds: 1,
        prompt: "hello session api",
        session_id: "ses_other",
      },
      makeContext(),
    )

    expect(result).toBe("scheduled")

    await wait(1100)

    expect(harness.promptAsyncCalls).toHaveLength(1)
    expect(harness.promptAsyncCalls[0]).toEqual({
      path: { id: "ses_other" },
      body: {
        parts: [{ type: "text", text: "hello session api" }],
      },
      throwOnError: true,
    })
    expect(harness.appendPromptCalls).toHaveLength(0)

    await plugin.dispose?.()
  })

  it("reloads pending timers from disk after plugin restart", async () => {
    const harness = makeHarness()
    const plugin = await PromptTimerPlugin(harness.input)

    const result = await plugin.tool.schedule_prompt.execute(
      { amount_of_seconds: 1, prompt: "persist me" },
      makeContext({ sessionID: "ses_persist" }),
    )

    expect(result).toBe("scheduled")

    await plugin.dispose?.()

    const reloaded = await PromptTimerPlugin(harness.input)

    await wait(1100)

    expect(harness.appendPromptCalls).toHaveLength(1)
    expect(harness.appendPromptCalls[0]).toEqual({
      body: { text: "persist me" },
      throwOnError: true,
    })

    await reloaded.dispose?.()
  })
})
