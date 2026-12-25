import { useState } from 'react'
import { useApp } from '../state/AppState'

/** Choose, add, rename and delete shopping lists. The open list is the basket. */
export function ListSwitcher() {
  const { data, openList, createList, renameList, deleteOpenList } = useApp()
  const [mode, setMode] = useState<'new' | 'rename' | 'delete' | null>(null)
  const [name, setName] = useState('')
  if (!data) return null
  const { lists, list } = data

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (mode === 'new') createList(name)
    if (mode === 'rename') renameList(name)
    setMode(null)
    setName('')
  }
  const link = 'min-h-11 pr-3 font-semibold text-sea underline underline-offset-4'

  return (
    <div className="mt-3">
      {lists.length > 1 && (
        <label className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
          Popis
          <select value={list.id} onChange={(e) => openList(e.target.value)} className="min-h-12 grow rounded-lg border-2 border-ink bg-card px-3 font-normal">
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.items.length})
              </option>
            ))}
          </select>
        </label>
      )}
      {mode === null && (
        <div className="flex flex-wrap">
          <button type="button" onClick={() => (setMode('new'), setName(''))} className={link}>
            Novi popis
          </button>
          <button type="button" onClick={() => (setMode('rename'), setName(list.name))} className={link}>
            Preimenuj
          </button>
          {lists.length > 1 && (
            <button type="button" onClick={() => setMode('delete')} className={link}>
              Obriši popis
            </button>
          )}
        </div>
      )}
      {(mode === 'new' || mode === 'rename') && (
        <form onSubmit={submit} className="mt-2 flex items-end gap-2.5">
          <label className="grow font-semibold">
            {mode === 'new' ? 'Ime novog popisa' : 'Novo ime popisa'}
            <input
              autoFocus
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              placeholder="npr. Roštilj"
              className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal"
            />
          </label>
          <button type="submit" className="min-h-12 rounded-lg bg-sea px-4 font-semibold text-white hover:bg-sea-dark">
            {mode === 'new' ? 'Napravi' : 'Spremi'}
          </button>
          <button type="button" onClick={() => setMode(null)} className="min-h-12 px-1 font-semibold text-sea">
            Odustani
          </button>
        </form>
      )}
      {mode === 'delete' && (
        <div role="group" aria-label={`Obrisati popis ${list.name}?`} className="mt-2 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => (deleteOpenList(), setMode(null))} className="min-h-12 rounded-lg bg-miss px-4 font-semibold text-white">
            Da, obriši „{list.name}”
          </button>
          <button type="button" autoFocus onClick={() => setMode(null)} className="min-h-12 px-2 font-semibold text-sea">
            Odustani
          </button>
        </div>
      )}
    </div>
  )
}
