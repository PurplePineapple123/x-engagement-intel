import type { Metadata } from "next";
import { Contact, LegalPage } from "@/components/legal-page";
import { env } from "@/lib/config";

export const metadata: Metadata = { title: "Privacy policy · Engagement Intel" };

export default function PrivacyPage() {
  const who = env.operatorName();
  const support = env.support();
  return (
    <LegalPage title="Privacy policy" updated="December 4, 2026">
      <p>
        Engagement Intel (&quot;we&quot;){who ? `, run by ${who},` : ""} shows you who engaged with your posts on X and how well they fit your ideal
        customer. This page explains what we collect, why, and who processes it.
      </p>

      <section>
        <h2>What we collect</h2>
        <ul>
          <li>
            <strong>Your X account</strong>: your X user id, handle, name, profile picture and the website link on your profile, plus the
            access tokens X gives us when you sign in. Tokens are stored encrypted.
          </li>
          <li>
            <strong>Your posts and their public engagement</strong>: your posts, and the public profiles of the accounts that liked,
            replied to, reposted or quoted them, or followed you, along with the text of their replies and quotes. If you add a
            competitor account or check someone else&apos;s post, the same for those posts.
          </li>
          <li>
            <strong>What you enter</strong>: your company name, website and ideal customer profile, your notes, verdicts and other
            settings.
          </li>
          <li>
            <strong>Usage records</strong>: which paid API calls were made for you and what they cost, so we can enforce spend limits.
          </li>
          <li>
            <strong>One cookie</strong> that keeps you signed in. We use no advertising or tracking cookies.
          </li>
        </ul>
      </section>

      <section>
        <h2>How we use it</h2>
        <p>
          Only to run the service for you: read your posts and their engagement, score each person against your ideal customer, and,
          when you ask, look up a lead&apos;s website and work email. We don&apos;t sell data, show ads, or use your data to train AI
          models. We never post, like, follow or send messages on X for you.
        </p>
      </section>

      <section>
        <h2>Who processes it</h2>
        <ul>
          <li>X Corp, through the official X API, for sign-in and reading posts, engagement and followers.</li>
          <li>Anthropic (Claude), to score leads and draft your ideal customer profile. It receives public profile fields, reply and quote text, and your business description.</li>
          <li>Firecrawl, to read a company&apos;s public website when you enrich a lead or set up your profile.</li>
          <li>Hunter, to look up a work email, only when you enrich a lead that fits your profile.</li>
          <li>People Data Labs, to find a lead<li>Hunter, to look up a work email, only when you enrich a lead that fits your profile.</li>apos;s public LinkedIn profile from their X handle, name and company, only when you enrich a lead that fits your profile.</li>
          <li>Vercel (hosting) and Supabase (database), in the United States.</li>
        </ul>
      </section>

      <section>
        <h2>Who can see your data</h2>
        <p>
          Your workspace is private to you. Other users can&apos;t see your posts, leads, profile or settings. Public X profiles may be
          stored once and shared between workspaces, but your verdicts, notes and scores are yours alone. The operator can see account
          details and spend on an admin page to run the service and prevent abuse.
        </p>
      </section>

      <section>
        <h2>Keeping and deleting data</h2>
        <p>
          We keep your data while your account is active. On the Connection page you can disconnect X (which deletes your tokens) and
          delete the X data stored for you. You can also revoke access any time in X under Settings, Security, Connected apps. To delete
          your account entirely, contact <Contact support={support} />. We delete X content when X requires it, for example when a post
          or account is deleted.
        </p>
      </section>

      <section>
        <h2>Your rights</h2>
        <p>
          Depending on where you live, you may have the right to access, correct, export or delete your personal data, or object to its
          use. Contact <Contact support={support} /> and we&apos;ll respond within 30 days.
        </p>
      </section>

      <section>
        <h2>Changes</h2>
        <p>If this policy changes in a meaningful way, we&apos;ll update the date above and tell signed-in users in the app.</p>
      </section>
    </LegalPage>
  );
}
