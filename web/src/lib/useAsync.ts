import { useEffect, useState } from 'react'

export type AsyncState<T> = { status: 'idle' } | { status: 'loading' } | { status: 'done'; value: T } | { status: 'error'; message: string }

/** Run an API call when deps change; cancels the previous call. Pass null to stay idle. */
export function useAsync<T>(fn: ((signal: AbortSignal) => Promise<T>) | null, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ status: 'idle' })
  useEffect(() => {
    if (!fn) {
      setState({ status: 'idle' })
      return
    }
    const ctrl = new AbortController()
    setState((s) => (s.status === 'done' ? s : { status: 'loading' }))
    fn(ctrl.signal).then(
      (value) => !ctrl.signal.aborted && setState({ status: 'done', value }),
      (e: Error) => {
        if (ctrl.signal.aborted || e?.name === 'AbortError') return
        setState({ status: 'error', message: e?.message || 'Nešto nije u redu. Pokušajte ponovno.' })
      },
    )
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}
