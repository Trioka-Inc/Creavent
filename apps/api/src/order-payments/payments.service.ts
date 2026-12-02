import { BadRequestException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { OutboxService } from '../notifications/outbox.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { z } from 'zod';
import { checkPayment, endCheckout, startCheckout, type Deps } from './checkout.js';
import type { Maya } from './maya-client.js';
import { applyOnce, verifyMayaWebhook } from './maya-webhook.js';
import { applyMayaPayment } from './order-payment-status.js';

// The Maya client and the webhook signing keys, injected so tests use a fake and their own key pair
// (03 §10.1), as STORAGE is.
export const MAYA = Symbol('MAYA');
export const MAYA_WEBHOOK_KEYS = Symbol('MAYA_WEBHOOK_KEYS');

const log = new Logger('Payments');

// Consumer order payments with Maya Checkout (docs/event-shop/03-payments-and-delivery.md §2). Callers check
// who may act; this talks to Maya and applies what it says.
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    @Inject(MAYA) private readonly maya: Maya,
    @Inject(MAYA_WEBHOOK_KEYS) private readonly webhookKeys: string[],
  ) {}

  private get deps(): Deps {
    return { prisma: this.prisma, outbox: this.outbox, maya: this.maya };
  }

  // Where the consumer pays for a market order: the current checkout, or a new one (03 §2.3).
  pay(marketOrderId: string) {
    return this.reachMaya(() => startCheckout(this.deps, marketOrderId));
  }

  // The consumer's check on the way back from Maya (03 §2.4.6). A Maya error is logged, not shown: the page
  // keeps refreshing and the job asks again.
  async check(paymentId: string) {
    await checkPayment(this.deps, paymentId).catch((error: unknown) => log.warn(`Order payment ${paymentId}: check failed: ${error instanceof Error ? error.message : String(error)}`));
  }

  // Before a person cancels a market order awaiting payment, or one of its accepted booths (03 §2.5).
  endCheckout(paymentId: string) {
    return this.reachMaya(() => endCheckout(this.deps, paymentId));
  }

  // POST /api/webhooks/maya (03 §2.4). Signature and timestamp first. With shared sandbox keys every user's
  // payments reach a registered URL, so only our own checkouts are read and recorded. The body is never
  // applied: Maya doesn't sign the timestamp, so a signed body can be replayed, and it is only a prompt to
  // read the payment from Maya with the secret key, as the check and the job do.
  async webhook(headers: { signature?: string; timestamp?: string }, body: unknown, ip: string | undefined) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Body is not a Maya payment');
    const verified = verifyMayaWebhook(headers, body as Record<string, unknown>, this.webhookKeys);
    if (!verified.ok) {
      log.warn(`Maya webhook refused (from ${ip ?? 'unknown'}): ${verified.reason}`);
      throw new UnauthorizedException(verified.reason);
    }
    const parsed = z.object({ id: z.string().min(1), status: z.string().min(1) }).safeParse(body);
    if (!parsed.success) throw new BadRequestException('Body is not a Maya payment');
    // IP logged only: the forward through the web app hides Maya's address, and a header can be spoofed (03 §2.4.2).
    log.log(`Maya webhook ${parsed.data.status} for ${parsed.data.id} (from ${ip ?? 'unknown'})`);
    const row = await this.prisma.orderPayment.findFirst({ where: { provider: 'maya', providerCheckoutId: parsed.data.id } });
    if (!row) return { received: true };
    // A 503 when Maya can't be read: Maya retries the webhook.
    const maya = await this.reachMaya(() => this.maya.getPayment(parsed.data.id));
    await this.prisma.$transaction(async (tx) => {
      // Once per payment and the status Maya gave when we read it.
      const eventId = `${maya.id}:${maya.status}`;
      const events = { record: async (id: string) => (await tx.paymentWebhookEvent.createMany({ data: [{ providerEventId: id, type: maya.status, payload: body as Prisma.InputJsonObject }], skipDuplicates: true })).count === 1 };
      await applyOnce(events, eventId, async () => {
        await applyMayaPayment(tx, this.outbox, { paymentId: row.id, maya });
        await tx.paymentWebhookEvent.update({ where: { providerEventId: eventId }, data: { processedAt: new Date() } });
      });
    });
    return { received: true };
  }

  // Maya down, slow or not set up is a 503 the person can retry, never a 500.
  private async reachMaya<T>(call: () => Promise<T>) {
    try {
      return await call();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      log.error(`Maya call failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new ServiceUnavailableException("We couldn't reach Maya, our test payment provider. Try again in a moment.");
    }
  }
}
