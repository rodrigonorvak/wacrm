import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-24 w-full rounded-2xl px-4 py-3 text-base leading-relaxed lg:text-sm border border-transparent bg-field text-foreground transition-[background-color,border-color] outline-none placeholder:text-muted-foreground focus-visible:border-primary/60 focus-visible:bg-field-focus disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
