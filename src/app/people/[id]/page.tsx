import { redirect } from "next/navigation";
import { markLeadViewed, removedLeadCount } from "@/lib/data";

/** The person page is gone: a lead lives in the list's quick view. Old links open it there. */
export default async function PersonPage(props: PageProps<"/people/[id]">) {
  const { id } = await props.params;
  const accountId = decodeURIComponent(id);
  await markLeadViewed(accountId);
  // Someone you removed only shows in the Removed list.
  const list = (await removedLeadCount([accountId])) ? "/audience/removed" : "/audience";
  redirect(`${list}?lead=${encodeURIComponent(accountId)}`);
}
