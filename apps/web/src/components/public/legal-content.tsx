import Link from "next/link"

// The text of /terms and /privacy. Each statement describes what the app does
// today, so a change in behaviour changes the text too, with a new
// termsVersion or privacyVersion (apps/api/src/config.ts). The lawyer review
// is still pending (docs/legal.md).

export type Section = { id: string; title: string; body: React.ReactNode }

export function Mail({ email }: { email: string }) {
  return (
    <a href={`mailto:${email}`} className="text-ink underline underline-offset-2">
      {email}
    </a>
  )
}

function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  )
}

export function termsSections(minimumAge: number, supportEmail: string): Section[] {
  return [
    {
      id: "about",
      title: "About these terms",
      body: (
        <>
          <p>
            Creavent is a platform for community markets and pop-ups, starting in Davao City. These terms apply when you use it. &quot;We&quot; means the
            Creavent team, which runs the platform.
          </p>
          <p>
            When you create an account, you accept these terms and the{" "}
            <Link href="/privacy" className="text-ink underline underline-offset-2">
              Privacy notice
            </Link>
            . Creavent is at an early stage, so features can change.
          </p>
        </>
      ),
    },
    {
      id: "who",
      title: "Who can use Creavent",
      body: <p>{`You need to be ${minimumAge} or older to create an account. Anyone can browse announced events and market pages without one.`}</p>,
    },
    {
      id: "accounts",
      title: "Accounts and roles",
      body: (
        <p>
          With one account you can shop, sell as a vendor, and organize events. Give accurate details and keep them up to date. Keep your login details private.
          You&apos;re responsible for what happens under your account.
        </p>
      ),
    },
    {
      id: "organizers",
      title: "Organizers and events",
      body: (
        <>
          <p>
            Organizers need approval from Creavent before opening an event to vendors. Organizers set their own requirements, slot prices, who can see those
            prices, and their cancellation and withdrawal policy, and they decide who gets a slot.
          </p>
          <p>
            Organizers run their own events. They&apos;re responsible for permission to use the venue, accurate event details, and using vendors&apos; details and
            documents only for the event.
          </p>
          <p>
            &quot;Approved by Creavent&quot; means we reviewed an organizer&apos;s public pages and past events. It isn&apos;t a guarantee.{" "}
            <Link href="/approved" className="text-ink underline underline-offset-2">
              What the seal means
            </Link>
          </p>
        </>
      ),
    },
    {
      id: "vendors",
      title: "Vendors and slots",
      body: (
        <List
          items={[
            "Applying doesn't guarantee a slot. The organizer decides who is approved and which slot they get.",
            "Read the event's policy before you apply. Applying means you've read it.",
            "A slot is confirmed only after the organizer approves your payment, or marks it paid.",
            "You can release an assigned slot until then. After that, contact the organizer.",
            "An organizer can remove a vendor from their event. The slot then opens again.",
          ]}
        />
      ),
    },
    {
      id: "popups",
      title: "Pop-ups",
      body: (
        <>
          <p>A pop-up is a vendor&apos;s own stall, published by the vendor after we approve them as a host. Creavent doesn&apos;t organize pop-ups.</p>
          <List
            items={[
              "Hosts must have the right to sell at the place they list, give an accurate date and address, and cancel the pop-up on Creavent if it's called off.",
              "The venue and dates are public. Don't list a home address unless you want everyone to see it.",
              "Host approval isn't a promise that a pop-up takes place.",
            ]}
          />
        </>
      ),
    },
    {
      id: "payments",
      title: "Slot payments",
      body: (
        <List
          items={[
            "Creavent doesn't hold, process, or guarantee slot payments.",
            "Vendors pay organizers directly, outside Creavent, using the options the organizer lists.",
            "A proof of payment you upload is for the organizer to check.",
            "Refunds and disputes are handled between the organizer and the vendor, under the organizer's policy.",
            "Before you pay, look at the organizer's page and past events.",
          ]}
        />
      ),
    },
    {
      id: "orders",
      title: "Online orders and delivery",
      body: (
        <>
          <p>
            Online payments are in test mode. No real money moves, and a delivery may be simulated with no real rider. Use only test payment details: never enter a
            real card, or scan a payment QR code with a real banking app.
          </p>
          <List
            items={[
              "You can order during market hours, from vendors who take orders, for delivery within Davao City for now. Food and drinks can't be ordered online.",
              "The vendor is the seller. Creavent shows their products, passes on your order, handles the test payment, and arranges delivery.",
              "Each booth accepts or declines before you pay. You pay only for what's accepted, plus the delivery fee shown before you place the order.",
              "If you don't pay by the time shown on your order, it ends.",
              "You can cancel before you pay. A paid order can't be canceled.",
              "We may cancel an unpaid order, for example when the event is canceled or hidden, or the vendor can no longer take orders.",
              "If a booth can't hand over its items, or a delivery fails after payment, we record the refund due. In test mode no money was taken, so none is sent back.",
            ]}
          />
        </>
      ),
    },
    {
      id: "vendor-terms",
      title: "Vendor Terms for online orders",
      body: (
        <>
          <p>These apply when you turn on &quot;Take orders online&quot;. They are part of these terms.</p>
          <List
            items={[
              "List products accurately, with real prices and photos, and sell only goods you're allowed to sell.",
              "Answer orders in time, accept only what you can hand over, and mark products that are sold out.",
              "Hand paid orders to the rider who comes for them.",
              "You're the seller. You're responsible for your goods, including their condition, and for any replacement or refund the law requires.",
              "When a buyer orders from your booth, we share your name, mobile number, and booth location with the courier and its rider so they can collect the order.",
              "Use a buyer's mobile number only for that order. Don't keep it for marketing or pass it on.",
              "Your order pages show a Creavent fee. While payments are in test mode it's only recorded: nothing is charged to you, and nothing is paid out.",
              "Before real payments start, we'll publish updated terms, including any fees, and ask you to accept them.",
              "You can stop taking orders at any time. Finish the orders already placed.",
            ]}
          />
        </>
      ),
    },
    {
      id: "public",
      title: "Your content and public pages",
      body: (
        <>
          <p>
            Organizer and vendor profiles, products, and announced events are public pages. Your phone number, email, documents, and payments are never shown on
            them.
          </p>
          <p>
            What you upload stays yours. You let us store, resize, and show it so Creavent can work. Upload only what you have the right to use, and ask people
            before posting photos of them.
          </p>
        </>
      ),
    },
    {
      id: "rules",
      title: "What you must not do",
      body: (
        <List
          items={[
            "Post fake events, accounts, or products, or mislead people about them.",
            "Scam anyone, or upload a false or altered proof of payment or document.",
            "Sell goods that are illegal or unsafe.",
            "Harass anyone, or use another person's contact details for anything but the event or order.",
            "Break into, overload, or copy the service in bulk.",
          ]}
        />
      ),
    },
    {
      id: "reports",
      title: "Reports and suspension",
      body: (
        <p>
          You can report an event or account from its page when you&apos;re signed in, or by email. We may hide events, withdraw a host approval, or suspend a
          vendor or organizer role that breaks these terms. We give the reason. To contest a decision, email us.
        </p>
      ),
    },
    {
      id: "closing",
      title: "Closing your account",
      body: (
        <p>
          Email us from the address on your account. We can&apos;t close it while you have a slot assigned or reserved, run an event that is open to vendors or
          announced, or host an announced pop-up that hasn&apos;t ended. Some records are kept, as the Privacy notice explains.
        </p>
      ),
    },
    {
      id: "liability",
      title: "Our responsibility",
      body: (
        <>
          <p>
            Organizers, vendors, and couriers are responsible for their own events, goods, and services. We work to keep Creavent running and accurate, but we
            can&apos;t promise it&apos;s always available or free of mistakes.
          </p>
          <p>
            As far as the law allows, we aren&apos;t responsible for losses caused by other users or outside services, or by relying on what they post. Nothing in
            these terms takes away a right under Philippine law that can&apos;t be waived, including your rights as a consumer.
          </p>
        </>
      ),
    },
    {
      id: "fees",
      title: "Fees",
      body: <p>Creavent is free to use now. We may introduce fees later, and we&apos;ll tell you before they apply.</p>,
    },
    {
      id: "law",
      title: "Governing law",
      body: <p>The laws of the Philippines apply to these terms.</p>,
    },
    {
      id: "changes",
      title: "Changes and contact",
      body: (
        <p>
          When these terms change, we ask you to accept the new version before you carry on using your account. Questions go to <Mail email={supportEmail} />.
        </p>
      ),
    },
  ]
}

export function privacySections(minimumAge: number, supportEmail: string): Section[] {
  return [
    {
      id: "who",
      title: "Who we are",
      body: (
        <p>
          The Creavent team runs Creavent and decides how personal data is used on it. This notice explains what we collect, why, who sees it, and your choices.
          Reach us at <Mail email={supportEmail} />.
        </p>
      ),
    },
    {
      id: "collect",
      title: "What we collect",
      body: (
        <List
          items={[
            "Account: your name, email, and password (stored only in scrambled form). With Google sign-in, Google sends us your name, email, and profile picture link.",
            "Profile: your mobile number, shop or organizer details, contact email, city, photos, products, and social links.",
            "Events: applications, the documents you upload such as permits, proofs of payment with amounts and reference numbers, and organizers' payment details.",
            "Orders: delivery addresses, with the map pin, recipient name, mobile number, landmark, and notes; your location and how accurate it is, if you choose Use my location; what you ordered, payment status, and rider details.",
            "Messages: reports you make and emails you send us.",
            "Technical: your IP address and browser type when you sign in, the terms you accepted and when, and logs of important actions.",
            "Visits to market pages and products are counted as daily totals that aren't linked to you.",
          ]}
        />
      ),
    },
    {
      id: "use",
      title: "Why we use it",
      body: (
        <>
          <List
            items={[
              "To provide what you ask for: your account, events, applications, slots, orders, and delivery.",
              "To email you about your account, applications, slots, events, and orders.",
              "To keep Creavent safe: reviewing approvals, handling reports, and stopping abuse.",
              "To meet legal duties and deal with disputes.",
            ]}
          />
          <p>
            A permit can include health information, such as a health certificate. Upload only what the organizer asks for. By uploading it, you consent to us
            storing it and showing it to that organizer and our admins. To withdraw consent, email us.
          </p>
          <p>We don&apos;t sell your personal data.</p>
        </>
      ),
    },
    {
      id: "public",
      title: "What is public",
      body: (
        <>
          <p>
            Organizer and vendor pages, products, announced events and pop-ups with their venues, and the events where a vendor has a confirmed slot. Your phone
            number, email, applications, documents, payments, and delivery addresses are never public.
          </p>
          <p>Pictures on public pages, and floor plans, have web addresses that anyone who has the address can open.</p>
        </>
      ),
    },
    {
      id: "sharing",
      title: "Who else sees your details",
      body: (
        <List
          items={[
            "The organizer of an event you apply to sees your profile, mobile number, documents, and payments for that event.",
            "Vendors see an event's contact details, and the payment details for a slot they're assigned.",
            "When you order, the vendor sees your first name, barangay, city, and mobile number.",
            "To deliver an order, the courier and its rider get your name, mobile number, delivery address, and map pin, and the vendor's name, mobile number, and booth location. You and the vendor see the rider's details.",
            "Creavent admins can see what they need to approve organizers and hosts, handle reports, arrange deliveries, and help you. Their decisions, and each time they open a permit or proof of payment, are logged.",
            "Authorities, when the law requires it.",
          ]}
        />
      ),
    },
    {
      id: "services",
      title: "Services we use",
      body: (
        <>
          <p>These services handle data for Creavent. Several store or process it outside the Philippines, including in Singapore and the United States.</p>
          <List
            items={[
              "Vercel: runs the website.",
              "Render: runs our servers.",
              "Supabase: hosts our database.",
              "Cloudflare: stores uploaded files and backups.",
              "Resend: sends our emails.",
              "Google: sign-in, if you choose it, and maps.",
              "OpenFreeMap and LocationIQ: maps and place search. Loading a map shows the provider your IP address, and what you type in a place search is sent to it.",
              "Maya: the test payment page. We send it the order's items and amounts.",
              "A delivery courier, such as Maxim, when a rider is booked.",
            ]}
          />
        </>
      ),
    },
    {
      id: "cookies",
      title: "Cookies and your browser",
      body: (
        <p>
          We use cookies to sign you in and keep you signed in, and your browser stores your shopping basket. We use no advertising or third-party analytics
          trackers. Google may set its own cookies when you sign in with it or load its maps.
        </p>
      ),
    },
    {
      id: "records",
      title: "How long we keep it",
      body: (
        <List
          items={[
            "Payment records, proofs of payment, payment QR codes, and application documents are deleted 90 days after the event date, or 90 days after a canceled event was canceled. The record of who had which slot stays.",
            "Pictures you remove or replace, and unfinished uploads, are cleared from storage by a daily cleanup.",
            "When you delete a delivery address, its personal details are cleared at once. Orders you already placed keep their own copy.",
            "Orders, delivery records, reports, and activity logs are kept as long as we need them to run the service, deal with disputes, and meet legal duties.",
            "Your account is kept until you ask us to close it. We then wipe your personal data, but keep records that others rely on, such as orders, reports, logs, and, until their time is up, application documents and payment records.",
            "Backups are deleted after 30 days, so deleted data can stay in them until then.",
          ]}
        />
      ),
    },
    {
      id: "security",
      title: "How we protect it",
      body: (
        <>
          <p>
            Private files open only for the people allowed to see them, through links that expire after 5 minutes. We remove hidden data, such as GPS location, from
            photos you upload. PDFs are kept as you upload them.
          </p>
          <p>No system is perfectly secure. If a data breach affects you, we&apos;ll tell you and the authorities as the law requires.</p>
        </>
      ),
    },
    {
      id: "rights",
      title: "Your rights",
      body: (
        <>
          <p>Under the Data Privacy Act of 2012 (Republic Act 10173), you can:</p>
          <List
            items={[
              "Be told how your data is used.",
              "See your data and get a copy of it.",
              "Correct it.",
              "Object to a use of it, or withdraw your consent.",
              "Ask us to delete or block it.",
              "Claim compensation for harm caused by its misuse.",
            ]}
          />
          <p>
            You can change many details yourself in your account. For anything else, email <Mail email={supportEmail} />. We may ask you to confirm who you are,
            and some records we may need to keep.
          </p>
          <p>If you aren&apos;t satisfied with our answer, you can complain to the National Privacy Commission (privacy.gov.ph).</p>
        </>
      ),
    },
    {
      id: "children",
      title: "Children",
      body: <p>{`Accounts are for people ${minimumAge} or older. If you think a child has given us personal data, email us so we can delete it.`}</p>,
    },
    {
      id: "changes",
      title: "Changes and contact",
      body: (
        <p>
          When this notice changes, we ask you to accept the new version before you carry on using your account. Privacy questions go to{" "}
          <Mail email={supportEmail} />.
        </p>
      ),
    },
  ]
}
