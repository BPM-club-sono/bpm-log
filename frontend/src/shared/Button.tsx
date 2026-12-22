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

const INACTIF =
  "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-surface-muted disabled:text-fg-subtle";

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
      className={`appui relative inline-flex h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold ${
        loading ? "cursor-progress" : INACTIF
      } ${variants[variant]} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <span className={`inline-flex items-center justify-center gap-2 ${loading ? "attend" : ""}`}>
        {children}
      </span>
      {loading && <span aria-hidden className="rond" />}
    </button>
  );
}
