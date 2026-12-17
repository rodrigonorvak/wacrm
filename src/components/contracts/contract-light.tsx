import type { ContractLightState } from "@/lib/contracts/active";
import { cn } from "@/lib/utils";

/** Small steady light, like a phone's camera indicator: green = active, off = expired. */
export function ContractLight({ state, className }: { state: ContractLightState; className?: string }) {
  return (
    <span
      role="img"
      aria-label={state.label}
      title={state.label}
      className={cn(
        "inline-block size-[7px] shrink-0 rounded-full",
        state.active
          ? "bg-[#34d158] shadow-[0_0_3px_rgb(52_209_88_/_90%),0_0_9px_2px_rgb(52_209_88_/_45%)]"
          : "bg-muted-foreground/35",
        className,
      )}
    />
  );
}
