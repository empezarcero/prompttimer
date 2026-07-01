/** @jsxImportSource @opentui/solid */
/// <reference path="./types.d.ts" />

import { readFile, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { createSignal, For, Show } from "solid-js"
import type { TuiPlugin, TuiPluginApi, TuiPluginModule } from "@opencode-ai/plugin/tui"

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

function stateFile() {
  const base = process.env.XDG_STATE_HOME ?? path.join(os.homedir(), ".local", "state")
  return path.join(base, "prompttimer", "pending.json")
}

async function loadTimers(): Promise<PendingTimer[]> {
  try {
    const raw = await readFile(stateFile(), "utf8")
    const parsed = JSON.parse(raw) as PendingState
    return Array.isArray(parsed.timers) ? parsed.timers : []
  } catch {
    return []
  }
}

async function deleteTimer(timerId: string): Promise<void> {
  const timers = await loadTimers()
  const filtered = timers.filter((t) => t.id !== timerId)
  await writeFile(stateFile(), JSON.stringify({ timers: filtered }, null, 2), "utf8")
}

function formatFireAt(fireAt: number): string {
  const d = new Date(fireAt)
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  const hours = String(d.getHours()).padStart(2, "0")
  const minutes = String(d.getMinutes()).padStart(2, "0")
  return `${month}-${day} ${hours}:${minutes}`
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text
  return text.slice(0, maxLen - 1) + "…"
}

function ScheduledPrompts(props: { api: TuiPluginApi; session_id: string }) {
  const [timers, setTimers] = createSignal<PendingTimer[]>([])
  const [open, setOpen] = createSignal(true)
  const theme = () => props.api.theme.current

  const sessionTimers = () => timers().filter((t) => t.sessionID === props.session_id)

  const refresh = async () => {
    const all = await loadTimers()
    setTimers(all)
    props.api.renderer.requestRender()
  }

  void refresh()
  const interval = setInterval(() => void refresh(), 2000)
  props.api.lifecycle.onDispose(() => clearInterval(interval))

  const showDetail = (timer: PendingTimer) => {
    const Dialog = props.api.ui.Dialog
    props.api.ui.dialog.setSize("medium")
    props.api.ui.dialog.replace(
      () => (
        <Dialog onClose={() => props.api.ui.dialog.clear()}>
          <box flexDirection="column" gap={1} padding={1}>
            <text fg={theme().text}>
              <b>Scheduled prompt</b>
            </text>
            <text fg={theme().textMuted}>Fires at: {new Date(timer.fireAt).toLocaleString()}</text>
            <text fg={theme().textMuted}>Session: {timer.sessionID}</text>
            <text fg={theme().textMuted}>Mode: {timer.mode}</text>
            <box marginTop={1}>
              <text fg={theme().text}>{timer.prompt}</text>
            </box>
            <box flexDirection="row" gap={2} marginTop={1}>
              <box
                onMouseUp={() => props.api.ui.dialog.clear()}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={theme().backgroundElement}
              >
                <text fg={theme().text}>Close</text>
              </box>
              <box
                onMouseUp={() => {
                  void deleteTimer(timer.id).then(() => {
                    void refresh()
                    props.api.ui.dialog.clear()
                  })
                }}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={theme().error}
              >
                <text fg={theme().background}>Delete</text>
              </box>
            </box>
          </box>
        </Dialog>
      ),
      () => props.api.ui.dialog.clear(),
    )
  }

  return (
    <Show when={sessionTimers().length > 0}>
      <box flexDirection="column">
        <box flexDirection="row" gap={1} onMouseDown={() => setOpen((x) => !x)}>
          <text fg={theme().text}>{open() ? "▼" : "▶"}</text>
          <text fg={theme().text}>
            <b>Scheduled ({sessionTimers().length})</b>
          </text>
        </box>
        <Show when={open()}>
          <For each={sessionTimers()}>
            {(timer) => (
              <box
                flexDirection="row"
                gap={1}
                onMouseUp={() => showDetail(timer)}
                paddingLeft={2}
              >
                <text fg={theme().textMuted}>{formatFireAt(timer.fireAt)}</text>
                <text fg={theme().text}>{truncate(timer.prompt, 30)}</text>
              </box>
            )}
          </For>
        </Show>
      </box>
    </Show>
  )
}

const tui: TuiPlugin = async (api) => {
  api.slots.register({
    order: 450,
    slots: {
      sidebar_content(_ctx, props) {
        return <ScheduledPrompts api={api} session_id={props.session_id} />
      },
    },
  })
}

const plugin: TuiPluginModule = { tui }
export default plugin
