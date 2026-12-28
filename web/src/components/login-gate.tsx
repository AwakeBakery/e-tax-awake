"use client";

import { useRouter } from "next/navigation";
import { PinLogin } from "@/components/pin-login";

export function LoginGate() {
  const router = useRouter();
  return <PinLogin onSuccess={() => router.refresh()} />;
}
