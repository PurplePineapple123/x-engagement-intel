/**
 * X Activity API management (webhook + subscriptions).
 *
 *   npm run activity -- register-webhook https://<public-host>/api/webhooks/x
 *   npm run activity -- list-webhooks
 *   npm run activity -- revalidate-webhook <webhook_id>
 *   npm run activity -- subscribe <webhook_id> [like.create|post.reply.create|post.quote.create|post.repost.create]
 *   npm run activity -- list-subscriptions
 *   npm run activity -- delete-subscription <subscription_id>
 *
 * Refuses to run unless X_ACTIVITY_API=on. Webhook endpoints use the app-only bearer token
 * (X_BEARER_TOKEN); subscriptions for private events (inbound likes) use the connected user's token.
 * Request/response shapes follow docs.x.com as of 2026-12-03 and have NOT been exercised live yet.
 */
import { gates } from "../src/lib/config";
import { accessToken, getConnection } from "../src/lib/platforms/x/oauth";
import { X_API } from "../src/lib/platforms/x/fields";

async function call(method: string, path: string, token: string, body?: unknown) {
  const res = await fetch(X_API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  console.log(`${method} ${path} → ${res.status}`);
  console.log(text);
  if (!res.ok) process.exitCode = 1;
}

function appToken() {
  const t = process.env.X_BEARER_TOKEN;
  if (!t) throw new Error("Set X_BEARER_TOKEN (app-only bearer token from the developer console).");
  return t;
}

async function main() {
  if (!gates.activityApi()) {
    console.error("X_ACTIVITY_API is off. Enable it only after X has confirmed the use case.");
    process.exit(2);
  }
  const [cmd, a, b] = process.argv.slice(2);
  switch (cmd) {
    case "register-webhook":
      return call("POST", "/webhooks", appToken(), { url: a });
    case "list-webhooks":
      return call("GET", "/webhooks", appToken());
    case "revalidate-webhook":
      return call("PUT", `/webhooks/${a}`, appToken());
    case "subscribe": {
      const me = await getConnection();
      if (!me) throw new Error("Connect your X account in the app first.");
      const eventType = b ?? "like.create";
      const filter: Record<string, string> = { user_id: me.platform_user_id };
      if (eventType === "like.create") filter.direction = "inbound";
      return call("POST", "/activity/subscriptions", await accessToken(), {
        event_type: eventType,
        filter,
        tag: `engagement-intel:${eventType}`,
        webhook_id: a,
      });
    }
    case "list-subscriptions":
      return call("GET", "/activity/subscriptions", await accessToken());
    case "delete-subscription":
      return call("DELETE", `/activity/subscriptions/${a}`, await accessToken());
    default:
      console.log("Commands: register-webhook <url> | list-webhooks | revalidate-webhook <id> | subscribe <webhook_id> [event_type] | list-subscriptions | delete-subscription <id>");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
