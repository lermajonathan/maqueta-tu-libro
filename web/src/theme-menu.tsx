import { useState } from 'react'
import { Desktop, Moon, Sun } from '@phosphor-icons/react'
import { IconButton, labelsEs as words, Popover, RadioGroup, useTheme } from '@kafka-ds/react'

const THEMES = [
  { value: 'light', label: words.themeLight, Icon: Sun },
  { value: 'dark', label: words.themeDark, Icon: Moon },
  { value: 'system', label: words.themeSystem, Icon: Desktop },
] as const

/** The theme in the header of a phone, where the three options of `ThemeToggle` do not fit. The button shows the one in use. */
export function ThemeMenu() {
  const { mode, setMode } = useTheme()
  const [open, setOpen] = useState(false)
  const current = THEMES.find(({ value }) => value === mode)!
  // A tap chooses and closes. With the arrows, which also click, the menu stays open to try each theme.
  const closeOnTap = (event: React.MouseEvent) => { if (event.detail > 0 && (event.target as Element).closest('label')) setOpen(false) }
  return (
    <Popover label={words.theme} placement="bottom-end" open={open} onOpenChange={setOpen}
      trigger={(props) => <IconButton Icon={current.Icon} label={`${words.theme}: ${current.label}`} variant="outline" {...props} />}>
      <div onClick={closeOnTap}>
        <RadioGroup label={words.theme} value={mode} onChange={setMode}
          options={THEMES.map(({ value, label, Icon }) => ({ value, label: <span className="theme-option"><Icon aria-hidden="true" size={20} />{label}</span> }))} />
      </div>
    </Popover>
  )
}
