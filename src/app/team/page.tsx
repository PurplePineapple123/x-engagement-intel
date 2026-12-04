import { redirect } from "next/navigation";

/** The admin page used to be called Team. */
export default function OldTeamPage() {
  redirect("/users");
}
