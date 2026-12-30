// Compile as an agent outside the source checkout with only the public downloads.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { artifacts: { type: 'string' } } });
const dir = await mkdtemp(join(tmpdir(), 'sts2-agent-'));
try {
  const artifacts = values.artifacts ?? 'build/workshop';
  for (const file of ['client.mjs', 'client.d.mts', 'stagehand.d.mts'])
    await cp(join(artifacts, file), join(dir, file));
  const { present } = await import(pathToFileURL(join(dir, 'client.mjs')));
  const card = { ref: 'c', name: 'Example', cost: 1, replay: 0 };
  const view = present(
    {
      kind: 'combat',
      combat: { hand: [card], drawCount: 7 },
      choices: [{ kind: 'buy_card', ref: 'offer', price: 51 }],
      map: [{ col: 2, row: 1, leadsTo: [{ col: 3, row: 2 }] }],
    },
    { map: true },
  );
  assert.equal(Object.hasOwn(view.combat.hand[0], 'replay'), false);
  assert.equal(card.replay, 0);
  assert.equal(view.combat.drawCount, 7);
  assert.equal(view.choices[0].price, 51);
  assert.equal(view.map[0].at, '2,1');
  assert.deepEqual(view.map[0].to, ['3,2']);

  await cp('test/agent.mts', join(dir, 'agent.mts'));
  const workshop = (await readFile(join(artifacts, 'profile.txt'), 'utf8')).trim() === 'workshop';
  await writeFile(
    join(dir, 'profile.mjs'),
    `
import { connect } from './client.mjs';
const game = await connect();
${workshop ? '// @ts-expect-error Workshop omits Script.' : ''}
await game.client.script?.evaluate({source:'1'});
const button = await game.client.scene?.one({class:'Button'});
${workshop ? '// @ts-expect-error Workshop omits arbitrary calls.' : ''}
await button?.call?.('hide');
if (button) {
  await game.client.recorder?.inspect({object: button, property: 'text'});
  ${workshop ? '// @ts-expect-error Workshop omits method recording.' : ''}
  await game.client.recorder?.inspect({object: button, method: 'is_visible'});
}
const frame = await game.spectateOnce();
if (frame?.view.kind === 'combat') console.log(frame.view.combat.drawCount);
`,
  );
  execFileSync(
    'tsc',
    [
      '--noEmit',
      '--strict',
      '--allowJs',
      '--checkJs',
      '--target',
      'esnext',
      '--module',
      'esnext',
      'agent.mts',
      'profile.mjs',
    ],
    { cwd: dir, stdio: 'inherit' },
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
