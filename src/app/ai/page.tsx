import { headers } from "next/headers";
import { PageHeader } from "@/components/page-header";
import {
  ClientTabs,
  CopyField,
  DisconnectButton,
  type Client,
} from "@/components/ai-setup";
import {
  originFromHeaders,
  listConnectedApps,
  resourceUrl,
} from "@/lib/mcp/oauth";
import { requireUser } from "@/lib/session";

export const metadata = { title: "AI tools · Engagement Intel" };

const TOOLS: [string, string][] = [
  [
    "search_leads",
    "Search every lead across all your posts by words, verdict, signal, followers or recency.",
  ],
  [
    "list_posts",
    "Your posts with engagement and how many qualified and maybe leads each found.",
  ],
  [
    "get_post_leads",
    "One post's leads, best fit first, with the AI's reason and what they wrote.",
  ],
  [
    "get_person",
    "Someone's profile, verdict and every like, reply, repost and quote on your posts.",
  ],
  [
    "get_economics",
    "Spend vs cap, and cost per relevant lead by post and category.",
  ],
  ["get_account", "Your handle, active business and ICP, and spend cap."],
];

const PROMPTS = [
  "Who are my qualified leads from the last 7 days who replied or quoted? Draft a one-line opener for each.",
  "Which of my posts brought the most qualified leads per 1k impressions, and what do they have in common?",
  "Find founders of subscription apps among my leads with over 1,000 followers.",
  "Summarize everything @handle has engaged with and whether they're worth reaching out to.",
];

const ago = (iso: string | null) => {
  if (!iso) return "never used";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return "used just now";
  if (m < 60) return `used ${m}m ago`;
  if (m < 48 * 60) return `used ${Math.round(m / 60)}h ago`;
  return `used ${Math.round(m / 1440)}d ago`;
};

const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <div className="flex gap-2.5">
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold">
      {n}
    </span>
    <div className="min-w-0">{children}</div>
  </div>
);
const B = ({ children }: { children: React.ReactNode }) => (
  <span className="font-medium">{children}</span>
);

export default async function AiToolsPage() {
  const user = await requireUser();
  const url = resourceUrl(originFromHeaders(await headers()));
  const apps = await listConnectedApps(user.id);

  const clients: Client[] = [
    {
      id: "claude",
      name: "Claude",
      steps: (
        <>
          <Step n={1}>
            In Claude (web or desktop), open <B>Customize → Connectors</B>,
            click <B>+ Add</B>, then <B>Add custom connector</B>.
          </Step>
          <Step n={2}>
            Name it <B>Engagement Intel</B>, paste the server URL above, and
            click <B>Add</B>. Keep the default OAuth option.
          </Step>
          <Step n={3}>
            Click <B>Connect</B>, sign in with X if asked, and press{" "}
            <B>Allow</B>. Turn it on in a chat from the <B>+ → Connectors</B>{" "}
            menu.
          </Step>
          <p className="text-xs text-muted-foreground">
            On Team and Enterprise plans an owner adds it under Organization
            settings → Connectors first.
          </p>
        </>
      ),
    },
    {
      id: "claude-code",
      name: "Claude Code",
      steps: (
        <>
          <Step n={1}>
            Run this in your terminal, then type <B>/mcp</B> in Claude Code and
            choose <B>Authenticate</B>.
          </Step>
        </>
      ),
      snippet: `claude mcp add --transport http --scope user engagement-intel ${url}`,
    },
    {
      id: "chatgpt",
      name: "ChatGPT",
      steps: (
        <>
          <Step n={1}>
            In ChatGPT on the web, open <B>Settings</B> and turn on{" "}
            <B>Developer mode</B> (under Apps &amp; Connectors → Advanced, or
            Security). Business and Enterprise workspaces need an admin to allow
            it.
          </Step>
          <Step n={2}>
            Create a new app or connector, name it <B>Engagement Intel</B>,
            paste the server URL above, and choose <B>OAuth</B>.
          </Step>
          <Step n={3}>
            Sign in with X if asked and press <B>Allow</B>. In a chat, pick it
            from the <B>+</B> menu.
          </Step>
        </>
      ),
    },
    {
      id: "cursor",
      name: "Cursor",
      steps: (
        <>
          <Step n={1}>
            Add this to <B>~/.cursor/mcp.json</B> (all projects) or{" "}
            <B>.cursor/mcp.json</B> (one project).
          </Step>
          <Step n={2}>
            Cursor shows the server under MCP settings with a <B>Connect</B>{" "}
            button. Sign in and press <B>Allow</B>.
          </Step>
        </>
      ),
      snippet: JSON.stringify(
        { mcpServers: { "engagement-intel": { url } } },
        null,
        2,
      ),
    },
    {
      id: "other",
      name: "Other",
      steps: (
        <>
          <Step n={1}>
            Any MCP client that supports remote servers over{" "}
            <B>Streamable HTTP</B> with OAuth works: add the server URL and sign
            in when it asks. VS Code uses this in <B>.vscode/mcp.json</B>.
          </Step>
          <Step n={2}>
            Clients that only run local servers can use <B>mcp-remote</B>:{" "}
            <code className="text-xs">npx -y mcp-remote {url}</code>
          </Step>
        </>
      ),
      snippet: JSON.stringify(
        { servers: { "engagement-intel": { type: "http", url } } },
        null,
        2,
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="AI tools"
        description="Use your leads in Claude, ChatGPT, Cursor or any MCP client. Each app signs in as you and only sees your data."
      />
      <div className="mx-auto flex max-w-[1000px] flex-col gap-4 px-6 py-4">
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="mb-1 text-sm font-semibold">Server URL</div>
          <p className="mb-2.5 text-xs text-muted-foreground">
            Paste this into your AI app. It asks you to sign in with X and
            approve access, no API key needed.
          </p>
          <CopyField value={url} />
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="flex flex-col gap-4">
            <section className="rounded-xl border border-border bg-card p-4">
              <div className="mb-2 text-sm font-semibold">Set up</div>
              <ClientTabs clients={clients} />
            </section>
            <section className="rounded-xl border border-border bg-card p-4">
              <div className="mb-2 text-sm font-semibold">Try asking</div>
              <ul className="flex flex-col gap-1.5">
                {PROMPTS.map((p) => (
                  <li
                    key={p}
                    className="rounded-lg bg-muted/50 px-3 py-2 text-[13px]"
                  >
                    {p}
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="flex flex-col gap-4">
            <section className="rounded-xl border border-border bg-card p-4">
              <div className="mb-2 text-sm font-semibold">Connected apps</div>
              {apps.length ? (
                <ul className="flex flex-col divide-y divide-border">
                  {apps.map((g) => (
                    <li
                      key={g.client_id}
                      className="flex items-center gap-2 py-2 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">
                          {g.client_name ?? "AI app"}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Connected {g.created_at.slice(0, 10)} ·{" "}
                          {ago(g.last_used_at)}
                          {g.sessions > 1 && ` · ${g.sessions} sign-ins`}
                        </div>
                      </div>
                      <DisconnectButton clientId={g.client_id} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  None yet. Apps you allow show up here, and you can disconnect
                  them any time.
                </p>
              )}
            </section>

            <section className="rounded-xl border border-border bg-card p-4">
              <div className="mb-1 text-sm font-semibold">What it can do</div>
              <p className="mb-2 text-xs text-muted-foreground">
                Read-only and free: no scans, enrichment or spending. Those come
                later, with a cost check first.
              </p>
              <ul className="flex flex-col gap-1.5">
                {TOOLS.map(([name, what]) => (
                  <li key={name} className="text-[13px]">
                    <code className="font-mono text-[12px] font-medium">
                      {name}
                    </code>
                    <span className="text-muted-foreground"> · {what}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
