import { redirect } from "next/navigation"
import { ExpensesManager } from "@/components/expenses-manager"
import { getCurrentUser } from "@/lib/current-user"

// This route reads the session cookie on every request (via `GET /api/auth/me`),
// so it can't be part of the static shell. `instant = false` opts it out of
// Cache Components' instant-navigation validation instead of requiring a
// `<Suspense>` boundary.
export const instant = false

export default async function GastosPage() {
  const user = await getCurrentUser()

  if (!user) {
    redirect("/ingresar")
  }

  return <ExpensesManager viewerId={user.id} />
}
