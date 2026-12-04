import "server-only";
import type { Scorer } from "./scoring";
import type { Asker } from "./icp-ai";

/**
 * AI_DEMO=on (local only, never on Vercel): canned stand-ins for Claude so the scoring and ICP screens
 * can be clicked through and screenshotted with synthetic data and no API key. Costs are recorded as $0.
 */
export const demoAiOn = () => (process.env.AI_DEMO ?? "").toLowerCase() === "on" && !process.env.VERCEL;

export const demoScorer: Scorer = async ({ business, people }) => {
  const icp = `${business.icp ?? ""} ${business.industries.join(" ")}`.toLowerCase();
  const b2b = icp.includes("b2b saas");
  return {
    model: "demo",
    costUsd: 0,
    results: people.map((p) => {
      const bio = (p.bio ?? "").toLowerCase();
      const fit = /subscription|mobile app|paywall|apps/.test(bio) && !/agency|studio|investor|partner|infrastructure|billing and/.test(bio);
      const lead = /founder|ceo|head of|cfo/.test(bio);
      const b2bFit = b2b && /b2b|sales tooling|dev tools/.test(bio);
      const verdict = (fit && lead) || b2bFit ? "qualified" : fit || /investor|agency|studio|acquire|partner/.test(bio) ? "maybe" : "not";
      const reason =
        verdict === "qualified"
          ? `Bio says "${(p.bio ?? "").slice(0, 60)}", a ${b2bFit ? "B2B SaaS that bills subscriptions" : "subscription business"} leader.`
          : verdict === "maybe"
            ? "Adjacent to subscription apps but not clearly a buyer."
            : bio
              ? "No sign of a subscription business."
              : "Empty bio, no evidence.";
      return { ref: p.ref, verdict, score: verdict === "qualified" ? 82 : verdict === "maybe" ? 50 : 12, role: null, company: null, reason };
    }),
  };
};

export const demoAsker: Asker = async ({ user }) => {
  const recal = user.includes("overruled the AI on these");
  const site = user.includes("Website content");
  const icpMatch = /"icp": "([^"]*)"/.exec(user)?.[1] ?? "";
  const industries = (/"industries": "([^"]*)"/.exec(user)?.[1] ?? "").replace(/\\n/g, "\n");
  const exclusions = /"exclusions": "([^"]*)"/.exec(user)?.[1] ?? "";
  if (recal || site) {
    return {
      model: "demo",
      costUsd: 0,
      parsed: {
        summary: recal
          ? "You overruled the AI mostly on B2B SaaS founders who bill their own customers monthly (4 of 6 overrules) and on app agencies it rated Maybe (2 of 6). The ICP now treats recurring-billing B2B SaaS as buyers and agencies as partners only."
          : "Drafted from the website: subscription businesses on Stripe Billing that lose revenue to failed payments.",
        changes: [
          {
            field: "icp",
            value: `${icpMatch} B2B SaaS companies that charge their own customers on a recurring basis also qualify as buyers, even when they sell to the same audience.`,
            why: "4 overrules were B2B SaaS with subscriptions",
          },
          { field: "industries", value: `${industries}\nB2B SaaS with recurring billing`, why: "new buyer segment" },
          { field: "exclusions", value: exclusions.replace("B2B-only SaaS without consumer subscriptions. ", "B2B software without any recurring billing. Agencies are partners, never buyers. "), why: "agencies were rated Maybe, you said Not a fit" },
        ],
      },
    };
  }
  const ask = /The founder asks: ([\s\S]*)$/.exec(user)?.[1]?.trim() ?? "";
  return {
    model: "demo",
    costUsd: 0,
    parsed: {
      summary: `Added "${ask}" to the ICP and industries, and narrowed the B2B exclusion so it no longer rules those companies out.`,
      changes: [
        { field: "icp", value: `${icpMatch} B2B SaaS companies that bill their own customers on Stripe Billing also qualify.`, why: "your instruction" },
        { field: "industries", value: `${industries}\nB2B SaaS on Stripe Billing`, why: "new segment" },
        { field: "exclusions", value: exclusions.replace("B2B-only SaaS without consumer subscriptions.", "B2B software without recurring billing."), why: "no longer contradicts the ICP" },
      ],
    },
  };
};
