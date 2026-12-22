import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "ghost" | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}

// `primary` : l'action de l'écran, une seule à la fois. `ghost` : les autres.
const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-on hover:bg-accent-hover",
  ghost: "border border-line-strong bg-transparent text-fg hover:bg-surface-muted",
  danger: "bg-danger text-danger-on hover:bg-danger-hover",
};

export function Button({
  variant = "primary",
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition active:scale-[0.98] disabled:scale-100 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-surface-muted disabled:text-fg-subtle ${variants[variant]} ${className}`}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? "…" : children}
    </button>
  );
}
