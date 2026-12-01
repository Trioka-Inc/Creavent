import type { BookResult, CancelResult, DeliveryJob, DeliveryProvider, ProviderUpdate } from '../../src/deliveries/provider.js';

// An automated courier with scripted answers and a call log (03-payments-and-delivery.md §10.1). It stands in for
// test_courier in the registry. book answers booked unless a scripted answer is queued; refresh answers "no change".
export class FakeDeliveryProvider implements DeliveryProvider {
  readonly name = 'test_courier' as const;
  readonly manual = false;
  calls: { method: 'book' | 'refresh' | 'cancel'; arg: string }[] = [];
  bookAnswers: (BookResult | Error)[] = [];
  refreshAnswers: ProviderUpdate[] = [];
  cancelAnswer: CancelResult = { canceled: true };
  // Holds book for this long, so two runs overlap.
  bookDelayMs = 0;

  async quote(): Promise<never> {
    throw new Error('FakeDeliveryProvider does not quote');
  }

  async book(job: DeliveryJob): Promise<BookResult> {
    this.calls.push({ method: 'book', arg: job.deliveryId });
    if (this.bookDelayMs) await new Promise((resolve) => setTimeout(resolve, this.bookDelayMs));
    const answer = this.bookAnswers.shift() ?? { outcome: 'booked', update: { status: 'booked', externalRef: `FAKE-${job.orderReference}-${job.attempt}`, fareAmount: '60.00', raw: {} } };
    if (answer instanceof Error) throw answer;
    return answer;
  }

  async refresh(externalRef: string): Promise<ProviderUpdate> {
    this.calls.push({ method: 'refresh', arg: externalRef });
    return this.refreshAnswers.shift() ?? { status: null, raw: {} };
  }

  async cancel(externalRef: string): Promise<CancelResult> {
    this.calls.push({ method: 'cancel', arg: externalRef });
    return this.cancelAnswer;
  }

  booked() {
    return this.calls.filter((c) => c.method === 'book').length;
  }
}
