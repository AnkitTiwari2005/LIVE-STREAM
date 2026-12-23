import 'reflect-metadata';
import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Body, Controller, HttpCode, HttpStatus, Module, Post, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AccessToken } from 'livekit-server-sdk';

const request = require('supertest');

const TEST_API_KEY = 'APIWebhookTestKey123';
const TEST_API_SECRET = 'SuperSecretLiveKitSigningKeyForWebhookTests99';

process.env.LIVEKIT_API_KEY = TEST_API_KEY;
process.env.LIVEKIT_API_SECRET = TEST_API_SECRET;

import { LiveKitWebhookController } from '../src/modules/video/controllers/livekit-webhook.controller';

@Controller('echo-json')
class EchoJsonController {
  @Post()
  @HttpCode(HttpStatus.OK)
  echo(@Body() body: any, @Req() req: any) {
    return {
      parsed: body,
      hasRawBody: Buffer.isBuffer(req.rawBody) && req.rawBody.length > 0,
    };
  }
}

function createMockPrisma() {
  return {
    stream: {
      findUnique: async () => null,
    },
  };
}

@Module({
  controllers: [LiveKitWebhookController, EchoJsonController],
  providers: [
    {
      provide: (require('../src/database/prisma.service') as any).PrismaService,
      useFactory: createMockPrisma,
    },
  ],
})
class WebhookTestModule {}

async function signWebhookPayload(rawJson: string, apiKey = TEST_API_KEY, apiSecret = TEST_API_SECRET) {
  const sha256 = crypto.createHash('sha256').update(rawJson, 'utf8').digest('base64');
  const token = new AccessToken(apiKey, apiSecret);
  token.sha256 = sha256;
  return token.toJwt();
}

let passed = 0;
function ok(cond: any, msg: string) {
  assert.ok(cond, msg);
  passed++;
  console.log('PASS', msg);
}

async function createApp(bodyParserTypes?: string | string[]) {
  const app: any = await NestFactory.create(WebhookTestModule, {
    rawBody: true,
    logger: false,
  });
  if (bodyParserTypes !== undefined) {
    app.useBodyParser('json', { type: bodyParserTypes });
  }
  app.setGlobalPrefix('api/v1');
  await app.init();
  return app;
}

(async () => {
  const payload = JSON.stringify({
    event: 'room_started',
    room: { sid: 'RM_test123', name: 'nonexistent-room-webhook-test' },
  });
  const validJwt = await signWebhookPayload(payload);

  // 1. Control baseline: without useBodyParser, application/webhook+json lacks req.rawBody and returns 401
  const defaultApp = await createApp();
  try {
    const resDefault = await request(defaultApp.getHttpServer())
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', validJwt)
      .send(payload);
    ok(
      resDefault.status === 401 &&
        String(resDefault.body?.message || '').includes('Missing raw body'),
      'baseline without custom type returns 401 Missing raw body for application/webhook+json',
    );
  } finally {
    await defaultApp.close();
  }

  // 2. Regression guard: registering only application/webhook+json suppresses Nest default application/json parser
  const singleTypeApp = await createApp('application/webhook+json');
  try {
    const resRegular = await request(singleTypeApp.getHttpServer())
      .post('/api/v1/echo-json')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ hello: 'world' }));
    ok(
      resRegular.body?.hasRawBody === false,
      'proves single-type useBodyParser omits application/json when registered pre-init',
    );
  } finally {
    await singleTypeApp.close();
  }

  // 3. Production configuration: ['application/json', 'application/webhook+json'] with rawBody: true
  const app = await createApp(['application/json', 'application/webhook+json']);
  try {
    const server = app.getHttpServer();

    const resSigned = await request(server)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', validJwt)
      .send(payload);
    ok(
      resSigned.status === 200 && resSigned.body?.received === true,
      'signed application/webhook+json request returns 200 { received: true }',
    );

    const resSignedCharset = await request(server)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json; charset=utf-8')
      .set('Authorization', validJwt)
      .send(payload);
    ok(
      resSignedCharset.status === 200 && resSignedCharset.body?.received === true,
      'signed application/webhook+json; charset=utf-8 request returns 200 { received: true }',
    );

    const badKeyJwt = await signWebhookPayload(payload, TEST_API_KEY, 'wrong-secret-key-00000000000000000');
    const resBadSig = await request(server)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', badKeyJwt)
      .send(payload);
    ok(
      resBadSig.status === 401 &&
        String(resBadSig.body?.message || '').includes('Invalid LiveKit webhook signature'),
      'bad signature on application/webhook+json returns 401',
    );

    const tamperedPayload = JSON.stringify({
      event: 'room_finished',
      room: { sid: 'RM_test123', name: 'tampered-room-id' },
    });
    const resTampered = await request(server)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .set('Authorization', validJwt)
      .send(tamperedPayload);
    ok(
      resTampered.status === 401 &&
        String(resTampered.body?.message || '').includes('Invalid LiveKit webhook signature'),
      'tampered body with valid JWT returns 401',
    );

    const resMissingAuth = await request(server)
      .post('/api/v1/webhooks/livekit')
      .set('Content-Type', 'application/webhook+json')
      .send(payload);
    ok(
      resMissingAuth.status === 401 &&
        String(resMissingAuth.body?.message || '').includes('Authorization header is missing'),
      'missing Authorization header returns 401',
    );

    const resJson = await request(server)
      .post('/api/v1/echo-json')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ hello: 'world' }));
    ok(
      resJson.status === 200 &&
        resJson.body?.parsed?.hello === 'world' &&
        resJson.body?.hasRawBody === true,
      'standard application/json requests still parse body and retain req.rawBody',
    );
  } finally {
    await app.close();
  }

  // 4. Static guard on backend/src/main.ts
  const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main.ts'), 'utf8');
  ok(
    /NestFactory\.create\(AppModule,\s*\{[\s\S]*rawBody:\s*true/.test(mainSrc) &&
      mainSrc.includes("app.useBodyParser('json', { type: ['application/json', 'application/webhook+json'] });"),
    'backend/src/main.ts enables rawBody: true and registers both application/json and application/webhook+json',
  );

  console.log(`\n${passed} passed, 0 failed`);
})();
