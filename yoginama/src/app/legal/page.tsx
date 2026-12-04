import { Brand } from "@/components/Chrome";
import { Card } from "@/components/ui";
import { DISCLAIMER } from "@/lib/disclaimer";

export const metadata = { title: "Disclaimer and privacy" };

export default function Legal() {
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-10">
      <div className="mb-8"><Brand /></div>
      <h1>Disclaimer and privacy</h1>
      <Card className="mt-5">
        <h2 className="mb-2">Wellness disclaimer</h2>
        <p data-testid="disclaimer-text">{DISCLAIMER}</p>
      </Card>
      <Card className="mt-5">
        <h2 className="mb-2">How this sandbox handles your information</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>Your answers in the Pathway Advisor (health concerns and safety questions) stay in your browser. They are never sent to the server.</li>
          <li>If you choose to save your pathway, only the list of recommended packages is stored.</li>
          <li>The sandbox stores sample accounts, viewing progress, and page and play activity so the demo can show engagement. It holds no health data.</li>
          <li>Payments are simulated. No card or bank details are ever requested.</li>
          <li>Everything here is reset after each demo.</li>
        </ul>
      </Card>
    </main>
  );
}
