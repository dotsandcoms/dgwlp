import { Suspense } from "react";
import { AccountView } from "@/components/account";

export const metadata = { title: "My account" };

export default function Page() {
  return (
    <Suspense fallback={<div className="max-w-[560px] mx-auto px-5 py-24 text-center text-[14px] text-neutral-500">Loading account…</div>}>
      <AccountView />
    </Suspense>
  );
}
