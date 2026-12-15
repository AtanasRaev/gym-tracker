import { useRef } from 'react'

interface Props {
  name: string
  next?: string
  linked: boolean
  canAdd: boolean
  onLink: (linked: boolean) => void
  onSearch: () => void
}

export default function SupersetButton({ name, next, linked, canAdd, onLink, onSearch }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  if (linked && next) {
    return (
      <button type="button" className="chip" aria-pressed="true" onClick={() => onLink(false)}>
        Unlink superset · {next}
      </button>
    )
  }
  return (
    <>
      <button
        type="button"
        className="chip"
        disabled={!next && !canAdd}
        onClick={() => next ? dialog.current?.showModal() : onSearch()}
      >
        Superset
      </button>
      {next && (
        <dialog ref={dialog} className="superset-dialog" aria-label={`Superset with ${name}`}>
          <h3>Pair {name} with…</h3>
          <button type="button" className="button button--primary" onClick={() => {
            dialog.current?.close()
            onLink(true)
          }}>
            Next exercise · {next}
          </button>
          <button type="button" className="button" disabled={!canAdd} onClick={() => {
            dialog.current?.close()
            onSearch()
          }}>
            Search for another exercise
          </button>
          {!canAdd && <small>Workout limit reached (30 exercises).</small>}
          <button type="button" className="button button--ghost" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
        </dialog>
      )}
    </>
  )
}
