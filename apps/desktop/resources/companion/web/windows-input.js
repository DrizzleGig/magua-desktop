// Chromium on Windows can dispatch the candidate confirmation after compositionend.
// Leave the native IME in control. Only the shadow editor's send handler is blocked.
if (window.MaguaNative?.windows) {
  window.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.composedPath()[0]?.id !== 'draft') return
    if (event.isComposing || event.keyCode === 229) {
      event.stopImmediatePropagation()
    } else if (event.repeat && !event.shiftKey) {
      event.stopImmediatePropagation()
      event.preventDefault()
    }
  }, true)
}
