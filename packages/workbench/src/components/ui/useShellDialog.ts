import { useLayoutEffect, useRef } from 'react'

// Native modal dialogs live in the top layer, outside the shell's CSS containing block.
// Use the shell edges as insets so browser focus trapping and Escape still work.
export function useShellDialog() {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const shell = dialog.closest('.cete_shell')
    const fit = () => {
      if (!shell) return
      const { left, top, right, bottom, width, height } = shell.getBoundingClientRect()
      // Keep tall dialogs symmetrically below the 51px Windows/Linux titleBarOverlay while staying centered in the shell.
      const chromeClearance = document.documentElement.dataset.ceteDesktop === 'true' && document.documentElement.dataset.ceteMac !== 'true' ? 112 : 16
      dialog.style.inset = [top, window.innerWidth - right, window.innerHeight - bottom, left].map(px => px + 'px').join(' ')
      dialog.style.maxWidth = Math.max(0, width - 16) + 'px'
      dialog.style.maxHeight = Math.max(0, height - chromeClearance) + 'px'
    }
    fit()
    const opener = document.activeElement
    dialog.showModal()
    // React focuses fields before the dialog is shown, when they cannot take the focus yet.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    const observer = new ResizeObserver(fit)
    if (shell) observer.observe(shell)
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      dialog.close()
      // Leaving a question also closes the window that asked it. The browser then finds nothing to return to.
      queueMicrotask(() => {
        if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected &&
          !document.querySelector('dialog:modal')) opener.focus()
      })
    }
  }, [])
  return ref
}
