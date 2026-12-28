import { resolveDesktopLocale, type DesktopLocale } from './locale.ts'

const labels: Record<DesktopLocale['id'], readonly [string, string, string]> = {
  'zh-CN': ['正在启动本机服务', '正在打开工作区', '秒'],
  en: ['Starting local services', 'Opening your workspace', 's'],
  fr: ['Démarrage des services locaux', 'Ouverture de votre espace de travail', 's'],
  de: ['Lokale Dienste werden gestartet', 'Arbeitsbereich wird geöffnet', 's'],
  es: ['Iniciando servicios locales', 'Abriendo el espacio de trabajo', 's'],
  pt: ['Iniciando serviços locais', 'Abrindo a área de trabalho', 's'],
  ru: ['Запуск локальных служб', 'Открытие рабочего пространства', 'с'],
  ja: ['ローカルサービスを起動中', 'ワークスペースを開いています', '秒'],
}

/**
 * Show what a slow Windows launch is waiting for in the existing boot hint.
 * The IPC resolves only after the fenced Host is ready. It can still fail,
 * so elapsed time must never trigger a second launch or dismiss an error.
 * @param ready - The app frame's original boot request.
 * @returns The same request, with its original response and error semantics.
 */
export function reportWindowsStartup<T>(ready: Promise<T>): Promise<T> {
  const [starting, opening, unit] = labels[resolveDesktopLocale(navigator.language).id]
  const started = performance.now()
  let stage = starting
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastHint: Element | undefined
  const stop = (): void => {
    clearTimeout(timer)
    timer = undefined
    window.removeEventListener('pagehide', stop)
  }
  const refresh = (): void => {
    const hint = document.querySelector('[data-dsh-boot] [data-dsh-boot-spinner]')?.nextElementSibling
    // A failed or replaced boot page owns its own message.
    if (!hint || hint.childElementCount || (lastHint && hint !== lastHint)) {
      stop()
      return
    }
    lastHint = hint
    const seconds = Math.floor((performance.now() - started) / 1000)
    const next = seconds < 8 ? stage + '…' : stage + '… · ' + String(seconds) + ' ' + unit
    if (hint.textContent !== next) hint.textContent = next
    timer = setTimeout(refresh, 1000)
  }
  window.addEventListener('pagehide', stop, { once: true })
  timer = setTimeout(refresh, 800)
  void ready.then(() => {
    stage = opening
    if (lastHint && timer !== undefined) {
      clearTimeout(timer)
      refresh()
    }
  }, stop)
  return ready
}
