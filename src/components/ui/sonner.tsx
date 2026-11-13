import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      // sonner draws its own surface: point it at the app's colours, so toasts match cards
      style={
        {
          "--normal-bg": "var(--cream)",
          "--normal-text": "var(--ink)",
          "--normal-border": "color-mix(in oklch, var(--line) 70%, transparent)",
          "--border-radius": "18px",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-2xl group-[.toaster]:bg-cream group-[.toaster]:text-ink group-[.toaster]:border-line/70 group-[.toaster]:shadow-soft",
          // sonner styles its own description grey, so this one has to win
          description: "group-[.toast]:!text-inksoft",
          actionButton:
            "group-[.toast]:!rounded-full group-[.toast]:!bg-ink group-[.toast]:!px-3 group-[.toast]:!text-cream group-[.toast]:!font-semibold",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
