import type { Plugin } from "@opencode/plugin/tui"
import type { TuiPlusClient } from "../rpc.js"
import { ActionButton } from "./components.js"
import { openFilePicker } from "./file-picker.js"
import { currentSessionID, sessionRoot } from "./util.js"

/**
 * Botón [+] incrustado en el pie de la caja de texto del chat (`prompt.footer`).
 * Abre el popup Navegador de Archivos para adjuntar y enviar cualquier archivo al modelo activo.
 */
export function PromptAttachButton(props: {
  context: Plugin.Context
  rpc: TuiPlusClient
  sessionID?: string
}) {
  const ctx = props.context

  const openPicker = () => {
    const sid = props.sessionID || currentSessionID(ctx)
    if (!sid) {
      ctx.ui.toast.show({ message: "Abre o inicia una sesión para adjuntar archivos", variant: "warning" })
      return
    }
    openFilePicker(ctx, props.rpc, {
      sessionID: sid,
      initialDir: sessionRoot(ctx, sid) || "~",
      mode: "attach",
    })
  }

  return (
    <box flexDirection="row" paddingRight={1} flexShrink={0}>
      <ActionButton theme={ctx.theme} label="＋" variant="accent" compact onPress={openPicker} />
    </box>
  )
}
