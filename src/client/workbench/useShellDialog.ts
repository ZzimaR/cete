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
      dialog.style.inset = [top, window.innerWidth - right, window.innerHeight - bottom, left].map(px => px + 'px').join(' ')
      dialog.style.maxWidth = Math.max(0, width - 16) + 'px'
      dialog.style.maxHeight = Math.max(0, height - 16) + 'px'
    }
    fit()
    dialog.showModal()
    const observer = new ResizeObserver(fit)
    if (shell) observer.observe(shell)
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      dialog.close()
    }
  }, [])
  return ref
}
