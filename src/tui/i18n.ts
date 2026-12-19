export type UiLocale = "en" | "es"
export type UiLanguagePref = "auto" | UiLocale

/** Detecta el idioma del entorno/interfaz (es → español, resto → inglés). */
export function detectSystemLocale(): UiLocale {
  const envLang = (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "").toLowerCase()
  if (envLang.startsWith("es")) return "es"
  if (envLang && !envLang.startsWith("c") && !envLang.startsWith("posix")) return "en"
  try {
    const intl = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase()
    if (intl.startsWith("es")) return "es"
  } catch {
    // ignorar
  }
  return "en"
}

export function resolveLocale(pref?: UiLanguagePref): UiLocale {
  if (pref === "en" || pref === "es") return pref
  return detectSystemLocale()
}

/** Devuelve el texto en el idioma activo de la interfaz. */
export function tr(pref: UiLanguagePref | undefined, en: string, es: string): string {
  return resolveLocale(pref) === "es" ? es : en
}

let activeLanguagePref: UiLanguagePref = "auto"

/** Registra la preferencia de idioma activa para diálogos y menús que no reciben props. */
export function setActiveLanguagePref(pref: UiLanguagePref | undefined): void {
  activeLanguagePref = pref ?? "auto"
}

export function getActiveLanguagePref(): UiLanguagePref {
  return activeLanguagePref
}

/** Traduce usando la preferencia activa registrada por la TUI (fallback: auto). */
export function t(en: string, es: string): string {
  return tr(activeLanguagePref, en, es)
}
