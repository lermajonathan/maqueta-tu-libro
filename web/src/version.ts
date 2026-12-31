import { useEffect, useRef, useState } from 'react'

export type Version = { isOutdated: () => Promise<boolean>; reload: () => void }

/** The program of a page: its name changes with every version. */
const programOf = (page: Document) => page.querySelector('script[type="module"]')?.getAttribute('src')

/** Whether the server already has a newer version than the page that is open. Without a clear answer, no. */
export async function isOutdated(): Promise<boolean> {
  try {
    const answer = await fetch('/', { cache: 'no-store' })
    if (!answer.ok) return false
    const newest = programOf(new DOMParser().parseFromString(await answer.text(), 'text/html'))
    return Boolean(newest) && newest !== programOf(document)
  } catch {
    return false
  }
}

/** Looks for a new version when the person comes back to this screen. It arrives by itself if there is nothing to lose; if there is, this says so. */
export function useNewVersion({ isOutdated, reload }: Version, looking: boolean, nothingToLose: boolean): boolean {
  const [outdated, setOutdated] = useState(false)
  const arrived = useRef(false)
  useEffect(() => {
    if (!looking) return
    let current = true // what is there to lose may change while the server answers
    const look = async () => {
      if (!(await isOutdated()) || !current) return
      if (!nothingToLose) setOutdated(true)
      else if (document.hasFocus()) reload() // without the focus, a window to choose the file may be open
    }
    if (arrived.current) look()
    arrived.current = true
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => {
      current = false
      window.removeEventListener('focus', look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [isOutdated, reload, looking, nothingToLose])
  return outdated
}
