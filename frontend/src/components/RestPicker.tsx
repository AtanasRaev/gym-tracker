import { type CSSProperties, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

const rowHeight = 44
const pad = (n: number) => String(n).padStart(2, '0')

type WheelProps = {
  label: string
  initial: number
  max: number
  onChange: (value: number) => void
}

function Wheel({ label, initial, max, onChange }: WheelProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [value, setValue] = useState(initial)
  const start = useRef(initial)
  const drag = useRef<{ id: number; y: number; top: number } | null>(null)
  const moved = useRef(false)

  useEffect(() => {
    ref.current!.style.setProperty('--position', String(start.current))
    ref.current!.scrollTop = start.current * rowHeight
  }, [])

  function select(index: number) {
    const next = Math.max(0, Math.min(max, index))
    setValue(next)
    onChange(next)
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return
    drag.current = null
    const wheel = event.currentTarget
    const index = Math.round(wheel.scrollTop / rowHeight)
    wheel.scrollTop = index * rowHeight
    wheel.classList.remove('dragging')
    select(index)
  }

  return (
    <div className="rest-column">
      <span className="rest-unit" aria-hidden="true">{label === 'Minutes' ? 'min' : 'sec'}</span>
      <div
        className="rest-wheel"
        ref={ref}
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          moved.current = false
          // Keep native momentum scrolling on touch screens.
          if (event.pointerType === 'touch') return
          const wheel = event.currentTarget
          drag.current = { id: event.pointerId, y: event.clientY, top: wheel.scrollTop }
          ;(event.target as Element).setPointerCapture(event.pointerId)
          wheel.classList.add('dragging')
        }}
        onPointerMove={(event) => {
          const origin = drag.current
          if (origin?.id !== event.pointerId) return
          const delta = origin.y - event.clientY
          if (!moved.current && Math.abs(delta) < 4) return
          moved.current = true
          event.currentTarget.scrollTop = origin.top + delta
        }}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onScroll={({ currentTarget }) => {
          const position = currentTarget.scrollTop / rowHeight
          currentTarget.style.setProperty('--position', String(position))
          select(Math.round(position))
        }}
        onKeyDown={(event) => {
          const keys: Record<string, number> = {
            ArrowUp: value + 1, ArrowDown: value - 1, Home: 0, End: max,
            PageUp: value + 10, PageDown: value - 10,
          }
          if (!Object.hasOwn(keys, event.key)) return
          event.preventDefault()
          event.currentTarget.scrollTop = keys[event.key] * rowHeight
          select(keys[event.key])
        }}
      >
        {Array.from({ length: max + 1 }, (_, i) => (
          <div
            key={i}
            aria-hidden="true"
            className={i === value ? 'selected' : undefined}
            onClick={() => {
              if (moved.current) return
              ref.current!.scrollTop = i * rowHeight
              select(i)
            }}
          >
            <span style={{ '--row': i } as CSSProperties}>{pad(i)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

type Props = {
  exercise: string
  value: string
  onChange: (value: string) => void
}

function RestDialog({ exercise, value, onChange, close }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const initial = Number(value)
  const [minutes, setMinutes] = useState(Math.floor(initial / 60))
  const [seconds, setSeconds] = useState(initial % 60)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog ref={ref} className="rest-dialog" aria-label={`Rest for ${exercise}`} onCancel={close}>
      <div className="rest-actions">
        <button type="button" onClick={close}>Cancel</button>
        <strong>Rest time</strong>
        <button type="button" onClick={() => {
          onChange(String(minutes * 60 + seconds))
          close()
        }}>Done</button>
      </div>
      <div className="rest-wheels">
        <Wheel label="Minutes" initial={Math.floor(initial / 60)} max={60} onChange={(m) => {
          setMinutes(m)
          if (m === 60) setSeconds(0)
        }} />
        <Wheel label="Seconds" key={String(minutes === 60)} initial={seconds}
          max={minutes === 60 ? 0 : 59} onChange={setSeconds} />
      </div>
    </dialog>
  )
}

export default function RestPicker({ dialog, ...props }: Props & {
  dialog?: { open: boolean; setOpen: (open: boolean) => void }
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = dialog?.open ?? localOpen
  const setOpen = dialog?.setOpen ?? setLocalOpen
  const total = Number(props.value)
  const time = `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
  return (
    <div className="plan-field">
      <span>Rest (min:sec)</span>
      <button type="button" className="rest-value" aria-haspopup="dialog"
        aria-label={`Rest for ${props.exercise}, ${time}`} onClick={() => setOpen(true)}>
        {time} <ChevronDown size={16} aria-hidden />
      </button>
      {open && <RestDialog {...props} close={() => setOpen(false)} />}
    </div>
  )
}
