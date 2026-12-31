// Keeps the Word, the settings and the last book, in the memory of this tab. Nothing is stored: closing the tab forgets it all.
import { Trouble, type Book, type Settings, type TroubleCode } from './engine'

export interface State {
  file: File | null
  settings: Settings
  /** The title and the author written inside the Word. Many bring neither. */
  fromWord: { title: string; author: string }
  /** The last book that was made. While `working`, it is the one from before the change. */
  book: Book | null
  /** The book does not match the settings yet. */
  working: boolean
  trouble: TroubleCode | null
}

export interface Bookmaker {
  state: () => State
  subscribe: (listener: () => void) => () => void
  open: (file: File) => void
  change: (settings: Partial<Settings>) => void
  retry: () => void
  close: () => void
}

export const FIRST_SETTINGS: Settings = { size: 'a5', title: '', author: '', credits: '', notChapters: [] }
const NOTHING: State = { file: null, settings: FIRST_SETTINGS, fromWord: { title: '', author: '' }, book: null, working: false, trouble: null }

/** One book at a time: what changes while one is being made is sent when it ends. `wait` lets the person finish typing. */
export function createBookmaker(make: (file: File, settings: Settings) => Promise<Book>, wait = 600): Bookmaker {
  let state = NOTHING
  let visit = 0 // goes up with every Word, so that an answer to the one before is ignored
  let making = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const set = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((tell) => tell()) }

  async function compose() {
    const { file, settings } = state
    if (!file || making) return
    const mine = visit
    making = true
    const result = await make(file, settings).catch((error) => (error instanceof Trouble ? error : new Trouble('failed')))
    if (mine !== visit) return
    making = false
    const changed = state.settings !== settings
    if (result instanceof Trouble) set({ trouble: changed ? null : result.code, working: changed })
    else if (state.book || changed) set({ book: result, working: changed })
    else {
      const fromWord = { title: result.title, author: result.author }
      set({ book: result, working: false, fromWord, settings: { ...settings, ...fromWord } })
    }
    if (changed && !timer) void compose()
  }

  function start(next: State) {
    visit++
    making = false
    clearTimeout(timer)
    timer = undefined
    set(next)
  }

  return {
    state: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    open(file) { start({ ...NOTHING, file, working: true }); void compose() },
    change(settings) {
      clearTimeout(timer)
      timer = setTimeout(() => { timer = undefined; void compose() }, wait)
      set({ settings: { ...state.settings, ...settings }, working: true, trouble: null })
    },
    retry() { set({ working: true, trouble: null }); void compose() },
    close: () => start(NOTHING),
  }
}
