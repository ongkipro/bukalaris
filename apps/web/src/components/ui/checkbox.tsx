import { cn } from "cn"

/**
 * A native checkbox (works without JavaScript, submits with its form) drawn like the other controls. Base UI's checkbox renders a hidden input with an
 * inline style, which our production CSP refuses (D-88).
 */
function Checkbox({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn(
        "relative size-4 shrink-0 cursor-pointer appearance-none rounded-sm border border-input bg-background transition-colors before:absolute before:inset-0 before:m-auto before:size-2.5 before:scale-0 before:bg-primary-foreground before:transition-transform before:[clip-path:polygon(14%_44%,0_65%,50%_100%,100%_16%,80%_0,43%_62%)] checked:border-primary checked:bg-primary checked:before:scale-100 indeterminate:border-primary indeterminate:bg-primary indeterminate:before:h-0.5 indeterminate:before:scale-100 indeterminate:before:[clip-path:none] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive motion-reduce:before:transition-none",
        className
      )}
      {...props}
    />
  )
}

export { Checkbox }
