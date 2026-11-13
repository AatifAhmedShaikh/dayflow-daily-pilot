import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonStyles = cva(
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[transform,background-color,border-color,color,box-shadow] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        solid:
          "bg-ink text-cream shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(0_0_0/0.18),0_6px_14px_-8px_rgb(0_0_0/0.45)] hover:bg-ink/90",
        accent: "bg-amber text-onamber hover:brightness-[1.03]",
        olive:
          "bg-olive text-cream shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_2px_rgb(0_0_0/0.14),0_6px_14px_-8px_var(--olive)] hover:brightness-[1.06]",
        outline:
          "border border-ink/15 bg-cream text-ink shadow-[0_1px_1px_rgb(0_0_0/0.04)] hover:border-ink/35 hover:bg-sand",
        quiet:
          "border border-line bg-cream/70 text-inksoft hover:border-ink/25 hover:bg-cream hover:text-ink",
        ghost: "text-inksoft hover:bg-ink/5 hover:text-ink",
        danger: "border border-rose/60 text-rose hover:bg-rose/10",
        destructive: "bg-rose text-cream hover:bg-rose/90",
      },
      size: {
        sm: "h-9 px-3.5 text-meta",
        md: "h-11 px-5 text-body-sm",
        lg: "h-12 px-6 text-body",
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
