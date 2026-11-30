"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

const SECTIONS = [
  { href: "/gastos", label: "Gastos" },
  { href: "/tarjetas", label: "Tarjetas" },
] as const

/** The app's sections; the current one is marked with `aria-current`. */
export function AppNav({ className }: { className?: string }) {
  const pathname = usePathname()

  return (
    <nav aria-label="Secciones" className={cn("flex items-center gap-1", className)}>
      {SECTIONS.map((section) => {
        const current = pathname === section.href || pathname.startsWith(`${section.href}/`)
        return (
          <Link
            key={section.href}
            href={section.href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "inline-flex h-10 items-center rounded-md px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 pointer-fine:h-8 pointer-fine:px-2.5",
              current ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            {section.label}
          </Link>
        )
      })}
    </nav>
  )
}
