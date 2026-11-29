import * as crypto from 'crypto';
import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { isProductionLike } from './runtime-mode';

export const isProd = (): boolean => isProductionLike();

const basicAuth = (): string =>
  'Basic ' + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');

export function safeEqualHex(a: string, b: string): boolean {
  try {
    const x = Buffer.from(a, 'hex');
    const y = Buffer.from(b, 'hex');
    return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
  } catch {
    return false;
  }
}

export function razorpaySignature(orderId: string, paymentId: string): string {
  const secret = process.env.RAZORPAY_KEY_SECRET || '';
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

/** Hard cap on every outbound Razorpay call so a stalled gateway cannot hold a request open indefinitely. */
const RAZORPAY_TIMEOUT_MS = 15_000;

/** fetch() that turns a timeout / network failure into a clean 502 instead of an unhandled 500. */
async function razorpayFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(RAZORPAY_TIMEOUT_MS) });
  } catch (err: any) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new BadGatewayException(
      timedOut
        ? 'Payment gateway timed out. If money was deducted your coins will be credited automatically within a few minutes.'
        : 'Payment gateway is unreachable. Please try again shortly.',
    );
  }
}

export async function createRazorpayOrder(amountPaise: number, receipt: string, notes: Record<string, any>) {
  const res = await razorpayFetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: basicAuth() },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new BadGatewayException(`Payment gateway order creation failed: ${res.statusText} ${errText}`);
  }
  return res.json();
}

export async function assertCaptured(paymentId: string, orderId: string, amountPaise: number) {
  const res = await razorpayFetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: basicAuth() },
  });
  if (!res.ok) {
    if (res.status >= 500) {
      throw new BadGatewayException(
        'Payment gateway returned a temporary error. If money was deducted your coins will be credited automatically within a few minutes.',
      );
    }
    throw new BadRequestException('Payment not captured or amount mismatch on gateway');
  }
  const p: any = await res.json().catch(() => null);
  // H-03: Removed 'authorized' — only 'captured' means Razorpay has settled funds.
  // 'authorized' means card hold only; it can still be declined at capture time.
  if (!p || p.order_id !== orderId || p.amount !== amountPaise || p.status !== 'captured') {
    throw new BadRequestException('Payment not captured or amount mismatch on gateway');
  }
}
