import type { Metadata } from "next";
import Link from "next/link";
import { Contact, LegalPage } from "@/components/legal-page";
import { env } from "@/lib/config";

export const metadata: Metadata = { title: "Terms of service · Engagement Intel" };

export default function TermsPage() {
  const who = env.operatorName();
  const support = env.support();
  return (
    <LegalPage title="Terms of service" updated="December 4, 2026">
      <p>
        These terms cover your use of Engagement Intel{who ? ` (run by ${who})` : ""}. By signing in you agree to them. If you don&apos;t agree, please
        don&apos;t use the service.
      </p>

      <section>
        <h2>The service</h2>
        <p>
          Engagement Intel reads your X posts and their public engagement and helps you find people who fit your ideal customer. It is
          an early product: features may change, and it may be unavailable at times.
        </p>
      </section>

      <section>
        <h2>Your account</h2>
        <p>
          You sign in with your own X account and are responsible for what happens under it. Each account gets a limited amount of free
          usage credit. When it runs out, live reads stop until more credit is added. We may change limits, or suspend accounts that
          abuse the service, at any time.
        </p>
      </section>

      <section>
        <h2>Acceptable use</h2>
        <ul>
          <li>Follow the X Terms of Service and X Developer Policy, and the laws that apply to you.</li>
          <li>
            Don&apos;t use the service to spam, harass or stalk anyone, or for surveillance, or to make decisions about people&apos;s
            eligibility for jobs, credit, housing or insurance.
          </li>
          <li>
            If you contact leads, you are responsible for following anti-spam and privacy laws (such as CAN-SPAM, GDPR and CASL) and for
            honoring opt-outs.
          </li>
          <li>Don&apos;t try to access other users&apos; data, get around spend limits, or overload the service.</li>
        </ul>
      </section>

      <section>
        <h2>Your data</h2>
        <p>
          You keep the rights to what you enter. You give us permission to process it only to provide the service, as described in the{" "}
          <Link href="/privacy">Privacy policy</Link>. Content from X remains subject to X&apos;s terms.
        </p>
      </section>

      <section>
        <h2>AI results</h2>
        <p>
          Lead scores, reasons, company details and emails are generated automatically and can be wrong. Check them before you rely on
          them.
        </p>
      </section>

      <section>
        <h2>No warranty and limited liability</h2>
        <p>
          The service is provided &quot;as is&quot;, without warranties of any kind. To the extent the law allows, we are not liable for
          indirect or consequential losses, and our total liability is limited to the amount you paid us in the past 12 months.
        </p>
      </section>

      <section>
        <h2>Ending</h2>
        <p>
          You can stop at any time by disconnecting X on the Connection page and asking us to delete your account. We may end or suspend
          access if these terms are broken.
        </p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>
          Questions: <Contact support={support} />. If these terms change, we&apos;ll update the date above.
        </p>
      </section>
    </LegalPage>
  );
}
