import type { Verdict } from "@/components/verdict";

/** Sample data for the public site's product views. Fictional people; the frame is labelled Sample data. */

export type Signal = "reply" | "quote" | "repost" | "like" | "follow";

export type SampleLead = {
  id: string;
  name: string;
  username: string;
  followers: string;
  role: string;
  signals: Signal[];
  posts?: number;
  via?: string;
  wrote?: string;
  reason: string;
  verdict: Verdict;
  score: number;
  site?: string;
  email?: string;
  isNew?: boolean;
  /** AI-generated face (public/landing), not a real person. */
  photo?: string;
};

export const POST = {
  name: "Ryan Cole",
  username: "ryancole",
  photo: "/landing/author.jpg",
  time: "2h",
  text: "We just shipped onboarding checklists that adapt to each user. Trial to paid is up 18% in the beta.\n\nWhat's the one setup step your users always skip?",
  replies: 31,
  reposts: 12,
  likes: 214,
  follows: 9,
};

export const LEADS: SampleLead[] = [
  {
    id: "emily",
    name: "Emily Carter",
    username: "emilycarter",
    photo: "/landing/hannah.jpg",
    followers: "4.2K",
    role: "Head of Growth · Loopwise",
    signals: ["reply", "like", "follow"],
    posts: 3,
    wrote: "This is exactly our problem. Half our trials never finish connecting their data source.",
    reason: "Runs growth at a 60-person B2B SaaS and says trial activation is her problem right now.",
    verdict: "qualified",
    score: 94,
    site: "loopwise.co",
    email: "emily@loopwise.co",
    isNew: true,
  },
  {
    id: "daniel",
    name: "Daniel Weber",
    username: "danielweber",
    photo: "/landing/jordan.jpg",
    followers: "1.8K",
    role: "Founder · Shiftboard",
    signals: ["repost", "like"],
    reason: "Founder of a scheduling SaaS that just raised a seed round and is hiring for growth.",
    verdict: "qualified",
    score: 88,
    site: "shiftboard.app",
    isNew: true,
  },
  {
    id: "claire",
    name: "Claire Dubois",
    username: "clairedubois",
    photo: "/landing/claire.jpg",
    followers: "12K",
    role: "VP Marketing · Fernhill",
    signals: ["quote", "like"],
    posts: 2,
    wrote: "Saving this for our Q1 onboarding revamp. The adaptive part is the interesting bit.",
    reason: "Leads marketing at a product-led SaaS and is planning an onboarding project.",
    verdict: "qualified",
    score: 81,
    site: "fernhill.io",
    isNew: true,
  },
  {
    id: "sophie",
    name: "Sophie Larsen",
    username: "sophielarsen",
    photo: "/landing/lena.jpg",
    followers: "3.1K",
    role: "CS Lead · Brightdesk",
    signals: ["reply"],
    wrote: "How does it handle accounts with several seats?",
    reason: "Customer success at a mid-size SaaS. Interested, but may not own the budget.",
    verdict: "maybe",
    score: 61,
    site: "brightdesk.com",
  },
  {
    id: "tom",
    name: "Tom Becker",
    username: "tombecker",
    photo: "/landing/dev.jpg",
    followers: "640",
    role: "Product Manager · Ardent",
    signals: ["like"],
    reason: "Product manager at an agency. Close to the problem, unclear if they buy software.",
    verdict: "maybe",
    score: 55,
  },
  {
    id: "jake",
    name: "Jake Harris",
    username: "jakeharris",
    photo: "/landing/sam.jpg",
    followers: "220",
    role: "Crypto trader",
    signals: ["like"],
    reason: "Trades crypto. No company or role that matches your customer.",
    verdict: "not",
    score: 9,
  },
];

export const COMPETITORS = [
  { handle: "onboardly", name: "Onboardly", photo: undefined as string | undefined, posts: 14, people: 1284, qualified: 96, followers: "48K" },
  { handle: "sarahships", name: "Sarah Klein", photo: "/landing/elena.jpg", posts: 9, people: 702, qualified: 41, followers: "22K" },
  { handle: "activatehq", name: "Activate HQ", posts: 6, people: 318, qualified: 19, followers: "9.4K" },
];

export const FAQS: { q: string; a: string }[] = [
  {
    q: "What does Engagement Intel do?",
    a: "It finds the people engaging with your X posts, picks out the ones who match your ideal customer, finds their email, and preps them for outreach by reply, DM or email.",
  },
  {
    q: "Which signals count?",
    a: "Likes, replies, reposts, quotes and new follows. We also track repeat engagers across your posts, so the people who keep showing up rise to the top.",
  },
  {
    q: "How does qualification work?",
    a: "Add your website and AI drafts your ideal customer, which you can edit. Each person's profile is then scored against it and sorted into Qualified, Maybe or Not a fit, with a short reason you can check. You can correct any verdict.",
  },
  {
    q: "Is my X account safe?",
    a: "You sign in with X's official sign-in. We only read your posts and their public engagement. We never post, like, follow or DM from your account, and you can revoke access any time in your X settings.",
  },
  {
    q: "Is it free?",
    a: "New accounts get free credit to try it. Every scan shows its cost before it runs, so nothing is spent without you seeing it first.",
  },
  {
    q: "Can I get their email or LinkedIn?",
    a: "Yes. Enrich a lead and we find their company and look up their LinkedIn and a work email when one is available. From there you reach out yourself, on X, LinkedIn or email, or export the list to CSV.",
  },
  {
    q: "Does it work with Claude, ChatGPT or Cursor?",
    a: "Yes. Connect it as an MCP server and ask for your best leads, or about a specific person, right from your AI assistant.",
  },
];
