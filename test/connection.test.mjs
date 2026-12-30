import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sts2, connect, connectStagehand, sts2 } from '../client/sts2.mjs';
import { once } from 'node:events';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { WebSocket, WebSocketServer } = require('ws');

async function serviceServer(
  t,
  { kind = 'Sts2', version = '2', missing = false, developer = false, omit } = {},
) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/rpc' });
  t.after(async () => {
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  const objects = [
    ...(missing
      ? []
      : [
          {
            id: 'sts',
            label: 'Sts2',
            contract: kind,
            version,
            operations: ['operate', 'operation', 'inspect', 'request'].filter(
              (name) => name !== omit,
            ),
          },
        ]),
    { id: 'other', label: 'Other', contract: 'Other', version: '1', operations: [] },
    ...(developer
      ? [
          { id: 'recorder', label: 'recorder', tool: true, operations: ['read'] },
          { id: 'screen', label: 'screen', tool: true, operations: ['capture'] },
        ]
      : []),
  ];
  server.on('connection', (socket) =>
    socket.on('message', (bytes) => {
      const { id, method, params } = JSON.parse(bytes.toString());
      let result = params;
      switch (method) {
        case 'session.hello':
          assert.equal(params.token, 'test');
          assert.equal(params.protocol, 2);
          result = { protocol: 2, services: objects };
          break;
        case 'services.list':
          result = objects;
          break;
        case 'service.observe':
          result = { value: { screen: 'NCardRewardSelectionScreen', ready: true } };
          break;
        case 'test.echo':
          assert.deepEqual(params.target, { $ref: 'sts' });
          result = { target: { $ref: 'sts', $service: objects[0] } };
          break;
        case 'test.reference':
          result = { $ref: 'sts', $service: objects[0] };
          break;
        case 'service.invoke':
          if (params.id === 'screen' && params.operation === 'capture')
            result = { base64: 'AQID', width: 1, height: 1 };
          break;
      }
      socket.send(JSON.stringify({ jsonrpc: '2.0', id, result }));
    }),
  );
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}/#token=test`;
}

test('StS connection uses the core service binding and keeps one stateful facade across discovery and references', async (t) => {
  const url = await serviceServer(t);
  const game = await connect(url, {
    WebSocket,
    services: {
      Other: { version: '1', requires: [], bind: (remote) => ({ remote, custom: true }) },
    },
  });
  t.after(() => game.close());
  assert.ok(game instanceof Sts2);
  assert.equal(game.client.services.sts2, game);
  assert.equal(await game.client.request('test.reference'), game);
  assert.equal(game.client.services.Other.custom, true);
  assert.equal((await game.state()).screen, 'NCardRewardSelectionScreen');
  await assert.rejects(game.screenshot(), /Screen capture unavailable/);
  const echoed = await game.client.request('test.echo', { target: game });
  assert.equal(echoed.target, game);
  const independent = await connect(url, { WebSocket });
  t.after(() => independent.close());
  assert.notEqual(independent, game);
  assert.equal(independent.client.services.sts2, independent);
});

test('StS connection retains core developer bindings alongside semantic and custom bindings', async (t) => {
  const game = await connect(await serviceServer(t, { developer: true }), {
    WebSocket,
    services: {
      Other: { version: '1', requires: [], bind: (remote) => ({ remote, custom: true }) },
    },
  });
  t.after(() => game.close());
  const recorder = game.client.recorder;
  assert.equal(recorder.client, game.client);
  assert.equal(game.client.services.Other.custom, true);
  assert.equal(game.client.services.sts2, game);
  assert.deepEqual(await recorder.read({ offset: 2 }), {
    id: 'recorder',
    operation: 'read',
    params: { offset: 2 },
  });
  assert.deepEqual(await game.screenshot(), { width: 1, height: 1, image: Buffer.from([1, 2, 3]) });
});

test('the StS binding is optional on a generic connection', async (t) => {
  const client = await connectStagehand(await serviceServer(t), { WebSocket, services: { sts2 } });
  t.after(() => client.close());
  assert.ok(client.services.sts2 instanceof Sts2);
  assert.equal(client.service('Sts2'), client.services.sts2.endpoint);
  const absent = await connectStagehand(await serviceServer(t, { missing: true }), {
    WebSocket,
    services: { sts2 },
  });
  t.after(() => absent.close());
  assert.equal(absent.services.sts2, undefined);
  assert.equal((await absent.listServices()).length, 1);
});

test('StS connection reports an outdated untyped host rather than returning a generic remote object', async (t) => {
  const url = await serviceServer(t, { kind: 'game' });
  await assert.rejects(connect(url, { WebSocket }), /Sts2.*incompatible/);
});

test('a mismatched Sts2 service remains discoverable without a playable binding', async (t) => {
  const url = await serviceServer(t, { version: '1' });
  const client = await connectStagehand(url, { WebSocket, services: { sts2 } });
  t.after(() => client.close());
  assert.ok(client.service('Sts2'));
  assert.equal(client.services.sts2, undefined);
  await assert.rejects(connect(url, { WebSocket }), /Sts2 v2.*found Sts2 v1/);
});

test('an StS2 host without request stays available only through generic discovery', async (t) => {
  const url = await serviceServer(t, { omit: 'request' });
  const generic = await connectStagehand(url, { WebSocket, services: { sts2 } });
  t.after(() => generic.close());
  assert.ok(generic.service('Sts2'));
  assert.equal(generic.services.sts2, undefined);
  await assert.rejects(connect(url, { WebSocket }), /Sts2.*incompatible/);
});
