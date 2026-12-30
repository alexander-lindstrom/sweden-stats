import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * The app's button, for actions. Navigation (the sidebar's levels and datasets,
 * view tabs, breadcrumbs, list rows) is not a button in this sense and stays bespoke.
 *
 * `outline` is the toolbar's bordered button, `ghost` everything quieter. `active`
 * marks one that is on (a pressed toggle, an open popover); say which with
 * aria-pressed or aria-expanded. A tone other than the neutral one is classes on top
 * (`hover:text-danger-400 hover:bg-danger-50`), which win over the variant's.
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        outline:
          "border border-neutral-200 bg-background text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700 data-[active]:bg-brand-50 data-[active]:border-brand-200 data-[active]:text-brand-600",
        ghost:
          "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700 data-[active]:bg-brand-50 data-[active]:text-brand-600",
      },
      size: {
        xs: "h-6 px-1.5 text-xs rounded-md",
        sm: "h-7 px-2.5 text-xs",
        md: "h-8 px-3 text-xs",
        icon: "h-7 w-7",
        "icon-sm": "h-6 w-6 rounded-md",
      },
    },
    defaultVariants: {
      variant: "outline",
      size: "sm",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  /** On: a pressed toggle or an open popover. */
  active?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, active, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        data-active={active ? "" : undefined}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button }
