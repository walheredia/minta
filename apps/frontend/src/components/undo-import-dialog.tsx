"use client"

import { useState } from "react"
import { CircleAlert } from "lucide-react"
import { cn } from "cn"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

interface UndoImportDialogProps {
  /** How many Expenses the import recorded, to say what goes. */
  expenseCount: number
  /** A Statement Payment is recorded on its Statement: it goes too. */
  hasPayment?: boolean
  /** Undoes the import; resolves to an error message, or null when it worked. */
  onUndo: () => Promise<string | null>
  /** The trigger's text. */
  label?: string
  className?: string
}

function expensesGo(count: number): string {
  return count === 1 ? "Se borra el gasto que cargó." : `Se borran los ${count} gastos que cargó.`
}

/**
 * "Deshacer" for a Statement Import: a destructive text action confirmed in
 * an alert dialog (DESIGN.md, "Async job status card"). The import's
 * Expenses go; its Card Accounts stay, and the Statement can be imported again.
 */
export function UndoImportDialog({ expenseCount, hasPayment = false, onUndo, label = "Deshacer", className }: UndoImportDialogProps) {
  const [open, setOpen] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setUndoing(true)
    setError(null)
    const failure = await onUndo()
    setUndoing(false)
    if (failure) {
      setError(failure)
      return
    }
    setOpen(false)
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (undoing) return
        setOpen(next)
        if (!next) setError(null)
      }}
    >
      <AlertDialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="compact"
            className={cn(
              "-ml-2.5 self-start text-destructive hover:bg-destructive/10 hover:text-destructive",
              className
            )}
          />
        }
      >
        {label}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Deshacer esta importación?</AlertDialogTitle>
          <AlertDialogDescription>
            {expensesGo(expenseCount)}
            {hasPayment && " También se borra el pago que registraste."} Las tarjetas quedan, y después podés volver a importar el resumen.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" disabled={undoing}>
            Cancelar
          </AlertDialogCancel>
          <Button type="button" variant="destructive" size="lg" disabled={undoing} onClick={() => void confirm()}>
            {undoing ? "Deshaciendo…" : "Sí, deshacer"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
