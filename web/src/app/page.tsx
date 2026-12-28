import { getSessionUserFromCookies } from "@/lib/admin-auth";
import { EtaxShell } from "@/components/etax-shell";
import { LoginGate } from "@/components/login-gate";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getSessionUserFromCookies();
  if (!user) {
    return <LoginGate />;
  }
  return <EtaxShell initialUser={user} />;
}
