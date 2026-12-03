// Temporary: find which Supabase shared pooler hosts this project. Not merged.
import postgres from "postgres";
export const dynamic = "force-dynamic";
export async function GET() {
  const u = new URL(process.env.DATABASE_URL ?? "");
  const hosts = ["aws-0", "aws-1", "aws-2"].flatMap((p) => [
    `${p}-us-east-1.pooler.supabase.com`,
  ]);
  const out: Record<string, string> = {};
  await Promise.all(
    hosts.flatMap((h) =>
      [6543, 5432].map(async (port) => {
        const sql = postgres({ host: h, port, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: "postgres", prepare: false, connect_timeout: 8, max: 1, ssl: "require" });
        try {
          const r = await sql`select current_user, current_setting('search_path') sp`;
          out[`${h}:${port}`] = "OK " + JSON.stringify(r[0]);
        } catch (e) {
          out[`${h}:${port}`] = String((e as Error).message);
        } finally {
          await sql.end({ timeout: 1 }).catch(() => {});
        }
      }),
    ),
  );
  return Response.json(out);
}
