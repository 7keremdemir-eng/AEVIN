import { X } from 'lucide-react';
import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { PublicUser } from '../../shared/protocol';
import { rankOf } from '../../shared/rating';
import { asset } from '../base';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  busy?: boolean;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  block = false,
  busy = false,
  disabled,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className="btn"
      data-variant={variant}
      data-size={size}
      data-block={block}
      disabled={disabled || busy}
      {...rest}
    >
      {busy && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { label: string };

export function IconButton({ label, children, ...rest }: IconButtonProps) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}

export function Avatar({ id, size = 40 }: { id: string; size?: number }) {
  return (
    <span className="avatar" style={{ '--size': `${size}px` } as CSSProperties}>
      <img
        src={asset(`emoji/${id}.webp`)}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
      />
    </span>
  );
}

export function Person({ user, size = 38, detail }: { user: PublicUser; size?: number; detail?: ReactNode }) {
  return (
    <div className="person">
      <Avatar id={user.avatar} size={size} />
      <div>
        <span className="person-name">{user.name}</span>
        <small>{detail ?? <Rank user={user} />}</small>
      </div>
    </div>
  );
}

export function Rank({ user }: { user: PublicUser }) {
  if (user.bot) return <>Bot</>;
  return (
    <>
      {rankOf(user.rating, user.matches)} · <span className="num">{user.rating}</span>
    </>
  );
}

interface Option<T> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export function Segmented<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange(value: NoInfer<T>): void;
  hint?: ReactNode;
}) {
  const name = useId();
  return (
    <fieldset className="segmented">
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <label key={String(option.value)}>
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {hint && <small>{hint}</small>}
    </fieldset>
  );
}

export function Switch({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange(checked: boolean): void;
  disabled?: boolean;
}) {
  return (
    <label className="switch">
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
}

type RangeProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'max' | 'onChange'> & {
  value: number;
  max: number;
  onChange(value: number): void;
};

export function Range({ value, max, onChange, ...rest }: RangeProps) {
  return (
    <input
      type="range"
      className="range"
      min={0}
      max={max}
      value={value}
      style={{ '--fill': `${max > 0 ? (value / max) * 100 : 0}%` } as CSSProperties}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      {...rest}
    />
  );
}

export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      data-wide={wide}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Karartılan alana basınca kapanır.
      onPointerDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <IconButton label="Kapat" onClick={onClose}>
          <X size={20} />
        </IconButton>
      </header>
      <div className="dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  );
}

export interface MenuItem {
  label: string;
  icon: ReactNode;
  danger?: boolean;
  onSelect(): void;
}

/** Düğmenin üstünde (ya da altında) açılan kısa liste. */
export function Menu({ label, icon, items }: { label: string; icon: ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);

  const move = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      root.current?.querySelector('button')?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const all = [...(root.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const step = event.key === 'ArrowDown' ? 1 : -1;
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: tuşlar içteki menü öğelerinden gelir
    <div className="menu" ref={root} onKeyDown={move}>
      <IconButton label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}
      </IconButton>
      {open && (
        <div role="menu" aria-label={label}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              data-danger={item.danger}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange(value: NoInfer<T>): void;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Sözcük markası: A ve V harfleri tahtanın haneleridir (biri yukarı, biri
 * aşağı bakan üçgen).
 */
export function Wordmark({ height = 22 }: { height?: number }) {
  return (
    <svg viewBox="0 0 98 22" height={height} role="img" aria-label="Tavla" fill="currentColor">
      <path d="M0 0h18v5H11.6v17H6.4V5H0z" />
      <path d="M26 0 36.5 22h-21z" fill="var(--tea-hot)" />
      <path d="M36.5 0h21L47 22z" />
      <path d="M61 0h5.2v17H77v5H61z" />
      <path d="M87.5 0 98 22H77z" fill="var(--tea-hot)" />
    </svg>
  );
}
