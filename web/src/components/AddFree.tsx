import { useId, useState } from 'react'
import { useApp } from '../state/AppState'
import { MAX_FREE_TEXT } from '../lib/basket'

/** Write something on the list that is no particular product: "krpe", "nešto za desert". */
export function AddFree() {
  const { data, addFree } = useApp()
  const id = useId()
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = addFree(text)
    setMessage(problem)
    if (!problem) setText('')
  }
  // A one-line field would glue the rows of a pasted list together.
  function paste(e: React.ClipboardEvent) {
    const pasted = e.clipboardData.getData('text')
    if (text.trim() || !/\S\s*[\r\n]+\s*\S/.test(pasted)) return
    e.preventDefault()
    setMessage(addFree(pasted))
  }

  if (!data) return null // nothing to write on yet
  return (
    <form onSubmit={submit}>
      <label htmlFor={id} className="font-semibold">
        Što još trebate?
      </label>
      <div className="mt-1 flex gap-2.5">
        <input
          id={id}
          value={text}
          maxLength={MAX_FREE_TEXT * 4}
          onChange={(e) => (setText(e.target.value), setMessage(null))}
          onPaste={paste}
          placeholder="npr. krpe, nešto za desert"
          enterKeyHint="done"
          autoComplete="off"
          aria-describedby={`${id}-m`}
          className="min-h-12 w-full min-w-0 rounded-lg border-2 border-ink bg-card px-3"
        />
        <button type="submit" className="min-h-12 shrink-0 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
          Dopiši
        </button>
      </div>
      <p id={`${id}-m`} role="status" className={message ? 'mt-1 text-miss' : 'mt-1 text-sm text-ink-soft'}>
        {message ?? 'Više stavki odvojite zarezom.'}
      </p>
    </form>
  )
}
