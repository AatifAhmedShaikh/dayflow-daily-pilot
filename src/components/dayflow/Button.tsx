import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-transform active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 whitespace-nowrap",
  {
    variants: {
      variant: {
        solid: "bg-ink text-cream hover:bg-ink/90",
        accent: "bg-amber text-ink hover:brightness-[1.03]",
        olive: "bg-olive text-cream hover:brightness-[1.05]",
        outline: "border border-ink/25 text-ink hover:border-ink/50 hover:bg-ink/5",
        quiet: "border border-line text-inksoft hover:bg-ink/5",
        ghost: "text-inksoft hover:bg-ink/5",
        danger: "border border-rose text-rose hover:bg-rose/10",
      },
      size: {
        sm: "h-9 px-3.5 text-[13px]",
        md: "h-11 px-5 text-[14px]",
        lg: "h-12 px-6 text-[15px]",
        icon: "h-9 w-9",
      },
      block: { true: "w-full", false: "" },
    },
    defaultVariants: { variant: "solid", size: "md", block: false },
  },
);

export type DFButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonStyles>;

export const DFButton = React.forwardRef<HTMLButtonElement, DFButtonProps>(
  ({ className, variant, size, block, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonStyles({ variant, size, block }), className)}
      {...props}
    />
  ),
);
DFButton.displayName = "DFButton";

export { buttonStyles };
