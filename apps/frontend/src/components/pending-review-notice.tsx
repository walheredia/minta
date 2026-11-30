"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronRight, ListChecks } from "lucide-react"
import { apiFetch } from "@/lib/api-client"
import { reviewPath } from "@/lib/statement-imports"

interface PendingReviewCount {
  count: number
  /** The oldest import that still has Pending Review Expenses. */
  statementImportId: string | null
}

interface PendingReviewNoticeProps {
  /** Changes whenever the Expenses may have changed, to count them again. */
  refreshKey: string
}

/**
 * "Tenés N gastos por revisar": a slim banner above the Gastos list that
 * takes the User back to the review of the oldest import with Pending Review
 * Expenses. Renders nothing when nothing is pending; a failed count is
 * secondary, so it also renders nothing.
 */
export function PendingReviewNotice({ refreshKey }: PendingReviewNoticeProps) {
  const [pending, setPending] = useState<PendingReviewCount | null>(null)

  useEffect(() => {
    let cancelled = false
    async function fetchCount() {
      try {
        const response = await apiFetch("/api/expenses/pending-review/count")
        const next = response.ok ? ((await response.json()) as PendingReviewCount) : null
        if (!cancelled) setPending(next)
      } catch {
        if (!cancelled) setPending(null)
      }
    }
    void fetchCount()
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  if (!pending || pending.count === 0 || !pending.statementImportId) return null

  return (
    <Link
      href={reviewPath(pending.statementImportId)}
      className="group/notice animate-in fade-in flex items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm shadow-xs ring-1 ring-primary/30 transition-colors duration-200 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none motion-reduce:animate-none dark:shadow-none"
    >
      <ListChecks aria-hidden className="size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 font-medium text-foreground">
        Tenés {pending.count === 1 ? "1 gasto" : `${pending.count} gastos`} por revisar
      </span>
      <span className="flex shrink-0 items-center gap-0.5 text-primary">
        Revisar
        <ChevronRight aria-hidden className="size-4 transition-transform group-hover/notice:translate-x-0.5 motion-reduce:transition-none" />
      </span>
    </Link>
  )
}
