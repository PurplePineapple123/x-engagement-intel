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
  if (site && !icpMatch.trim()) {
    // A brand-new account: draft every field, the way the real model does from an empty form.
    return {
      model: "demo",
      costUsd: 0,
      parsed: {
        summary: "Drafted from the website: a meeting-notes tool sold to small product and research teams.",
        changes: [
          { field: "product_description", value: "Fieldnote records customer calls and turns them into searchable notes, quotes and insights for product teams.", why: "homepage" },
          {
            field: "icp",
            value:
              "Startups and scale-ups (10-500 people) with a product, UX research or customer success team that runs regular customer calls. Strong signals: a founder or PM who talks about user interviews, discovery or customer feedback. Unknown team size stays unknown.",
            why: "homepage",
          },
          { field: "industries", value: "B2B SaaS\nConsumer apps\nFintech\nDeveloper tools", why: "customer logos" },
          { field: "buyer_roles", value: "Founder\nHead of Product\nProduct manager\nUX researcher\nHead of Customer Success", why: "pricing page" },
          { field: "secondary_relationships", value: "Product coaches and communities\nVCs with platform teams", why: "partners page" },
          { field: "exclusions", value: "People working at competing call-recording or research tools. Students and job seekers. Agencies selling research services.", why: "competitors" },
          { field: "enrich_rules", value: "Has a product or research team page => 6\nMentions user interviews or discovery => 7\nCompetitor in call recording => discard", why: "fit signals" },
          { field: "enrich_keywords", value: "user interviews, discovery, customer calls, product research, feedback", why: "fit signals" },
        ],
      },
    };
  }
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
