import { useEffect, useId, useRef, useState } from 'react'

// ---------------------------------------------------------------------------
//  منوی سفارشی — جای منوی پیش‌فرضِ مرورگر
//  بسته با Escape یا کلیکِ بیرون؛ با کیبورد (بالا/پایین/Enter) هم کار می‌کند.
// ---------------------------------------------------------------------------

export interface PickerOption {
  value: string
  label: string
  hint?: string
}

interface Props {
  label?: string
  value: string
  options: PickerOption[]
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
}

export default function Picker({
  label,
  value,
  options,
  onChange,
  placeholder = 'انتخاب کن',
  className = '',
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = `${useId()}-list`

  const current = options.find((option) => option.value === value) ?? null

  // فقط با باز شدن، فهرست فوکوس می‌گیرد و گزینهٔ فعلی فعال می‌شود.
  // (وابسته به options نباشد؛ آرایهٔ تازه در هر رندر، حالت را برمی‌گرداند.)
  const latest = useRef({ options, value })
  latest.current = { options, value }
  useEffect(() => {
    if (!open) return
    const index = latest.current.options.findIndex((option) => option.value === latest.current.value)
    setActive(index < 0 ? 0 : index)
    const timer = window.setTimeout(() => listRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('touchstart', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const choose = (next: string) => {
    onChange(next)
    setOpen(false)
    buttonRef.current?.focus()
  }

  const onButtonKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      setActive((index) =>
        event.key === 'ArrowDown'
          ? Math.min(options.length - 1, index + 1)
          : Math.max(0, index - 1),
      )
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (open) {
        const option = options[active]
        if (option) choose(option.value)
        return
      }
      setOpen(true)
    }
  }

  const onListKey = (event: React.KeyboardEvent<HTMLUListElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((index) => Math.min(options.length - 1, index + 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(0, index - 1))
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setActive(0)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      setActive(options.length - 1)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const option = options[active]
      if (option) choose(option.value)
      return
    }
    if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div className={`picker ${className}`} ref={rootRef} data-open={open ? '1' : '0'}>
      {label && <span className="picker-label">{label}</span>}
      <button
        ref={buttonRef}
        type="button"
        className="picker-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onButtonKey}
      >
        <span className={`picker-value ${current ? '' : 'is-empty'}`}>
          {current?.label ?? placeholder}
        </span>
        <span className="picker-caret" aria-hidden="true" />
      </button>

      {open && (
        <ul
          id={listId}
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          className="picker-list"
          aria-label={label ?? placeholder}
          aria-activedescendant={`${listId}-${active}`}
          onKeyDown={onListKey}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              className={[
                'picker-item',
                index === active ? 'is-active' : '',
                option.value === value ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{ animationDelay: `${index * 34}ms` }}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option.value)}
            >
              <span className="picker-item-label">{option.label}</span>
              {option.hint && <em className="picker-item-hint">{option.hint}</em>}
              {option.value === value && (
                <span className="picker-tick" aria-hidden="true">
                  ✓
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
