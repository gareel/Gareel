import { cn } from "@/lib/utils";
import type { CSSProperties } from "react";

// Text with a light moving over it, while something is going on. The movement is the shimmer class of shadcn's style sheet.
export const Shimmer = ({
  children,
  as: Component = "p",
  className,
}: {
  children: string;
  as?: "p" | "span";
  className?: string;
}) => (
  <Component
    className={cn("shimmer inline-block text-muted-foreground", className)}
    style={
      {
        "--shimmer-angle": "0deg",
        "--shimmer-color": "var(--color-background)",
        "--shimmer-duration": "1.5s",
        "--shimmer-spread": `${children.length * 2}px`,
      } as CSSProperties
    }
  >
    {children}
  </Component>
);
