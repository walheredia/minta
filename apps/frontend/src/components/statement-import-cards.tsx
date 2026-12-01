"use client"

import { ChevronDown, CircleAlert, CircleCheck, ListChecks, LoaderCircle, LockKeyhole, TriangleAlert, X } from "lucide-react"
import Link from "next/link"
import { useState, type ReactNode } from "react"
import { cn } from "cn"
import { cardSurface } from "@/components/ui/card"
import { StatementImportPasswordForm } from "@/components/statement-import-password-form"
import { Button, buttonVariants } from "@/components/ui/button"
import { UndoImportDialog } from "@/components/undo-import-dialog"
import { canDismiss, canRetry, canReview, canUndo, isProcessing, isWaitingForPassword } from "@/lib/import-status"
import {
  importHeadline,
  importNews,
  importSourceLabel,
  reviewPath,
  totalsDifference,
  type StatementImport,
} from "@/lib/statement-imports"

interface StatementImportCardsProps {
  imports: StatementImport[]
  className?: string
  /** Hides a finished import's card. */
  onDismiss: (id: string) => void
  /** Re-opens the file picker: the original file is never kept (ADR 0008). */
  onRetry: () => void
  /** Undoes an import; resolves to an error message, or null when it worked. */
  onUndo: (id: string) => Promise<string | null>
  /** Sends an encrypted PDF's password; resolves to the error to show, or null. */
  onSubmitPassword: (id: string, password: string) => Promise<string | null>
}

interface StatusRowProps {
  icon: ReactNode
  title: string
  meta: ReactNode
  /** Omitted for a card the User acts on (a live region mustn't hold a form). */
  role?: "status" | "alert"
  actions?: ReactNode
}

// One compact row per import: state icon, a one-line headline, muted
// details beneath, and at most a couple of actions on the right (DESIGN.md,
// "Async job status card").
function StatusRow({ icon, title, meta, role, actions }: StatusRowProps) {
  return (
    <li className="animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none">
      <div
        role={role}
        className={cn(cardSurface, "flex items-start gap-3 px-4 py-3")}
      >
        <span className="mt-0.5 shrink-0">{icon}</span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="truncate text-sm font-medium text-foreground">{title}</p>
          <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">{meta}</div>
        </div>
        {actions && <div className="-my-1 flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
    </li>
  )
}

function DismissButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      className="size-10 text-muted-foreground pointer-fine:size-8"
      aria-label={`Ocultar ${label}`}
      onClick={onClick}
    >
      <X />
    </Button>
  )
}

function ImportCard({ statementImport, onDismiss, onRetry, onUndo, onSubmitPassword }: { statementImport: StatementImport } & Omit<StatementImportCardsProps, "imports" | "className">) {
  const { id } = statementImport
  const source = importSourceLabel(statementImport)

  if (isWaitingForPassword(statementImport)) {
    return (
      <StatusRow
        icon={<LockKeyhole aria-hidden className="size-4 text-primary" />}
        title="Tu PDF tiene contraseña"
        meta={
          <>
            <p className="truncate">{source}</p>
            <StatementImportPasswordForm onSubmit={(password) => onSubmitPassword(id, password)} />
          </>
        }
      />
    )
  }

  if (canRetry(statementImport)) {
    return (
      <StatusRow
        role="alert"
        icon={<CircleAlert aria-hidden className="size-4 text-destructive" />}
        title="No pudimos importar el resumen"
        meta={
          <>
            <p className="truncate">{source}</p>
            <p>{statementImport.failureReason}</p>
            <Button
              type="button"
              variant="outline"
              size="compact"
              className="mt-2 self-start text-foreground"
              onClick={onRetry}
            >
              Reintentar
            </Button>
          </>
        }
        actions={<DismissButton label={`el error de ${source}`} onClick={() => onDismiss(id)} />}
      />
    )
  }

  const headline = importHeadline(statementImport)
  if (isProcessing(statementImport) || !headline) {
    return (
      <StatusRow
        role="status"
        icon={
          <LoaderCircle aria-hidden className="size-4 animate-spin text-primary motion-reduce:animate-none" />
        }
        title="Leyendo tu resumen…"
        meta={<p className="truncate">{source}</p>}
      />
    )
  }

  if (canReview(statementImport)) {
    return (
      <StatusRow
        role="status"
        icon={<ListChecks aria-hidden className="size-4 text-primary" />}
        title={headline}
        meta={
          <>
            {(statementImport.summary?.pendingReviewCount ?? 0) > 0 && (
              <p>{statementImport.summary!.pendingReviewCount} por revisar</p>
            )}
            {importNews(statementImport).map((line) => (
              <p key={line}>{line}</p>
            ))}
            <Link
              href={reviewPath(id)}
              className={cn(buttonVariants({ variant: "outline", size: "compact" }), "mt-2 self-start text-foreground")}
            >
              Revisar
            </Link>
          </>
        }
      />
    )
  }

  // COMPLETED (passwords arrive with their own ticket). When the lines don't
  // add up to the Statement, say by how much: a line may be missing.
  const difference = totalsDifference(statementImport)
  return (
    <StatusRow
      role="status"
      icon={
        difference ? (
          <TriangleAlert aria-hidden className="size-4 text-warning" />
        ) : (
          <CircleCheck aria-hidden className="size-4 text-primary" />
        )
      }
      title={headline}
      meta={
        <>
          {importNews(statementImport).map((line) => (
            <p key={line}>{line}</p>
          ))}
          {difference && (
            <div className="mt-1 text-foreground">
              <p>Lo que leímos no suma lo mismo que el resumen.</p>
              <p className="tabular-nums">{difference}</p>
            </div>
          )}
          {canUndo(statementImport) && (
            <UndoImportDialog
              className="mt-1"
              expenseCount={statementImport.summary?.expenseCount ?? 0}
              hasPayment={statementImport.hasPayment}
              onUndo={() => onUndo(id)}
            />
          )}
        </>
      }
      actions={<DismissButton label={headline} onClick={() => onDismiss(id)} />}
    />
  )
}

function finishedLabel(finished: StatementImport[]): string {
  const failed = finished.filter(canRetry).length
  if (failed === 0) return `${finished.length} importaciones listas`
  return `${finished.length} importaciones terminadas · ${failed === 1 ? "1 falló" : `${failed} fallaron`}`
}

/**
 * Several finished imports fold into one line ("3 importaciones listas"),
 * so they don't push the list down; "Ver" unfolds their cards.
 */
function FinishedImports({ finished, children }: { finished: StatementImport[]; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const anyFailed = finished.some(canRetry)
  return (
    <>
      <li className="animate-in fade-in duration-200 motion-reduce:animate-none">
        <div className={cn(cardSurface, "flex items-center gap-3 py-1.5 pr-1.5 pl-4")}>
          {anyFailed ? (
            <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
          ) : (
            <CircleCheck aria-hidden className="size-4 shrink-0 text-primary" />
          )}
          <p className="min-w-0 flex-1 truncate text-sm text-foreground">{finishedLabel(finished)}</p>
          <Button
            type="button"
            variant="ghost"
            size="compact"
            className="text-muted-foreground"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? "Ocultar" : "Ver"}
            <ChevronDown
              aria-hidden
              className={cn("transition-transform motion-reduce:transition-none", expanded && "rotate-180")}
            />
          </Button>
        </div>
      </li>
      {expanded && children}
    </>
  )
}

/**
 * Status cards for the Household's active Statement Imports, newest first.
 * Imports still running or waiting for the User are always cards; finished
 * ones fold into one line when there are two or more.
 */
export function StatementImportCards({
  imports,
  onDismiss,
  onRetry,
  onUndo,
  onSubmitPassword,
  className,
}: StatementImportCardsProps) {
  if (imports.length === 0) return null

  const card = (statementImport: StatementImport) => (
    <ImportCard
      key={statementImport.id}
      statementImport={statementImport}
      onDismiss={onDismiss}
      onRetry={onRetry}
      onUndo={onUndo}
      onSubmitPassword={onSubmitPassword}
    />
  )
  const finished = imports.filter(canDismiss)
  const folded = finished.length >= 2
  const active = folded ? imports.filter((item) => !canDismiss(item)) : imports

  return (
    <ul aria-label="Importaciones de resúmenes" className={cn("flex min-w-0 flex-col gap-2", className)}>
      {active.map(card)}
      {folded && <FinishedImports finished={finished}>{finished.map(card)}</FinishedImports>}
    </ul>
  )
}
