import { Alert, Button } from '@kafka-ds/react'
import type { TroubleCode } from './engine'
import { TROUBLES } from './words'

export function TroubleAlert({ code, onRetry }: { code: TroubleCode; onRetry: () => void }) {
  const { title, body, again } = TROUBLES[code]
  return <Alert tone="danger" urgent title={title} action={again && <Button variant="outline" onClick={onRetry}>Volver a intentar</Button>}>{body}</Alert>
}
