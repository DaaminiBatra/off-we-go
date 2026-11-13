import clsx from 'clsx'
import { motion } from 'framer-motion'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'soft'; size?: 'md' | 'lg' | 'sm' }

export function Button({ variant = 'primary', size = 'md', className, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={clsx(
        'inline-flex items-center justify-center gap-2 font-bold transition-[transform,box-shadow,background] duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer select-none',
        'active:translate-x-[2px] active:translate-y-[2px]',
        size === 'lg' && 'text-lg px-7 py-3.5 rounded-2xl',
        size === 'md' && 'px-5 py-2.5 rounded-xl',
        size === 'sm' && 'text-sm px-3 py-1.5 rounded-lg',
        variant === 'primary' && 'bg-marigold border-2 border-ink text-ink shadow-[3px_4px_0_#22306b] hover:shadow-[5px_6px_0_#22306b] active:shadow-[1px_2px_0_#22306b]',
        variant === 'soft' && 'bg-card border-2 border-ink text-ink shadow-[2px_3px_0_#22306b33] hover:bg-paper-deep',
        variant === 'ghost' && 'text-ink-soft hover:text-ink hover:bg-paper-deep',
        className,
      )}
    />
  )
}

export function Chip({ selected, children, onClick, className, title }: { selected?: boolean; children: ReactNode; onClick?: () => void; className?: string; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={title}
      className={clsx(
        'px-3.5 py-1.5 rounded-full border-2 text-sm font-semibold transition-colors cursor-pointer',
        selected ? 'bg-ink text-paper border-ink' : 'bg-card border-ink/25 text-ink hover:border-ink',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** Segmented choice: one of a few options, big and tappable. */
export function Choice<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string; hint?: string; icon?: ReactNode }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <fieldset>
      <legend className="font-bold mb-2">{label}</legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${options.length > 3 ? 130 : 150}px, 1fr))` }}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={clsx(
              'text-left rounded-xl border-2 px-3.5 py-2.5 transition-all cursor-pointer',
              value === o.value ? 'border-ink bg-marigold/30 shadow-[2px_3px_0_#22306b]' : 'border-ink/20 bg-card hover:border-ink/60',
            )}
          >
            <span className="flex items-center gap-2 font-bold">{o.icon}{o.label}</span>
            {o.hint && <span className="block text-sm text-ink-soft leading-snug mt-0.5">{o.hint}</span>}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function Hearts({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="flex gap-0.5" role="radiogroup" aria-label={`How much do you love ${label}?`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <motion.button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} heart${n > 1 ? 's' : ''}`}
          whileTap={{ scale: 1.35 }}
          onClick={(e) => { e.stopPropagation(); onChange(value === n ? 0 : n) }}
          className="text-xl leading-none p-0.5 cursor-pointer"
        >
          <span className={n <= value ? '' : 'grayscale opacity-30'}>❤️</span>
        </motion.button>
      ))}
    </div>
  )
}

export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={clsx('font-hand text-xl text-ink-soft leading-tight', className)}>{children}</p>
}
