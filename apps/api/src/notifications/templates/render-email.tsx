import { slotWords } from '@creavent/shared';
import { render } from 'react-email';
import { z } from 'zod';
import type { NotificationType } from '../../generated/prisma/client.js';
import { ActionButton, CopyLink, Divider, EmailLayout, Heading, InfoBox, Note, Paragraph } from './layout.js';

// "Hi Maria": the first name only, as in the mockup.
const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';

const manila = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  dateStyle: 'medium',
  timeStyle: 'short',
});

// Order emails (docs/event-shop/01-data-and-api.md §7).
const orderBase = z.object({ name: z.string(), url: z.string(), supportEmail: z.string(), orderNumber: z.string(), shopName: z.string(), eventName: z.string() });
const audience = z.enum(['consumer', 'vendor']);
const TEST_MODE = 'Test mode. No real money moves.';
const TEST_PAYMENT = "Test mode. No real money moves. Pay only with Maya's test cards or test wallet, and don't use Google Pay with a real card.";

// One template per notification type (spec §8.1). Each validates the payload
// the outbox row was written with.
const templates = {
  email_verification: {
    payload: z.object({ name: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: () => 'Confirm your email',
    preview: () => 'Confirm your email to finish setting up Creavent. The link works for 24 hours.',
    body: (p: { name: string; url: string }) => (
      <>
        <Heading>Confirm your email</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          Confirm your email to finish setting up your Creavent account. Once it&apos;s confirmed you can apply for vendor
          slots and get updates about your events.
        </Paragraph>
        <ActionButton href={p.url}>Confirm email</ActionButton>
        <Note>This link expires in 24 hours. If it does, log in and we&apos;ll send a new one.</Note>
        <Divider />
        <CopyLink href={p.url} />
        <Note last>Didn&apos;t sign up for Creavent? You can ignore this email. Nothing happens unless you confirm.</Note>
      </>
    ),
  },
  email_change_confirmation: {
    payload: z.object({ name: z.string(), newEmail: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: () => 'Approve your new email address',
    body: (p: { name: string; newEmail: string; url: string; supportEmail: string }) => (
      <>
        <Paragraph>Hi {p.name},</Paragraph>
        <Paragraph>
          Someone asked to change your Creavent email to {p.newEmail}. If it was you, approve it, and we&apos;ll send a
          link to the new address to finish.
        </Paragraph>
        <ActionButton href={p.url}>Approve the change</ActionButton>
        <Paragraph>{' '}</Paragraph>
        <Paragraph>If it wasn&apos;t you, ignore this email and change your password. Your email stays the same.</Paragraph>
      </>
    ),
  },
  password_reset: {
    payload: z.object({
      name: z.string(),
      url: z.string(),
      supportEmail: z.string(),
      // When and from what the reset was asked for, if known.
      requestedAt: z.string().optional(),
      device: z.string().optional(),
    }),
    subject: () => 'Reset your Creavent password',
    preview: () => 'Use this link to set a new password. It expires in 1 hour.',
    body: (p: { name: string; url: string; requestedAt?: string; device?: string }) => {
      const details = [
        ...(p.requestedAt ? [`${manila.format(new Date(p.requestedAt))} (Philippine time)`] : []),
        ...(p.device ? [p.device] : []),
      ];
      return (
        <>
          <Heading>Reset your password</Heading>
          <Paragraph>Hi {firstName(p.name)},</Paragraph>
          <Paragraph>
            We got a request to reset the password for your Creavent account. Use the button below to choose a new one.
          </Paragraph>
          <ActionButton href={p.url}>Set a new password</ActionButton>
          <Note>
            This link expires in 1 hour and works once. Setting a new password logs you out on your other devices.
          </Note>
          {details.length > 0 && <InfoBox label="Request details" lines={details} />}
          <Divider />
          <CopyLink href={p.url} />
          <Note last>
            Didn&apos;t ask for this? Ignore this email, and your password stays the same. If you keep getting these, write to
            support.
          </Note>
        </>
      );
    },
  },
  organizer_approved: {
    payload: z.object({ name: z.string(), displayName: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: () => "You're approved by Creavent",
    body: (p: { name: string; displayName: string; url: string }) => (
      <>
        <Paragraph>Hi {p.name},</Paragraph>
        <Paragraph>
          We reviewed {p.displayName}'s public pages and approved your organizer account. Your organizer page and events
          now show "Approved by Creavent", and you can open events to vendors.
        </Paragraph>
        <ActionButton href={p.url}>Go to your dashboard</ActionButton>
      </>
    ),
  },
  organizer_rejected: {
    payload: z.object({ name: z.string(), reason: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: () => 'Your organizer approval needs changes',
    body: (p: { name: string; reason: string; url: string; supportEmail: string }) => (
      <>
        <Paragraph>Hi {p.name},</Paragraph>
        <Paragraph>We couldn't approve your organizer account yet. Here's why:</Paragraph>
        <Paragraph>{p.reason}</Paragraph>
        <Paragraph>
          You can update your links and submit again. You can keep working on draft events in the meantime. If you think
          this is a mistake, email {p.supportEmail}.
        </Paragraph>
        <ActionButton href={p.url}>Update and resubmit</ActionButton>
      </>
    ),
  },
  // Pop-up host approval (spec §4.7). The reviewed route only: an earned
  // approval sends nothing.
  host_approved: {
    payload: z.object({ name: z.string(), shopName: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: () => "You're approved to host pop-ups",
    body: (p: { name: string; shopName: string; url: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          We reviewed {p.shopName}'s pages and approved you to host pop-ups. Your pop-ups show "Approved by Creavent", and
          you can announce them to the event listing.
        </Paragraph>
        <ActionButton href={p.url}>Go to your pop-ups</ActionButton>
      </>
    ),
  },
  host_rejected: {
    payload: z.object({ name: z.string(), reason: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: () => 'Your pop-up host request needs changes',
    body: (p: { name: string; reason: string; url: string; supportEmail: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>We couldn't approve you to host pop-ups yet. Here's why:</Paragraph>
        <Paragraph>{p.reason}</Paragraph>
        <Paragraph>
          You can add a link and submit again. Your pop-up drafts stay as they are. If you think this is a mistake, email{' '}
          {p.supportEmail}.
        </Paragraph>
        <ActionButton href={p.url}>Update and resubmit</ActionButton>
      </>
    ),
  },
  host_approval_revoked: {
    payload: z.object({ name: z.string(), reason: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: () => 'Your pop-up host approval was revoked',
    body: (p: { name: string; reason: string; url: string; supportEmail: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>The Creavent team revoked your approval to host pop-ups, and hid your announced pop-ups.</Paragraph>
        <InfoBox label="Why" lines={[p.reason]} />
        <Paragraph>
          You can still apply to and sell at other events. To host again, submit your pages for review. If you think this is
          a mistake, reply to this email or write to {p.supportEmail}.
        </Paragraph>
        <ActionButton href={p.url}>See your host approval</ActionButton>
      </>
    ),
  },
  application_submitted: {
    payload: z.object({ name: z.string(), shopName: z.string(), eventName: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { shopName: string; eventName: string }) => `New application: ${p.shopName} for ${p.eventName}`,
    body: (p: { name: string; shopName: string; eventName: string; url: string }) => (
      <>
        <Heading>New application</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.shopName} applied to sell at {p.eventName}. Review their categories, documents, and contact number, then
          approve or decline.
        </Paragraph>
        <ActionButton href={p.url}>Review applications</ActionButton>
      </>
    ),
  },
  application_withdrawn: {
    payload: z.object({ name: z.string(), shopName: z.string(), eventName: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { shopName: string; eventName: string }) => `${p.shopName} withdrew their application to ${p.eventName}`,
    body: (p: { name: string; shopName: string; eventName: string; url: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.shopName} withdrew their application to {p.eventName} before you decided on it. Nothing else changes. They
          can apply again later.
        </Paragraph>
        <ActionButton href={p.url}>See applications</ActionButton>
      </>
    ),
  },
  application_approved: {
    // slotChoice is optional: emails queued before it have none.
    payload: z.object({ name: z.string(), eventName: z.string(), note: z.string().nullable(), slotChoice: z.boolean().optional(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { eventName: string }) => `You're approved for ${p.eventName}`,
    body: (p: { name: string; eventName: string; note: string | null; slotChoice?: boolean; url: string }) => (
      <>
        <Heading>You&apos;re approved</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>The organizer approved your application to {p.eventName}. You can now see the slot prices on your application page.</Paragraph>
        {p.slotChoice && <Paragraph>Pick your preferred slot there, or check the one you picked, before the organizer assigns it.</Paragraph>}
        <Paragraph>Next, they assign you a slot. We&apos;ll email you the slot, the amount, and how to pay.</Paragraph>
        {p.note && <InfoBox label="Note from the organizer" lines={[p.note]} />}
        <ActionButton href={p.url}>See your application</ActionButton>
      </>
    ),
  },
  application_declined: {
    payload: z.object({ name: z.string(), eventName: z.string(), note: z.string().nullable(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { eventName: string }) => `Your application to ${p.eventName}`,
    body: (p: { name: string; eventName: string; note: string | null; url: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>The organizer of {p.eventName} declined your application this time.</Paragraph>
        {p.note && <InfoBox label="Note from the organizer" lines={[p.note]} />}
        <Paragraph>You can apply again while the event takes applications, or find other events open to vendors.</Paragraph>
        <ActionButton href={p.url}>See your application</ActionButton>
      </>
    ),
  },
  slot_assigned: {
    payload: z.object({
      name: z.string(),
      eventName: z.string(),
      slotLabel: z.string(),
      amount: z.string(),
      deadlineAt: z.string(),
      instructions: z.array(z.string()),
      url: z.string(),
      supportEmail: z.string(),
    }),
    subject: (p: { slotLabel: string; eventName: string }) => `${slotWords(p.slotLabel, true)} at ${p.eventName}: pay to confirm`,
    body: (p: { name: string; eventName: string; slotLabel: string; amount: string; deadlineAt: string; instructions: string[]; url: string }) => (
      <>
        <Heading>{`You got ${slotWords(p.slotLabel)}`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          The organizer of {p.eventName} assigned you {slotWords(p.slotLabel)}. Pay {p.amount} by {manila.format(new Date(p.deadlineAt))}{' '}
          (Philippine time), then upload a screenshot of your payment. Your slot is reserved once the organizer approves it.
        </Paragraph>
        {p.instructions.length > 0 && <InfoBox label="Pay the organizer with" lines={p.instructions} />}
        <ActionButton href={p.url}>Pay and upload proof</ActionButton>
        <Note last>
          Creavent doesn&apos;t hold or guarantee payments. Check that the organizer is &quot;Approved by Creavent&quot; before you pay.
        </Note>
      </>
    ),
  },
  proof_uploaded: {
    payload: z.object({ name: z.string(), shopName: z.string(), eventName: z.string(), slotLabel: z.string(), amount: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { shopName: string; slotLabel: string }) => `Proof of payment from ${p.shopName} (${p.slotLabel})`,
    body: (p: { name: string; shopName: string; eventName: string; slotLabel: string; amount: string; url: string }) => (
      <>
        <Heading>Proof of payment to check</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.shopName} uploaded proof of paying {p.amount} for {slotWords(p.slotLabel)} at {p.eventName}. Check the reference in that
          account&apos;s history before you approve it.
        </Paragraph>
        <ActionButton href={p.url}>Review the payment</ActionButton>
      </>
    ),
  },
  payment_approved: {
    payload: z.object({ name: z.string(), eventName: z.string(), slotLabel: z.string(), amount: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { slotLabel: string; eventName: string }) => `You're confirmed: ${slotWords(p.slotLabel)} at ${p.eventName}`,
    body: (p: { name: string; eventName: string; slotLabel: string; url: string }) => (
      <>
        <Heading>You&apos;re confirmed</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>The organizer approved your payment. {slotWords(p.slotLabel, true)} at {p.eventName} {p.slotLabel.includes(', ') ? 'are' : 'is'} reserved for you.</Paragraph>
        <ActionButton href={p.url}>See your slot and setup details</ActionButton>
      </>
    ),
  },
  payment_rejected: {
    payload: z.object({ name: z.string(), eventName: z.string(), slotLabel: z.string(), amount: z.string(), reason: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { slotLabel: string }) => `Your proof for ${slotWords(p.slotLabel)} needs another look`,
    body: (p: { name: string; eventName: string; slotLabel: string; reason: string; url: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>The organizer of {p.eventName} couldn&apos;t approve your proof of payment for {slotWords(p.slotLabel)}.</Paragraph>
        <InfoBox label="What to fix" lines={[p.reason]} />
        <Paragraph>Fix it and upload a new screenshot. Your slot stays yours unless the organizer removes you.</Paragraph>
        <ActionButton href={p.url}>Upload new proof</ActionButton>
      </>
    ),
  },
  slot_released: {
    payload: z.object({ name: z.string(), shopName: z.string(), eventName: z.string(), slotLabel: z.string(), newPreference: z.string().optional(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { shopName: string; slotLabel: string }) => `${p.shopName} released ${slotWords(p.slotLabel)}`,
    body: (p: { name: string; shopName: string; eventName: string; slotLabel: string; newPreference?: string; url: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.shopName} released {slotWords(p.slotLabel)} at {p.eventName} before paying.{' '}
          {p.slotLabel.includes(', ') ? 'The slots are' : 'The slot is'} open again, and they&apos;re back in your approved list without a slot.
          {p.newPreference ? ` They'd like ${slotWords(p.newPreference)} instead.` : ''}
        </Paragraph>
        <ActionButton href={p.url}>See vendors and slots</ActionButton>
      </>
    ),
  },
  vendor_removed: {
    payload: z.object({ name: z.string(), eventName: z.string(), note: z.string().nullable(), canReapply: z.boolean(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { eventName: string }) => `You were removed from ${p.eventName}`,
    body: (p: { name: string; eventName: string; note: string | null; canReapply: boolean; url: string }) => (
      <>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>The organizer removed you from {p.eventName}. Your slot, if you had one, is no longer yours.</Paragraph>
        {p.note && <InfoBox label="Note from the organizer" lines={[p.note]} />}
        <Paragraph>
          {p.canReapply ? 'You can apply to this event again.' : "You can't apply to this event again."} Refunds, if any, are between you
          and the organizer. Your payment records stay on your application page.
        </Paragraph>
        <ActionButton href={p.url}>See your application</ActionButton>
      </>
    ),
  },
  event_changed: {
    payload: z.object({
      name: z.string(),
      eventName: z.string(),
      slotLabel: z.string().nullable(),
      changes: z.array(z.object({ label: z.string(), from: z.string().nullable(), to: z.string().nullable() })),
      url: z.string(),
      supportEmail: z.string(),
    }),
    subject: (p: { eventName: string; changes: { label: string }[] }) =>
      `${p.eventName}: new ${p.changes.map((c) => (c.label === 'When' ? 'date or time' : 'place')).join(' and ')}`,
    body: (p: { name: string; eventName: string; slotLabel: string | null; changes: { label: string; from: string | null; to: string | null }[]; url: string }) => (
      <>
        <Heading>{`${p.eventName} has changed`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          The organizer changed the details of an event you applied to.
          {p.slotLabel ? ` Your ${slotWords(p.slotLabel)} stays the same.` : ''}
        </Paragraph>
        {p.changes.map((c) => (
          <InfoBox key={c.label} label={c.label} lines={[`Now: ${c.to ?? 'Not set'}`, `Was: ${c.from ?? 'Not set'}`]} />
        ))}
        <ActionButton href={p.url}>See your application</ActionButton>
        <Note last>Can&apos;t make it anymore? Contact the organizer using the details on your application page.</Note>
      </>
    ),
  },
  event_canceled: {
    payload: z.object({
      name: z.string(),
      eventName: z.string(),
      schedule: z.string().nullable(),
      place: z.string().nullable(),
      slotLabel: z.string().nullable(),
      reason: z.string().nullable(),
      organizerName: z.string(),
      organizerContact: z.string().nullable(),
      url: z.string(),
      supportEmail: z.string(),
    }),
    subject: (p: { eventName: string }) => `${p.eventName} is canceled`,
    body: (p: {
      name: string;
      eventName: string;
      schedule: string | null;
      place: string | null;
      slotLabel: string | null;
      reason: string | null;
      organizerName: string;
      organizerContact: string | null;
      url: string;
    }) => (
      <>
        <Heading>{`${p.eventName} is canceled`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>{p.organizerName} canceled this event. It won&apos;t take place on these dates.</Paragraph>
        <InfoBox
          label={p.eventName}
          lines={[p.schedule, p.place, p.slotLabel ? `Your ${slotWords(p.slotLabel)}` : null].filter((l): l is string => l !== null)}
        />
        {p.reason && <InfoBox label="Note from the organizer" lines={[p.reason]} />}
        <Paragraph>
          Already paid? Refunds are handled by the organizer under their event policy. Creavent doesn&apos;t hold payments.
          {p.organizerContact ? ` Contact ${p.organizerName}: ${p.organizerContact}.` : ''}
        </Paragraph>
        <ActionButton href={p.url}>See your application</ActionButton>
        <Note last>Your payment records stay on your application page for 90 days, so you can download them if you need them.</Note>
      </>
    ),
  },

  // An admin hid the event (spec §2). Sent to the organizer only; vendors are
  // emailed by hand from the support inbox (flow 11).
  event_hidden: {
    payload: z.object({ name: z.string(), eventName: z.string(), reason: z.string(), url: z.string(), supportEmail: z.string() }),
    subject: (p: { eventName: string }) => `We hid ${p.eventName}`,
    body: (p: { name: string; eventName: string; reason: string; url: string; supportEmail: string }) => (
      <>
        <Heading>{`We hid ${p.eventName}`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          The Creavent team hid your event. Visitors and vendors can&apos;t find it, and you can&apos;t change it or its
          applications until we show it again.
        </Paragraph>
        <InfoBox label="Why" lines={[p.reason]} />
        <Paragraph>
          Reply to this email or write to {p.supportEmail}. If the issue is fixed, we show the event again with its
          applications and slots as they were.
        </Paragraph>
        <ActionButton href={p.url}>Open your event</ActionButton>
      </>
    ),
  },
  // ─── Ordering (docs/event-shop/02-flows-and-pages.md §5) ───────────────────
  // One type per change, worded for each side by `audience`. Every email with
  // an amount, or about paying, says test mode.
  order_placed: {
    payload: orderBase.extend({
      audience: audience,
      items: z.array(z.string()),
      subtotal: z.string(),
      acceptBy: z.string(),
      acceptMinutes: z.number(),
      dropoffBarangay: z.string().nullable().optional(),
      total: z.string().optional(),
      // How many booths the buyer ordered from (05 §8.2).
      boothCount: z.number().int().optional(),
    }),
    subject: (p: { audience: string; orderNumber: string; acceptBy: string; shopName: string }) =>
      p.audience === 'vendor' ? `New order ${p.orderNumber}: answer by ${p.acceptBy}` : `Order ${p.orderNumber} sent to ${p.shopName}`,
    body: (p: { audience: string; name: string; orderNumber: string; shopName: string; eventName: string; items: string[]; subtotal: string; acceptBy: string; dropoffBarangay?: string | null; total?: string; boothCount?: number; url: string }) =>
      p.audience === 'vendor' ? (
        <>
          <Heading>{`New order ${p.orderNumber}`}</Heading>
          <Paragraph>Hi {firstName(p.name)},</Paragraph>
          <Paragraph>A customer ordered from your booth at {p.eventName}.</Paragraph>
          <InfoBox label={`Goods ${p.subtotal}`} lines={[...p.items, ...(p.dropoffBarangay ? [`Delivery to ${p.dropoffBarangay}`] : [])]} />
          <Paragraph>Accept or decline it in Orders. Answer by {p.acceptBy}. After that the order is missed and can&apos;t be accepted.</Paragraph>
          {(p.boothCount ?? 1) > 1 && <Paragraph>{`The buyer also ordered from ${p.boothCount! - 1} other ${p.boothCount === 2 ? 'booth' : 'booths'}. They pay once every booth has answered.`}</Paragraph>}
          <ActionButton href={p.url}>Open the order</ActionButton>
          <Note last>{TEST_MODE}</Note>
        </>
      ) : (
        <>
          <Heading>{`Order ${p.orderNumber} sent`}</Heading>
          <Paragraph>Hi {firstName(p.name)},</Paragraph>
          <InfoBox label={`${p.shopName} · total ${p.total}`} lines={p.items} />
          <Paragraph>
            {p.shopName} has until {p.acceptBy} to accept. Nothing is charged now. Keep the order page open: it plays a sound when
            they answer.
          </Paragraph>
          <ActionButton href={p.url}>See your order</ActionButton>
          <Note last>{TEST_MODE}</Note>
        </>
      ),
  },
  order_accepted: {
    payload: orderBase.extend({ total: z.string(), payBy: z.string() }),
    subject: (p: { shopName: string; orderNumber: string; payBy: string }) => `${p.shopName} accepted ${p.orderNumber}: pay by ${p.payBy}`,
    body: (p: { name: string; shopName: string; orderNumber: string; total: string; payBy: string; url: string }) => (
      <>
        <Heading>{`${p.shopName} accepted your order`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.shopName} is setting the items of {p.orderNumber} aside for you. Total {p.total}.
        </Paragraph>
        <Paragraph>Pay by {p.payBy} to confirm your order. If you don&apos;t, it ends and nothing is charged.</Paragraph>
        <ActionButton href={p.url}>{`Pay ${p.total}`}</ActionButton>
        <Note last>{TEST_PAYMENT}</Note>
      </>
    ),
  },
  order_declined: {
    payload: orderBase.extend({ reasonLabel: z.string().nullable(), note: z.string().nullable(), shopUrl: z.string() }),
    subject: (p: { shopName: string; orderNumber: string }) => `${p.shopName} can't take ${p.orderNumber}`,
    body: (p: { name: string; shopName: string; orderNumber: string; reasonLabel: string | null; note: string | null; shopUrl: string }) => (
      <>
        <Heading>{`${p.shopName} can't take your order`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        {p.reasonLabel && <Paragraph>{p.reasonLabel}</Paragraph>}
        {p.note && <InfoBox label={p.orderNumber} lines={[`Note from ${p.shopName}: ${p.note}`]} />}
        <Paragraph>Nothing was charged. You can order again from the booth while ordering is open.</Paragraph>
        <ActionButton href={p.shopUrl}>{`Back to ${p.shopName}`}</ActionButton>
      </>
    ),
  },
  order_expired: {
    payload: orderBase.extend({ audience: audience, acceptBy: z.string() }),
    subject: (p: { audience: string; orderNumber: string }) => (p.audience === 'vendor' ? `You missed order ${p.orderNumber}` : `${p.orderNumber} wasn't answered in time`),
    body: (p: { audience: string; name: string; shopName: string; orderNumber: string; acceptBy: string; url: string }) => (
      <>
        <Heading>{p.audience === 'vendor' ? `You missed ${p.orderNumber}` : `${p.orderNumber} wasn't answered`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        {p.audience === 'vendor' ? (
          <Paragraph>No one answered it by {p.acceptBy}, so it was missed. Keep Orders open with the sound on during the market.</Paragraph>
        ) : (
          <Paragraph>
            {p.shopName} didn&apos;t answer by {p.acceptBy}, so the order ended. Nothing was charged.
          </Paragraph>
        )}
        <ActionButton href={p.url}>See the order</ActionButton>
      </>
    ),
  },
  order_canceled: {
    payload: orderBase.extend({
      audience: audience,
      canceledBy: z.enum(['consumer', 'vendor', 'staff', 'system']),
      reason: z.string().nullable(),
      wasAccepted: z.boolean(),
      items: z.array(z.string()),
      // One booth of several dropped out after payment opened: what the shopper now pays (05 §5.2).
      newTotal: z.string().optional(),
    }),
    subject: (p: { canceledBy: string; shopName: string; orderNumber: string }) =>
      p.canceledBy === 'consumer' ? `${p.orderNumber} was canceled by the customer` : p.canceledBy === 'vendor' ? `${p.shopName} canceled ${p.orderNumber}` : `${p.orderNumber} was canceled`,
    body: (p: { audience: string; canceledBy: string; name: string; shopName: string; orderNumber: string; reason: string | null; wasAccepted: boolean; items: string[]; newTotal?: string; url: string }) => (
      <>
        <Heading>{`${p.orderNumber} was canceled`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.canceledBy === 'consumer' ? 'The customer canceled this order.' : p.canceledBy === 'vendor' ? `${p.shopName} canceled your order.` : 'Creavent canceled this order.'}
        </Paragraph>
        {p.reason && <InfoBox label="Reason" lines={[p.reason]} />}
        {p.audience === 'vendor' ? (
          <>
            <InfoBox label="Items" lines={p.items} />
            {p.wasAccepted && <Paragraph>Put the items back.</Paragraph>}
          </>
        ) : p.newTotal ? (
          <Paragraph>{`${p.shopName} canceled their part. The rest of your order still waits for payment: the new total is ${p.newTotal}.`}</Paragraph>
        ) : (
          <Paragraph>Nothing was charged.</Paragraph>
        )}
        <ActionButton href={p.url}>See the order</ActionButton>
      </>
    ),
  },
  order_paid: {
    payload: orderBase.extend({
      audience: audience,
      items: z.array(z.string()),
      subtotal: z.string().optional(),
      deliveryFee: z.string().optional(),
      total: z.string().optional(),
      method: z.string().optional(),
      paidAt: z.string().optional(),
      slotLabel: z.string().nullable().optional(),
      vendorAmount: z.string().optional(),
      boothCount: z.number().int().optional(),
    }),
    subject: (p: { audience: string; orderNumber: string }) => (p.audience === 'vendor' ? `${p.orderNumber} is paid: get it ready` : `Payment received for ${p.orderNumber}`),
    body: (p: { audience: string; name: string; orderNumber: string; items: string[]; subtotal?: string; deliveryFee?: string; total?: string; method?: string; paidAt?: string; slotLabel?: string | null; vendorAmount?: string; boothCount?: number; url: string }) =>
      p.audience === 'vendor' ? (
        <>
          <Heading>{`${p.orderNumber} is paid`}</Heading>
          <Paragraph>Hi {firstName(p.name)},</Paragraph>
          <InfoBox label="Get these ready" lines={p.items} />
          <Paragraph>
            {p.slotLabel ? `A rider will pick it up at ${p.slotLabel}.` : 'A rider will pick it up at your booth.'} We&apos;ll email you their name and plate.
          </Paragraph>
          {(p.boothCount ?? 1) > 1 && <Paragraph>{`One rider collects from ${p.boothCount} booths.`}</Paragraph>}
          {p.vendorAmount && <Paragraph>{`You'd receive ${p.vendorAmount}. Test mode: nothing is paid out.`}</Paragraph>}
          <ActionButton href={p.url}>Open the order</ActionButton>
          <Note last>{TEST_MODE}</Note>
        </>
      ) : (
        <>
          <Heading>Payment received</Heading>
          <Paragraph>Hi {firstName(p.name)},</Paragraph>
          <InfoBox
            label={`Paid ${p.total} · ${p.method} (test)`}
            lines={[...(p.paidAt ? [manila.format(new Date(p.paidAt))] : []), ...p.items, `Items ${p.subtotal}`, `Delivery ${p.deliveryFee}`]}
          />
          <Paragraph>We&apos;re booking a rider. We&apos;ll email you their details.</Paragraph>
          <ActionButton href={p.url}>See your order</ActionButton>
          <Note last>{TEST_PAYMENT}</Note>
        </>
      ),
  },
  order_payment_expired: {
    payload: orderBase.extend({ audience: audience, payBy: z.string() }),
    subject: (p: { audience: string; orderNumber: string }) => (p.audience === 'vendor' ? `${p.orderNumber} wasn't paid` : `Time to pay for ${p.orderNumber} ran out`),
    body: (p: { audience: string; name: string; orderNumber: string; payBy: string; url: string }) => (
      <>
        <Heading>{p.audience === 'vendor' ? `${p.orderNumber} wasn't paid` : 'Time to pay ran out'}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.audience === 'vendor' ? `The customer didn't pay by ${p.payBy}. Put the items back.` : `The order ended at ${p.payBy}. Nothing was charged.`}
        </Paragraph>
        <ActionButton href={p.url}>See the order</ActionButton>
        <Note last>{TEST_MODE}</Note>
      </>
    ),
  },
  // Every booth answered, or the time ran out, and at least one accepted (05 §8.2). One email for the whole basket.
  market_order_payable: {
    payload: orderBase.extend({ booths: z.array(z.object({ shopName: z.string(), answer: z.string() })), total: z.string(), payBy: z.string() }),
    subject: (p: { orderNumber: string; payBy: string }) => `${p.orderNumber} is ready to pay: pay by ${p.payBy}`,
    body: (p: { name: string; orderNumber: string; booths: { shopName: string; answer: string }[]; total: string; payBy: string; url: string }) => (
      <>
        <Heading>Your order is ready to pay</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <InfoBox label={p.orderNumber} lines={p.booths.map((b) => `${b.shopName}: ${b.answer}`)} />
        <Paragraph>
          You pay only for the booths that accepted, with one delivery fee. Total {p.total}. Pay by {p.payBy}, or the order ends
          and nothing is charged.
        </Paragraph>
        <ActionButton href={p.url}>{`Pay ${p.total}`}</ActionButton>
        <Note last>{TEST_PAYMENT}</Note>
      </>
    ),
  },
  market_order_unfulfilled: {
    payload: orderBase.extend({ booths: z.array(z.object({ shopName: z.string(), answer: z.string() })), shopUrl: z.string() }),
    subject: (p: { orderNumber: string }) => `None of the booths could take ${p.orderNumber}`,
    body: (p: { name: string; orderNumber: string; booths: { shopName: string; answer: string }[]; shopUrl: string }) => (
      <>
        <Heading>None of the booths could take your order</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <InfoBox label={p.orderNumber} lines={p.booths.map((b) => `${b.shopName}: ${b.answer}`)} />
        <Paragraph>Nothing was charged. You can order again while ordering is open.</Paragraph>
        <ActionButton href={p.shopUrl}>Back to the market</ActionButton>
      </>
    ),
  },
  // ─── Delivery (02 §5). No phone number or address in a payload (01 §7): the order page has Call rider. ───
  delivery_rider_assigned: {
    payload: orderBase.extend({ audience: audience, riderName: z.string(), vehiclePlate: z.string().nullable(), slotLabel: z.string().nullable() }),
    subject: (p: { audience: string; orderNumber: string; riderName: string }) => (p.audience === 'vendor' ? `Rider for ${p.orderNumber}: ${p.riderName}` : `Your rider for ${p.orderNumber}`),
    body: (p: { audience: string; name: string; orderNumber: string; shopName: string; riderName: string; vehiclePlate: string | null; slotLabel: string | null; url: string }) => (
      <>
        <Heading>{p.audience === 'vendor' ? `Rider for ${p.orderNumber}` : 'Your rider'}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <InfoBox label={p.riderName} lines={p.vehiclePlate ? [`Plate ${p.vehiclePlate}`] : []} />
        <Paragraph>
          {p.audience === 'vendor'
            ? `Hand the order to this rider at ${p.slotLabel ?? 'your booth'}.`
            : `${p.riderName} is going to ${p.shopName} to pick up your order. You can call them from your order page.`}
        </Paragraph>
        <ActionButton href={p.url}>{p.audience === 'vendor' ? 'Open the order' : 'See your order'}</ActionButton>
      </>
    ),
  },
  delivery_picked_up: {
    payload: orderBase.extend({ riderName: z.string() }),
    subject: (p: { orderNumber: string }) => `${p.orderNumber} is on the way`,
    body: (p: { name: string; shopName: string; riderName: string; url: string }) => (
      <>
        <Heading>On the way to you</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>
          {p.riderName} picked up your order from {p.shopName}.
        </Paragraph>
        <ActionButton href={p.url}>See your order</ActionButton>
      </>
    ),
  },
  order_completed: {
    payload: orderBase.extend({ audience: audience, completedAt: z.string(), subtotal: z.string().optional(), commission: z.string().optional(), vendorAmount: z.string().optional() }),
    subject: (p: { orderNumber: string }) => `${p.orderNumber} was delivered`,
    body: (p: { audience: string; name: string; orderNumber: string; completedAt: string; subtotal?: string; commission?: string; vendorAmount?: string; url: string }) => (
      <>
        <Heading>{`${p.orderNumber} was delivered`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <Paragraph>Delivered at {p.completedAt}.</Paragraph>
        {p.audience === 'vendor' && <InfoBox label="Money" lines={[`Goods ${p.subtotal}`, `Creavent fee ${p.commission}`, `You'd receive ${p.vendorAmount}`]} />}
        <ActionButton href={p.url}>See the order</ActionButton>
        {p.audience === 'vendor' && <Note last>Test mode. Nothing is paid out.</Note>}
      </>
    ),
  },
  order_failed: {
    // refund: one booth of several couldn't hand over, and its goods are refunded (05 §5.3).
    payload: orderBase.extend({ audience: audience, reason: z.string(), refund: z.string().optional() }),
    subject: (p: { orderNumber: string; shopName: string; audience: string; refund?: string }) =>
      p.audience === 'consumer' && p.refund ? `${p.shopName} couldn't hand over part of ${p.orderNumber}` : `We couldn't deliver ${p.orderNumber}`,
    body: (p: { audience: string; name: string; orderNumber: string; shopName: string; reason: string; refund?: string; url: string }) => (
      <>
        <Heading>{p.audience === 'consumer' && p.refund ? `${p.shopName} couldn't hand over your items` : `We couldn't deliver ${p.orderNumber}`}</Heading>
        <Paragraph>Hi {firstName(p.name)},</Paragraph>
        <InfoBox label="Reason" lines={[p.reason]} />
        {p.audience === 'consumer' && p.refund && <Paragraph>{`${p.shopName} couldn't hand over your items. ${p.refund} will be refunded. The rest of your order still goes out.`}</Paragraph>}
        {p.audience === 'consumer' && <Paragraph>This was a test payment, so no money moved.</Paragraph>}
        <ActionButton href={p.url}>See the order</ActionButton>
      </>
    ),
  },
  // To staff (01 §7): a delivery to book in Maxim, one a courier handed to staff (B8), and the payment problems of B5.
  staff_alert: {
    payload: z.object({
      url: z.string(),
      supportEmail: z.string(),
      reason: z.enum(['to_book', 'needs_staff', 'late_payment', 'payment_problem']),
      orderNumbers: z.array(z.string()),
      shopName: z.string(),
      eventName: z.string().optional(),
      slotLabel: z.string().nullable().optional(),
      paidAt: z.string().nullable().optional(),
      detail: z.string(),
    }),
    subject: (p: { reason: string; orderNumbers: string[]; shopName: string }) =>
      p.reason === 'to_book' || p.reason === 'needs_staff' ? `Book a delivery: ${p.orderNumbers.join(', ')} from ${p.shopName}` : `Payment problem: ${p.orderNumbers.join(', ')}`,
    body: (p: { reason: string; orderNumbers: string[]; shopName: string; eventName?: string; slotLabel?: string | null; paidAt?: string | null; detail: string; url: string }) =>
      p.reason === 'to_book' || p.reason === 'needs_staff' ? (
        <>
          <Heading>{`Book a delivery: ${p.orderNumbers.join(', ')}`}</Heading>
          <InfoBox label={p.shopName} lines={[[p.eventName, p.slotLabel && `Booth ${p.slotLabel}`].filter(Boolean).join(' · '), ...(p.paidAt ? [`Paid ${p.paidAt}`] : []), p.detail]} />
          <ActionButton href={p.url}>Open the delivery</ActionButton>
          <Note last>{TEST_MODE}</Note>
        </>
      ) : (
        <>
          <Heading>{`Payment problem: ${p.orderNumbers.join(', ')}`}</Heading>
          <InfoBox label={p.shopName} lines={[p.detail]} />
          <ActionButton href={p.url}>Open the admin</ActionButton>
          <Note last>{TEST_MODE}</Note>
        </>
      ),
  },
} satisfies Record<NotificationType, unknown>;

export async function renderEmail(type: NotificationType, payload: unknown) {
  const template = templates[type];
  const data = template.payload.parse(payload);
  // Some subjects name the shop or event, from the same payload.
  const subject = (template.subject as (p: typeof data) => string)(data);
  const preview = 'preview' in template ? template.preview() : subject;
  // Each body takes its own payload shape, which parse() above guarantees.
  const body = (template.body as (p: typeof data) => React.ReactNode)(data);
  const element = (
    <EmailLayout preview={preview} supportEmail={data.supportEmail} siteHost={new URL(data.url).host}>
      {body}
    </EmailLayout>
  );
  return {
    subject,
    html: await render(element),
    text: await render(element, { plainText: true }),
  };
}
