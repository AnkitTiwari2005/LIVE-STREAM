import 'reflect-metadata';
import Module from 'module';

process.env.NODE_ENV = 'test';
delete process.env.RAZORPAY_WEBHOOK_SECRET;

const origLoad = (Module as any)._load;
(Module as any)._load = function (r: string, ...a: any[]) {
  if (r === '@prisma/client') {
    const e = (...k: string[]) => Object.fromEntries(k.map((x) => [x, x]));
    return {
      StreamStatus: e('LIVE', 'ENDED', 'DRAFT', 'RECONNECTING_GRACE_PERIOD'),
      UserRole: e('VIEWER', 'STREAMER', 'ADMIN'),
      UserStatus: e('ACTIVE', 'SUSPENDED', 'BANNED', 'DELETION_REQUESTED'),
      KycStatus: e('PENDING', 'APPROVED', 'REJECTED', 'MORE_INFO_NEEDED'),
      PaymentStatus: e('PENDING', 'SUCCESS', 'FAILED'),
      PaymentProvider: e('RAZORPAY', 'CASHFREE', 'MOCK'),
      WalletTxType: e('CREDIT', 'DEBIT'),
      WalletTxCategory: e(
        'JOINING_BONUS',
        'TOPUP_PURCHASE',
        'STREAM_METERED_VIEW',
        'DAKSHINA_OFFERING',
        'ADMIN_ADJUSTMENT',
        'PROMOTIONAL_REWARD',
      ),
      ViewingSessionStatus: e('ACTIVE'),
      StreamerEarningSource: e('DAKSHINA', 'WATCH_TIME'),
      Prisma: {},
      PrismaClient: class {},
    };
  }
  return origLoad.call(this, r, ...a);
};

let pass = 0;
let fail = 0;
const ok = (c: boolean, m: string) => {
  if (c) {
    pass++;
    console.log(`PASS ${m}`);
  } else {
    fail++;
    console.error(`FAIL ${m}`);
  }
};

(async () => {
  const { AdminService } = require('../src/modules/admin/admin.service');
  const { WalletService } = require('../src/modules/wallet/wallet.service');
  const { PaymentsService } = require('../src/modules/payments/payments.service');

  // 1. AdminService.getCoinPurchases validation, filtering, refund status, summary & pagination
  const capturedPurchaseCalls: any[] = [];
  const sampleOrders = [
    {
      id: 'ord-1',
      orderId: 'order_1',
      paymentId: 'pay_1',
      provider: 'RAZORPAY',
      status: 'SUCCESS',
      failureReason: null,
      amountInr: '100.00',
      coinsToCredit: 150,
      createdAt: new Date('2026-12-01T10:00:00Z'),
      updatedAt: new Date('2026-12-01T10:01:00Z'),
      user: { id: 'u1', name: 'Rohit', email: 'rohit@example.com', role: 'VIEWER', status: 'ACTIVE', deletedAt: null },
      package: { sku: 'shubh_150', name: 'Shubh Starter', coins: 150, bonusCoins: 0, totalCoins: 150, priceInr: '100.00' },
    },
    {
      id: 'ord-2',
      orderId: 'order_2',
      paymentId: 'pay_2',
      provider: 'RAZORPAY',
      status: 'SUCCESS',
      failureReason: 'REFUNDED',
      amountInr: '500.00',
      coinsToCredit: 900,
      createdAt: new Date('2026-12-02T10:00:00Z'),
      updatedAt: new Date('2026-12-02T10:05:00Z'),
      user: { id: 'u2', name: 'Amit', email: 'amit@example.com', role: 'VIEWER', status: 'ACTIVE', deletedAt: null },
      package: { sku: 'siddhi_900', name: 'Siddhi Pack', coins: 750, bonusCoins: 150, totalCoins: 900, priceInr: '500.00' },
    },
  ];

  const txCalls: any[] = [];
  const userSearchCalls: any[] = [];
  const prismaAdmin: any = {
    walletTopupOrder: {
      findMany: async (q: any) => {
        capturedPurchaseCalls.push(q);
        return sampleOrders;
      },
      count: async (q: any) => {
        if (q?.where?.status === 'PENDING') return 3;
        if (q?.where?.status === 'FAILED') return 1;
        return 2;
      },
      aggregate: async (q: any) => {
        if (q?.where?.failureReason === 'REFUNDED') {
          return { _sum: { amountInr: '500.00', coinsToCredit: 900 }, _count: { _all: 1 } };
        }
        return { _sum: { amountInr: '100.00', coinsToCredit: 150 }, _count: { _all: 1 } };
      },
    },
    walletTransaction: {
      findMany: async (q: any) => {
        txCalls.push(q);
        return [
          {
            id: 'tx-1',
            type: 'CREDIT',
            category: 'TOPUP_PURCHASE',
            amountCoins: 150,
            balanceBefore: 100,
            balanceAfter: 250,
            streamId: null,
            referenceId: 'order_1',
            idempotencyKey: 'topup_ord-1',
            metadata: { packageSku: 'shubh_150', amountInr: 100 },
            createdAt: new Date('2026-12-01T10:01:00Z'),
            wallet: {
              id: 'w1',
              balanceCoins: 250,
              user: { id: 'u1', name: 'Rohit', email: 'rohit@example.com', role: 'VIEWER', status: 'ACTIVE', deletedAt: null },
            },
          },
          {
            id: 'tx-2',
            type: 'DEBIT',
            category: 'DAKSHINA_OFFERING',
            amountCoins: 21,
            balanceBefore: 100,
            balanceAfter: 79,
            streamId: 'stream-1',
            referenceId: 'off-1',
            idempotencyKey: 'dak_tx_1',
            metadata: null,
            createdAt: new Date('2026-12-01T11:00:00Z'),
            wallet: {
              id: 'w2',
              balanceCoins: 79,
              user: { id: 'u2', name: 'Amit', email: 'amit@example.com', role: 'VIEWER', status: 'ACTIVE', deletedAt: null },
            },
          },
          {
            id: 'tx-3',
            type: 'DEBIT',
            category: 'ADMIN_ADJUSTMENT',
            amountCoins: 900,
            balanceBefore: 900,
            balanceAfter: 0,
            streamId: null,
            referenceId: 'refund_pay_2',
            idempotencyKey: 'refund_wh_rf1',
            metadata: { reason: 'RAZORPAY_REFUND' },
            createdAt: new Date('2026-12-02T10:05:00Z'),
            wallet: {
              id: 'w2',
              balanceCoins: 0,
              user: { id: 'u2', name: 'Amit', email: 'amit@example.com', role: 'VIEWER', status: 'ACTIVE', deletedAt: null },
            },
          },
        ];
      },
      count: async () => 3,
      groupBy: async () => [
        { type: 'CREDIT', category: 'TOPUP_PURCHASE', _sum: { amountCoins: 150 }, _count: { _all: 1 } },
        { type: 'DEBIT', category: 'DAKSHINA_OFFERING', _sum: { amountCoins: 21 }, _count: { _all: 1 } },
        { type: 'DEBIT', category: 'ADMIN_ADJUSTMENT', _sum: { amountCoins: 900 }, _count: { _all: 1 } },
      ],
    },
    userWallet: {
      aggregate: async () => ({ _sum: { balanceCoins: 5469 } }),
    },
    stream: {
      findMany: async ({ where }: any) => [{ id: where.id.in[0], title: 'Ganga Aarti Live' }],
    },
    user: {
      findMany: async (q: any) => {
        userSearchCalls.push(q);
        return [
          {
            id: 'u1',
            email: 'rohit@example.com',
            name: 'Rohit',
            role: 'VIEWER',
            status: 'ACTIVE',
            wallet: { balanceCoins: 250, purchasedCoins: 150, bonusCoins: 100, lifetimeEarned: 250, lifetimeSpent: 0 },
          },
        ];
      },
    },
  };

  const adminSvc = new AdminService(prismaAdmin, {} as any, {} as any);

  const badStatus = await adminSvc
    .getCoinPurchases({ status: 'HACKED' })
    .then(() => false, (e: any) => e.constructor.name === 'BadRequestException');
  ok(badStatus, 'getCoinPurchases rejects invalid status with 400');

  const badDate = await adminSvc
    .getCoinPurchases({ from: 'invalid-date' })
    .then(() => false, (e: any) => e.constructor.name === 'BadRequestException');
  ok(badDate, 'getCoinPurchases rejects invalid date with 400');

  const badQueryLen = await adminSvc
    .getCoinPurchases({ query: 'x'.repeat(101) })
    .then(() => false, (e: any) => e.constructor.name === 'BadRequestException');
  ok(badQueryLen, 'getCoinPurchases rejects >100 char query with 400');

  const purRes = await adminSvc.getCoinPurchases({ status: 'ALL', page: -2, limit: 9999 });
  ok(capturedPurchaseCalls[0].take === 200 && capturedPurchaseCalls[0].skip === 0, 'getCoinPurchases clamps page/limit cleanly');
  ok(purRes.data[0].effectiveStatus === 'SUCCESS' && purRes.data[1].effectiveStatus === 'REFUNDED', 'getCoinPurchases distinguishes REFUNDED full refunds');
  ok(
    purRes.summary.grossInrCollected === 100 &&
      purRes.summary.refundedInr === 500 &&
      purRes.summary.totalCoinsPurchased === 150 &&
      purRes.summary.pendingOrders === 3 &&
      purRes.summary.failedOrders === 1,
    'getCoinPurchases computes accurate server-side summary totals',
  );

  await adminSvc.getCoinPurchases({ status: 'REFUNDED' });
  ok(
    capturedPurchaseCalls[1].where.status === 'SUCCESS' && capturedPurchaseCalls[1].where.failureReason === 'REFUNDED',
    'status=REFUNDED queries SUCCESS + failureReason=REFUNDED',
  );

  // 2. AdminService.getCoinTransactions validation, batch stream title enrichment & summaries
  const badTxType = await adminSvc
    .getCoinTransactions({ type: 'INVALID' })
    .then(() => false, (e: any) => e.constructor.name === 'BadRequestException');
  ok(badTxType, 'getCoinTransactions rejects invalid type with 400');

  const badTxCat = await adminSvc
    .getCoinTransactions({ category: 'DROP_TABLE' })
    .then(() => false, (e: any) => e.constructor.name === 'BadRequestException');
  ok(badTxCat, 'getCoinTransactions rejects invalid category with 400');

  const txRes = await adminSvc.getCoinTransactions({ userId: 'u2', from: '2026-12-01', to: '2026-12-02' });
  ok(txCalls[0].where.wallet?.userId === 'u2', 'getCoinTransactions filters by userId on wallet relation');
  ok(txRes.data[1].streamTitle === 'Ganga Aarti Live', 'getCoinTransactions batch-resolves streamTitle');
  ok(txRes.data[2].isRefundClawback === true && txRes.data[0].isRefundClawback === false, 'getCoinTransactions flags refund clawbacks');
  ok(
    txRes.summary.totalCreditedCoins === 150 &&
      txRes.summary.totalDebitedCoins === 921 &&
      txRes.summary.activeWalletBalanceCoins === 5469,
    'getCoinTransactions aggregates credit/debit/wallet totals accurately',
  );

  // 3. AdminService.searchUsers includes wallet without passwordHash
  const usersRes = await adminSvc.searchUsers('Rohit');
  ok(
    Boolean(userSearchCalls[0].select.wallet) &&
      !userSearchCalls[0].select.passwordHash &&
      usersRes[0].wallet.balanceCoins === 250,
    'searchUsers exposes wallet balance safely without passwordHash',
  );

  // 4. WalletService.verifyTopup writes metadata + PAYMENT_TOPUP_CREDITED AuditLog
  const verifyTxs: any[] = [];
  const verifyAudits: any[] = [];
  const prismaWallet: any = {
    walletTopupOrder: {
      findUnique: async () => ({
        id: 'ord-mock-1',
        userId: 'u1',
        orderId: 'order_mock_1',
        provider: 'MOCK',
        status: 'PENDING',
        coinsToCredit: 330,
        amountInr: '200.00',
        user: { email: 'rohit@example.com' },
        package: { sku: 'bhakti_330', name: 'Bhakti Pack', coins: 300, bonusCoins: 30, totalCoins: 330 },
      }),
    },
    $transaction: async (fn: any) =>
      fn({
        walletTopupOrder: { updateMany: async () => ({ count: 1 }) },
        userWallet: { upsert: async () => ({ id: 'w1', balanceCoins: 430 }) },
        walletTransaction: { create: async ({ data }: any) => verifyTxs.push(data) },
        auditLog: { create: async ({ data }: any) => verifyAudits.push(data) },
      }),
  };
  const walletSvc = new WalletService(prismaWallet, {} as any, {} as any);
  await walletSvc.verifyTopup('u1', { orderId: 'order_mock_1', paymentId: 'pay_mock_1' });
  ok(
    verifyTxs.length === 1 &&
      verifyTxs[0].metadata?.packageSku === 'bhakti_330' &&
      verifyTxs[0].metadata?.amountInr === 200 &&
      verifyTxs[0].metadata?.source === 'VERIFY_CALLBACK',
    'verifyTopup records structured metadata on TOPUP_PURCHASE transaction',
  );
  ok(
    verifyAudits.length === 1 &&
      verifyAudits[0].action === 'PAYMENT_TOPUP_CREDITED' &&
      verifyAudits[0].details?.orderId === 'order_mock_1',
    'verifyTopup writes PAYMENT_TOPUP_CREDITED AuditLog entry',
  );

  // 5. PaymentsService.handleWebhook (payment.captured) writes metadata + AuditLog
  const whTxs: any[] = [];
  const whAudits: any[] = [];
  const prismaWh: any = {
    walletTopupOrder: {
      findUnique: async () => ({
        id: 'ord-wh-1',
        userId: 'u1',
        orderId: 'order_rzp_1',
        provider: 'RAZORPAY',
        status: 'PENDING',
        coinsToCredit: 150,
        amountInr: '100.00',
        package: { sku: 'shubh_150', name: 'Shubh Starter', coins: 150, bonusCoins: 0 },
      }),
    },
    $transaction: async (fn: any) =>
      fn({
        walletTopupOrder: { updateMany: async () => ({ count: 1 }) },
        userWallet: { upsert: async () => ({ id: 'w1', balanceCoins: 250 }) },
        walletTransaction: { create: async ({ data }: any) => whTxs.push(data) },
        auditLog: { create: async ({ data }: any) => whAudits.push(data) },
      }),
  };
  const paySvc = new PaymentsService(prismaWh, null as any, null as any, null as any);
  await paySvc.handleWebhook({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_rzp_1', order_id: 'order_rzp_1' } } },
  });
  ok(
    whTxs.length === 1 && whTxs[0].metadata?.paymentId === 'pay_rzp_1' && whTxs[0].metadata?.source === 'WEBHOOK',
    'payment.captured webhook records structured metadata on TOPUP_PURCHASE transaction',
  );
  ok(
    whAudits.length === 1 && whAudits[0].action === 'PAYMENT_TOPUP_CREDITED' && whAudits[0].details?.source === 'WEBHOOK',
    'payment.captured webhook writes PAYMENT_TOPUP_CREDITED AuditLog entry',
  );

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
