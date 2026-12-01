"use client"

import { useId, useState, type FormEvent } from "react"
import { CircleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { PaymentKind, StatementPayment } from "@/lib/card-accounts"
import { formatAmount, type Currency } from "@/lib/expenses"
import { cn } from "@/lib/utils"

/** Today in Buenos Aires ("YYYY-MM-DD"), the day the server checks "not in the future" against. */
function argentinaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date())
}

export const NO_AMOUNT_MESSAGE = "Escribí cuánto pagaste en pesos, en dólares o en los dos."

interface StatementPaymentFormProps {
  /** Names the form for screen readers ("Pago del resumen con cierre 28/11"). */
  label: string
  payment: StatementPayment | null
  /** What the Statement asks for per Currency: "Pago total" fills the amounts with it. */
  balanceDue: Record<Currency, string | null>
  /** Saves it; resolves to error messages, or null when it worked. */
  onSave: (payment: StatementPayment) => Promise<string[] | null>
  /** Removes the recorded payment; resolves to error messages, or null when it worked. */
  onRemove: () => Promise<string[] | null>
  onCancel: () => void
}

const KIND_OPTIONS: { value: PaymentKind; label: string }[] = [
  { value: "FULL", label: "Pago total" },
  { value: "PARTIAL", label: "Pago parcial" },
]

/**
 * Records a Statement Payment (ADR 0009) inline in its Statement's row:
 * pesos, saved dollars or both, whether it was paid in full, and when.
 */
export function StatementPaymentForm({ label, payment, balanceDue, onSave, onRemove, onCancel }: StatementPaymentFormProps) {
  const id = useId()
  // A new payment starts as "Pago total" of what the Statement asks for; a recorded one keeps its values.
  const [amountArs, setAmountArs] = useState(payment ? (payment.amountArs ?? "") : (balanceDue.ARS ?? ""))
  const [amountUsd, setAmountUsd] = useState(payment ? (payment.amountUsd ?? "") : (balanceDue.USD ?? ""))
  const [kind, setKind] = useState<PaymentKind>(payment?.kind ?? "FULL")
  const asked = [balanceDue.ARS && formatAmount(balanceDue.ARS, "ARS"), balanceDue.USD && formatAmount(balanceDue.USD, "USD")]
    .filter(Boolean)
    .join(" y ")

  function chooseKind(next: PaymentKind) {
    setKind(next)
    if (next === "FULL" && (balanceDue.ARS || balanceDue.USD)) {
      setAmountArs(balanceDue.ARS ?? "")
      setAmountUsd(balanceDue.USD ?? "")
    }
  }
  const [paidOn, setPaidOn] = useState(payment?.paidOn ?? argentinaToday)
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState<"saving" | "removing" | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const noAmount = errors.includes(NO_AMOUNT_MESSAGE)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!amountArs.trim() && !amountUsd.trim()) {
      setErrors([NO_AMOUNT_MESSAGE])
      document.getElementById(`${id}-ars`)?.focus()
      return
    }
    setBusy("saving")
    setErrors([])
    const failure = await onSave({
      amountArs: amountArs.trim() || null,
      amountUsd: amountUsd.trim() || null,
      kind,
      paidOn,
    })
    setBusy(null)
    if (failure) setErrors(failure)
  }

  async function handleRemove() {
    if (!confirmingRemove) {
      setConfirmingRemove(true)
      return
    }
    setBusy("removing")
    setErrors([])
    const failure = await onRemove()
    setBusy(null)
    setConfirmingRemove(false)
    if (failure) setErrors(failure)
  }

  return (
    <form aria-label={label} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 pt-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-ars`}>Pagaste en pesos</Label>
          <Input
            id={`${id}-ars`}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            placeholder="0,00"
            className="tabular-nums"
            aria-invalid={noAmount || undefined}
            value={amountArs}
            onChange={(event) => setAmountArs(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-usd`}>Pagaste en dólares</Label>
          <Input
            id={`${id}-usd`}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            placeholder="0,00"
            className="tabular-nums"
            aria-invalid={noAmount || undefined}
            value={amountUsd}
            onChange={(event) => setAmountUsd(event.target.value)}
          />
        </div>
      </div>

      {asked && <p className="-mt-2 text-xs text-muted-foreground tabular-nums">{`El resumen pide ${asked}.`}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">¿Pagaste todo?</legend>
          <div className="grid h-10 grid-cols-2 rounded-lg bg-muted p-1">
            {KIND_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={cn(
                  "flex cursor-pointer items-center justify-center rounded-md text-sm font-medium text-muted-foreground transition-colors duration-150 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 motion-reduce:transition-none",
                  kind === option.value && "bg-card text-foreground shadow-xs dark:ring-1 dark:ring-border"
                )}
              >
                <input
                  type="radio"
                  name={`${id}-kind`}
                  value={option.value}
                  checked={kind === option.value}
                  onChange={() => chooseKind(option.value)}
                  className="sr-only"
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-date`}>Fecha del pago</Label>
          <Input
            id={`${id}-date`}
            type="date"
            max={argentinaToday()}
            value={paidOn}
            onChange={(event) => setPaidOn(event.target.value)}
          />
        </div>
      </div>

      {errors.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <ul className="flex flex-col gap-1">
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        {payment && (
          <Button
            type="button"
            variant={confirmingRemove ? "destructive" : "ghost"}
            size="lg"
            disabled={busy !== null}
            onClick={() => void handleRemove()}
            className={cn(
              "sm:mr-auto",
              !confirmingRemove && "text-destructive hover:bg-destructive/10 hover:text-destructive"
            )}
          >
            {busy === "removing" ? "Borrando…" : confirmingRemove ? "Sí, borrar el pago" : "Borrar pago"}
          </Button>
        )}
        <Button type="button" variant="ghost" size="lg" disabled={busy !== null} onClick={onCancel} className="sm:ml-auto">
          Cancelar
        </Button>
        <Button type="submit" size="lg" disabled={busy !== null}>
          {busy === "saving" ? "Guardando…" : "Guardar pago"}
        </Button>
      </div>
    </form>
  )
}
