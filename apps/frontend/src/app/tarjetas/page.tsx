import { redirect } from "next/navigation"
import { CardsOverview } from "@/components/cards-overview"
import { getCurrentUser } from "@/lib/current-user"

// Reads the session cookie on every request, like Gastos, so it opts out of
// Cache Components' instant-navigation validation.
export const instant = false

export default async function TarjetasPage() {
  const user = await getCurrentUser()

  if (!user) {
    redirect("/ingresar")
  }

  return <CardsOverview />
}
