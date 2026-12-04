"use server";

import { revalidatePath } from "next/cache";
import { disconnectApp } from "@/lib/mcp/oauth";
import { requireUser } from "@/lib/session";

/** Disconnects one AI app: its access and refresh tokens stop working immediately. */
export async function disconnectAiApp(clientId: string) {
  await disconnectApp((await requireUser()).id, clientId);
  revalidatePath("/ai");
}
