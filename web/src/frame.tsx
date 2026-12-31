// What surrounds every screen: the header, with its own tools for each one, and the signature.
import { useEffect, useState, type ReactNode } from 'react'
import { BookOpen } from '@phosphor-icons/react'
import { Link, ThemeToggle } from '@kafka-ds/react'

export const REPO = 'https://github.com/lermajonathan/maqueta-tu-libro'

const PHONE = '(max-width: 719px)'

export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches)
  useEffect(() => {
    const query = window.matchMedia(PHONE)
    const follow = () => setPhone(query.matches)
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  return phone
}

export function Header({ children, action }: { children?: ReactNode; action?: ReactNode }) {
  const phone = usePhone()
  return (
    <header className="top">
      <p className="brand"><span className="brand-mark"><BookOpen aria-hidden="true" size={22} weight="bold" /></span><span className="brand-name">Maqueta tu libro</span></p>
      {children && <div className="top-middle">{children}</div>}
      <div className="top-tools">{!phone && <ThemeToggle iconOnly />}{action}</div>
    </header>
  )
}

/** On a phone the theme is chosen here: the header keeps its room for the name and the action. */
export function Footer() {
  const phone = usePhone()
  return (
    <footer className="foot">
      <p>Hecho con <Link href="https://kafka-ds.jonathanlerma.com" external>Kafka DS</Link> · Composición en Literata (OFL) · Iconos Phosphor (MIT)</p>
      <p>Diseñado y construido por <strong><Link href="https://ux.jonathanlerma.com" external>Jonathan Lerma</Link></strong></p>
      {phone && <ThemeToggle />}
    </footer>
  )
}
