import { Minus, Plus } from "lucide-react";
import { DFButton } from "./Button";
import { stepValue } from "@/lib/planner-rules";
import { haptic } from "@/lib/haptics";
export function Stepper({
  label,
  value,
  onChange,
  step = 1,
  min = 0,
  max = Infinity,
  unit = "",
  disabled = false,
  hideLabel = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <span className={hideLabel ? "sr-only" : "text-body-sm font-semibold"}>{label}</span>
      <div className="flex items-center gap-2">
        <DFButton
          variant="quiet"
          size="icon"
          aria-label={`Decrease ${label}`}
          disabled={disabled || value <= min}
          onClick={() => {
            haptic(8);
            onChange(stepValue(value, -1, step, min, max));
          }}
        >
          <Minus size={16} />
        </DFButton>
        <span aria-live="polite" className="min-w-16 text-center text-body-sm tnum">
          {value} {unit}
        </span>
        <DFButton
          variant="quiet"
          size="icon"
          aria-label={`Increase ${label}`}
          disabled={disabled || value >= max}
          onClick={() => {
            haptic(8);
            onChange(stepValue(value, 1, step, min, max));
          }}
        >
          <Plus size={16} />
        </DFButton>
      </div>
    </div>
  );
}
