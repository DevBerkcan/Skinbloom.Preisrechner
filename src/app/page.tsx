import { redirect } from "next/navigation";
import { getAuth, homePathFor } from "@/lib/authz";

export default async function Page() {
  const auth = await getAuth();
  if (!auth) {
    redirect("/login");
  }

  redirect(homePathFor(auth));
}
