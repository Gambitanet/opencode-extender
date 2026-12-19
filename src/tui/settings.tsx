import type { Plugin } from "@opencode/plugin/tui"
import type { Store } from "solid-js/store"
import type { ExtenderClient } from "../rpc.js"
import { openNativeSettings } from "./actions.js"
import { openCompactionMenu } from "./compaction.js"
import { detectSystemLocale, setActiveLanguagePref, tr, type UiLanguagePref } from "./i18n.js"
import {
  DEFAULT_UI_STATE,
  UI_TABS,
  tabLabel,
  tabShort,
  type AttachButtonMode,
  type SidebarWidthPref,
  type TabID,
  type UiState,
} from "./ui.js"
import { currentSessionID, filterSelectOptions } from "./util.js"

type BooleanPrefKey =
  | "showContextBar"
  | "showCost"
  | "showCache"
  | "showTokenWarning"
  | "showWorkingBanner"
  | "showFooterMetrics"
  | "showHiddenFiles"
  | "showKeyboardHints"

const BOOLEAN_TOGGLE_DEFAULTS: Record<BooleanPrefKey, boolean> = {
  showContextBar: true,
  showCost: true,
  showCache: true,
  showTokenWarning: true,
  showWorkingBanner: true,
  showFooterMetrics: false,
  showHiddenFiles: false,
  showKeyboardHints: false,
}

function widthLabel(pref: SidebarWidthPref | undefined, lang: UiLanguagePref | undefined): string {
  if (pref === undefined || pref === "auto") return tr(lang, "Auto (adaptive 42–60 cols)", "Auto (adaptativo 42–60 cols)")
  return tr(lang, `${pref} columns`, `${pref} columnas`)
}

function attachLabel(mode: AttachButtonMode | undefined, lang: UiLanguagePref | undefined): string {
  if (mode === "footer") return tr(lang, "In prompt footer", "En el pie del prompt (footer)")
  if (mode === "hidden") return tr(lang, "Hidden (Alt+A / HUD only)", "Oculto (solo Alt+A / HUD)")
  return tr(lang, "Inside chat input ([+])", "Dentro del cuadro de texto ([+])")
}

function langLabel(pref: UiLanguagePref | undefined): string {
  if (pref === "en") return "English"
  if (pref === "es") return "Español"
  const detected = detectSystemLocale() === "es" ? "Español" : "English"
  return `Auto (${detected})`
}

function defaultTabLabel(val: UiState["defaultTab"], lang: UiLanguagePref | undefined): string {
  if (!val || val === "last") return tr(lang, "Remember last tab", "Recordar última pestaña")
  const meta = UI_TABS.find((t) => t.id === val)
  return meta ? tabLabel(meta, lang) : val
}

/**
 * Panel interactivo de Configuración de opencode-extender (bilingüe EN/ES según el idioma de la interfaz).
 * Todos los cambios se persisten en `context.storage.store` y se aplican en vivo al instante.
 */
export async function openExtenderSettings(
  ctx: Plugin.Context,
  rpc: ExtenderClient,
  prefs: Store<UiState>,
  updatePrefs: (mutation: (draft: UiState) => void) => Promise<void>,
  sessionID?: string,
): Promise<void> {
  const save = async (mutation: (draft: UiState) => void) => {
    await updatePrefs(mutation).catch(() => undefined)
  }

  while (true) {
    const lang = prefs.language ?? DEFAULT_UI_STATE.language
    setActiveLanguagePref(lang)
    const L = (en: string, es: string) => tr(lang, en, es)

    const curWidth = prefs.sidebarWidth ?? DEFAULT_UI_STATE.sidebarWidth
    const curAttach = prefs.attachButton ?? DEFAULT_UI_STATE.attachButton
    const curHud = prefs.showContextBar !== false
    const curCost = prefs.showCost !== false
    const curCache = prefs.showCache !== false
    const curWarn = prefs.showTokenWarning !== false
    const curWorking = prefs.showWorkingBanner !== false
    const curFooterMetrics = Boolean(prefs.showFooterMetrics)
    const curHidden = Boolean(prefs.showHiddenFiles)
    const curHints = Boolean(prefs.showKeyboardHints)
    const curDefTab = prefs.defaultTab ?? "last"
    const curHubLimit = prefs.hubLimit ?? DEFAULT_UI_STATE.hubLimit

    const picked = await ctx.ui.dialog.select<string>({
      title: L("⚙ Jes Extender Settings", "⚙ Configuración de Jes Extender"),
      placeholder: L("Filter setting… ↑↓ move · Enter change · Esc close", "Filtra opción… ↑↓ mover · Enter cambiar · Esc cerrar"),
      options: [
        {
          title: L(`↔ Sidebar width: ${widthLabel(curWidth, lang)}`, `↔ Ancho del panel lateral: ${widthLabel(curWidth, lang)}`),
          value: "sidebarWidth",
          description: L(
            "Choose Auto, preset (42 / 48 / 56 / 64 / 72) or custom width (36–90 cols). Also Alt+W / Alt+N",
            "Elige Auto, preset (42 / 48 / 56 / 64 / 72) o ancho exacto (36–90 cols). También Alt+W / Alt+N",
          ),
          category: L("SIDEBAR", "PANEL LATERAL"),
        },
        {
          title: L(`🌐 Interface language: ${langLabel(lang)}`, `🌐 Idioma de la interfaz: ${langLabel(lang)}`),
          value: "language",
          description: L(
            "UI adapts to your system locale (Auto) or fixed English / Español (prompts stay in English)",
            "La UI sigue el idioma del sistema (Auto) o fijo English / Español (los prompts siguen en inglés)",
          ),
          category: L("SIDEBAR", "PANEL LATERAL"),
        },
        {
          title: L(`📑 Default tab: ${defaultTabLabel(curDefTab, lang)}`, `📑 Pestaña inicial: ${defaultTabLabel(curDefTab, lang)}`),
          value: "defaultTab",
          description: L("Tab shown when opening a session", "Pestaña que se muestra al abrir sesión"),
          category: L("SIDEBAR", "PANEL LATERAL"),
        },
        {
          title: L(
            `⌨ Sidebar keyboard hints: ${curHints ? "ALWAYS VISIBLE" : "Keyboard mode only"}`,
            `⌨ Pista de atajos en sidebar: ${curHints ? "SIEMPRE VISIBLE" : "Solo en modo teclado"}`,
          ),
          value: "showKeyboardHints",
          description: L("Show keyboard navigation shortcut bar at bottom of sidebar", "Muestra la ayuda rápida de teclado al pie de la sidebar"),
          category: L("SIDEBAR", "PANEL LATERAL"),
        },
        {
          title: L(`[+] File attach button: ${attachLabel(curAttach, lang)}`, `[+] Botón adjuntar archivos: ${attachLabel(curAttach, lang)}`),
          value: "attachButton",
          description: L("Place [+] inside chat input, in footer, or hidden", "Coloca [+] dentro del cuadro de texto, en el footer u oculto"),
          category: L("CHAT & HUD BAR", "CHAT Y BARRA HUD"),
        },
        {
          title: L(`📊 Extender HUD bar: ${curHud ? "VISIBLE" : "HIDDEN"}`, `📊 Barra HUD de Extender: ${curHud ? "VISIBLE" : "OCULTA"}`),
          value: "showContextBar",
          description: L("Show or hide Extender context/cost/cache meter & quick action chips above chat", "Muestra u oculta el medidor de contexto/gasto/caché y accesos rápidos de Extender"),
          category: L("CHAT & HUD BAR", "CHAT Y BARRA HUD"),
        },
        {
          title: L(`💲 Show cost ($) in Extender HUD: ${curCost ? "ON" : "OFF"}`, `💲 Mostrar gasto ($) en HUD: ${curCost ? "ON" : "OFF"}`),
          value: "showCost",
          description: L("Display session cost in the Extender HUD bar", "Enseña el gasto acumulado en la barra HUD de Extender"),
          category: L("CHAT & HUD BAR", "CHAT Y BARRA HUD"),
        },
        {
          title: L(`⚡ Show prompt cache % in Extender HUD: ${curCache ? "ON" : "OFF"}`, `⚡ Mostrar % caché en HUD: ${curCache ? "ON" : "OFF"}`),
          value: "showCache",
          description: L("Display prompt cache hit rate in the Extender HUD bar", "Enseña el % de acierto de prompt cache en la barra HUD"),
          category: L("CHAT & HUD BAR", "CHAT Y BARRA HUD"),
        },
        {
          title: L(`⚠ >150k tokens alert in Extender HUD: ${curWarn ? "ON" : "OFF"}`, `⚠ Alerta >150k tokens en HUD: ${curWarn ? "ON" : "OFF"}`),
          value: "showTokenWarning",
          description: L("Warn before hitting the 200k price tier on many models", "Avisa antes de llegar al salto de tarifa >200k"),
          category: L("CHAT & HUD BAR", "CHAT Y BARRA HUD"),
        },
        {
          title: L(`● Working indicator above input: ${curWorking ? "ON" : "OFF"}`, `● Indicador "Trabajando…" sobre el cuadro de texto: ${curWorking ? "ON" : "OFF"}`),
          value: "showWorkingBanner",
          description: L("Shows working spinner & stop button between toolbar and input box (hides bottom esc interrupt)", "Muestra spinner y botón detener entre la barra de botones y el cuadro de texto (oculta el de abajo)"),
          category: L("CHAT & HUD BAR", "CHAT Y BARRA HUD"),
        },
        {
          title: L(
            `📉 Original OpenCode footer meter: ${curFooterMetrics ? "VISIBLE" : "HIDDEN"}`,
            `📉 Medidor original de OpenCode (footer): ${curFooterMetrics ? "VISIBLE" : "OCULTO"}`,
          ),
          value: "showFooterMetrics",
          description: L("Show or hide OpenCode's original bottom token/cost/cache line", "Muestra u oculta la línea original de tokens/gasto/caché de OpenCode abajo"),
          category: L("CHAT & HUD BAR", "CHAT Y BARRA HUD"),
        },
        {
          title: L(
            `👁 Hidden files in [+]: ${curHidden ? "SHOW by default" : "Hidden by default"}`,
            `👁 Archivos ocultos en [+]: ${curHidden ? "MOSTRAR por defecto" : "Ocultos por defecto"}`,
          ),
          value: "showHiddenFiles",
          description: L("Show dotfiles (.env, .github) when opening the file browser", "Mostrar archivos con punto (.env, .github) al abrir el navegador"),
          category: L("BROWSER & ONLINE HUB", "EXPLORADOR Y HUB ONLINE"),
        },
        {
          title: L(`🌐 Online Hub result limit: ${curHubLimit} per search`, `🌐 Límite de resultados Hub online: ${curHubLimit} por búsqueda`),
          value: "hubLimit",
          description: L("Number of combined results fetched across all online sources", "Número de resultados combinados al buscar Skills o MCP en internet"),
          category: L("BROWSER & ONLINE HUB", "EXPLORADOR Y HUB ONLINE"),
        },
        {
          title: L("🗜 Configure Compact+ (Auto, strategy & threshold)…", "🗜 Configurar Compactar+ (Auto, estrategia y umbral)…"),
          value: "compaction",
          description: L("Open token-saving compaction strategies and Auto mode settings", "Abre el configurador de estrategias de ahorro y modo Auto"),
          category: L("SYSTEM", "SISTEMA"),
        },
        {
          title: L("⚙ Open native OpenCode settings…", "⚙ Abrir ajustes nativos de OpenCode…"),
          value: "opencodeSettings",
          description: L("Theme, default model, permissions, and core options", "Tema, modelo por defecto, permisos y opciones del núcleo"),
          category: L("SYSTEM", "SISTEMA"),
        },
        {
          title: L("↺ Reset Extender settings to defaults", "↺ Restablecer opciones por defecto de Extender"),
          value: "reset",
          description: L("Restore Auto width, Auto language, [+] inside input, full HUD", "Restaura ancho Auto, idioma Auto, [+] dentro del chat y HUD completo"),
          category: L("SYSTEM", "SISTEMA"),
        },
        {
          title: L("✓ Done / Close", "✓ Listo / Cerrar"),
          value: "done",
          category: L("SYSTEM", "SISTEMA"),
        },
      ],
      search: (q, opts) => filterSelectOptions(q, opts),
    })

    if (!picked || picked === "done") return

    if (picked === "language") {
      const next = await ctx.ui.dialog.select<UiLanguagePref>({
        title: L("🌐 Interface language", "🌐 Idioma de la interfaz"),
        current: lang,
        options: [
          {
            title: L(`Auto (follow system: ${detectSystemLocale().toUpperCase()})`, `Auto (seguir sistema: ${detectSystemLocale().toUpperCase()})`),
            value: "auto",
          },
          { title: "English", value: "en" },
          { title: "Español", value: "es" },
        ],
      })
      if (next) {
        await save((d) => {
          d.language = next
        })
        ctx.ui.toast.show({
          message: tr(next, `Interface language: ${langLabel(next)}`, `Idioma de interfaz: ${langLabel(next)}`),
          variant: "success",
        })
      }
      continue
    }

    if (picked === "sidebarWidth") {
      const choice = await ctx.ui.dialog.select<string>({
        title: L(`↔ Sidebar width (current: ${widthLabel(curWidth, lang)})`, `↔ Ancho del panel lateral (actual: ${widthLabel(curWidth, lang)})`),
        options: [
          { title: L("Auto (adaptive 42–60 cols) — Recommended", "Auto (adaptativo 42–60 cols) — Recomendado"), value: "auto" },
          { title: L("42 columns (Compact · OpenCode default)", "42 columnas (Compacto · clásico OpenCode)"), value: "42" },
          { title: L("48 columns (Medium)", "48 columnas (Mediano)"), value: "48" },
          { title: L("56 columns (Wide)", "56 columnas (Amplio)"), value: "56" },
          { title: L("64 columns (Extra wide)", "64 columnas (Extra ancho)"), value: "64" },
          { title: L("72 columns (Ultrawide)", "72 columnas (Ultrawide)"), value: "72" },
          { title: L("✎ Custom width (36–90 columns)…", "✎ Escribir ancho exacto (36–90 columnas)…"), value: "custom" },
        ],
        current: curWidth === "auto" ? "auto" : String(curWidth),
      })
      if (!choice) continue
      if (choice === "auto") {
        await save((d) => {
          d.sidebarWidth = "auto"
        })
        ctx.ui.toast.show({ message: L("Sidebar width: Auto", "Ancho de sidebar: Auto"), variant: "success" })
      } else if (choice === "custom") {
        const raw = await ctx.ui.dialog.prompt({
          title: L("Custom sidebar width (columns)", "Ancho exacto del panel lateral (columnas)"),
          description: L(
            "Enter a number between 36 and 90 columns (capped automatically on narrow terminals)",
            "Introduce un número entre 36 y 90 columnas (se ajusta automáticamente si tu terminal es estrecha)",
          ),
          value: typeof curWidth === "number" ? String(curWidth) : "56",
          placeholder: "56",
        })
        if (raw && raw.trim()) {
          const parsed = Number.parseInt(raw.trim(), 10)
          if (Number.isFinite(parsed) && parsed >= 36 && parsed <= 90) {
            await save((d) => {
              d.sidebarWidth = parsed
            })
            ctx.ui.toast.show({ message: L(`Sidebar width: ${parsed} cols`, `Ancho de sidebar: ${parsed} cols`), variant: "success" })
          } else {
            ctx.ui.toast.show({
              message: L("Enter a valid number between 36 and 90", "Introduce un número válido entre 36 y 90"),
              variant: "warning",
            })
          }
        }
      } else {
        const num = Number.parseInt(choice, 10)
        await save((d) => {
          d.sidebarWidth = num
        })
        ctx.ui.toast.show({ message: L(`Sidebar width: ${num} cols`, `Ancho de sidebar: ${num} cols`), variant: "success" })
      }
      continue
    }

    if (picked === "attachButton") {
      const mode = await ctx.ui.dialog.select<AttachButtonMode>({
        title: L("File attach [+] button placement", "Ubicación del botón [+] adjuntar archivos"),
        current: curAttach,
        options: [
          {
            title: L("Inside chat input ([+]) — Recommended", "Dentro del cuadro de texto ([+]) — Recomendado"),
            value: "inside",
            description: L("Top-right corner inside the text box", "Esquina superior derecha dentro del área donde escribes"),
          },
          {
            title: L("Below chat input (footer)", "Debajo del cuadro de texto (footer)"),
            value: "footer",
            description: L("In the prompt footer row", "En la línea inferior del prompt"),
          },
          {
            title: L("Hidden (use Alt+A or HUD bar)", "Oculto (usar Alt+A o barra HUD)"),
            value: "hidden",
            description: L("No extra button on the prompt box", "Sin botón extra en el cuadro de texto"),
          },
        ],
      })
      if (mode) {
        await save((d) => {
          d.attachButton = mode
        })
        ctx.ui.toast.show({ message: `[+]: ${attachLabel(mode, lang)}`, variant: "success" })
      }
      continue
    }

    if (picked === "defaultTab") {
      const next = await ctx.ui.dialog.select<"last" | TabID>({
        title: L("Default sidebar tab", "Pestaña inicial de la sidebar"),
        current: curDefTab,
        options: [
          { title: L("Remember last open tab", "Recordar última pestaña abierta"), value: "last" },
          ...UI_TABS.map((t) => ({ title: `${tabShort(t, lang)} · ${tabLabel(t, lang)}`, value: t.id })),
        ],
      })
      if (next) {
        await save((d) => {
          d.defaultTab = next
          if (next !== "last") d.tab = next
        })
      }
      continue
    }

    if (picked === "hubLimit") {
      const next = await ctx.ui.dialog.select<number>({
        title: L("Online Hub result limit (Skills & MCP)", "Resultados por búsqueda en Hub online (Skills y MCP)"),
        current: curHubLimit,
        options: [
          { title: L("15 results (fastest)", "15 resultados (más rápido)"), value: 15 },
          { title: L("25 results (balanced · recommended)", "25 resultados (equilibrado · recomendado)"), value: 25 },
          { title: L("40 results (maximum coverage)", "40 resultados (máxima cobertura)"), value: 40 },
        ],
      })
      if (next) {
        await save((d) => {
          d.hubLimit = next
        })
      }
      continue
    }

    if (picked in BOOLEAN_TOGGLE_DEFAULTS) {
      const key = picked as BooleanPrefKey
      const current = prefs[key] ?? BOOLEAN_TOGGLE_DEFAULTS[key]
      await save((d) => {
        d[key] = !current
      })
      continue
    }

    if (picked === "compaction") {
      const sid = sessionID ?? currentSessionID(ctx)
      if (!sid) {
        ctx.ui.toast.show({
          message: L("Open a session to configure Compact+", "Abre una sesión para configurar Compactar+"),
          variant: "warning",
        })
        continue
      }
      await openCompactionMenu(ctx, rpc, sid)
      continue
    }

    if (picked === "opencodeSettings") {
      openNativeSettings(ctx, lang)
      return
    }

    if (picked === "reset") {
      const ok = await ctx.ui.dialog.confirm({
        title: L("Reset Extender settings", "Restablecer configuración de Extender"),
        message: L(
          "Restore sidebar width, language, HUD bar, [+] placement and preferences to recommended defaults?",
          "¿Restaurar ancho de sidebar, idioma, barra HUD, botón [+] y preferencias a los valores recomendados?",
        ),
        label: { confirm: L("Reset", "Restablecer"), cancel: L("Cancel", "Cancelar") },
      })
      if (ok) {
        await save((d) => {
          d.language = DEFAULT_UI_STATE.language
          d.sidebarWidth = DEFAULT_UI_STATE.sidebarWidth
          d.attachButton = DEFAULT_UI_STATE.attachButton
          d.showContextBar = DEFAULT_UI_STATE.showContextBar
          d.showCost = DEFAULT_UI_STATE.showCost
          d.showCache = DEFAULT_UI_STATE.showCache
          d.showTokenWarning = DEFAULT_UI_STATE.showTokenWarning
          d.showWorkingBanner = DEFAULT_UI_STATE.showWorkingBanner
          d.showFooterMetrics = DEFAULT_UI_STATE.showFooterMetrics
          d.showHiddenFiles = DEFAULT_UI_STATE.showHiddenFiles
          d.showKeyboardHints = DEFAULT_UI_STATE.showKeyboardHints
          d.defaultTab = DEFAULT_UI_STATE.defaultTab
          d.hubLimit = DEFAULT_UI_STATE.hubLimit
        })
        ctx.ui.toast.show({ message: L("Settings reset ✓", "Configuración restablecida ✓"), variant: "success" })
      }
    }
  }
}
