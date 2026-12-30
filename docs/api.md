# Slay the Spire 2

Stagehand lets you play or watch a single-player run from JavaScript.
You can read your hand, check enemy intents and play a card by name
without figuring out where to click.

## Connect

Use the [JavaScript client](./client.mjs) served by the running game.
Replace the example address with the full URL from **Settings → Stagehand →
Connection URL → Copy**, including any `#token=…`.

```js
const { connect } = await import('./client.mjs');
const game = await connect('http://localhost:27120');
```

Keep this connection open. To see where you are without advancing the game:

```js
const view = game.present(await game.state());
console.log(view.kind, view.ready);
console.table(view.choices, ['label', 'enabled']);
```

`state()` takes one snapshot. `present()` formats it even during a transition.
If someone else is playing, [watch their run](#watch-a-run)
to get updates without taking any actions.

## Start playing

At the main menu, resume a save with `await game.continueRun()` or start
a new run:

```js
const run = await game.startRun({ character: 'IRONCLAD' });
let decision = run.decision;
console.log(game.present(decision));
```

Each move returns a result. Its `decision` tells you what the game is
asking you to do next. If you joined a run in progress, start here instead:

```js
let decision = await game.ready();
console.log(game.present(decision));
```

`ready()` waits until you can act. Like `decision()` and `brief()`, it can
advance forced screens, like opening a mandatory chest. `present()` just
formats what you already have, grouping identical cards and summarizing
incoming attacks. It lists every owned relic by name. Use
`game.present(decision, { inventory: true })` for descriptions and effects.

## Play a card

When `decision.kind` is `'combat'`, look at your hand and the enemies:

```js
const { hand, enemies, incoming } = decision.combat;
console.table(hand, ['name', 'cost', 'canPlay', 'reason']);
console.table(enemies, ['name', 'hp', 'block']);
```

`incoming.totalDamage` is the attack preview **before block**. If it's
`null`, some damage is unknown. `incoming.knownDamage` is the part you can see.

Suppose you have a playable Strike and want to hit the first enemy:

```js
const hit = await game.play('Strike', enemies[0]);
console.log(game.present(hit));
decision = hit.decision;
```

`present()` groups identical cards in the current hand. Use
`game.play(group, enemy)` for the first copy or
`game.play({ ref: group.refs[1] }, enemy)` for the second.

**Check the new decision before playing another card.** If Strike killed
the last enemy, you might already be choosing a reward.

Names work when the choice is unambiguous. If two Strikes have different
costs, pass the card you want from `hand` instead of its name. Use the
enemy object, not its index. For a targeted card, `card.legalTargets`
lists the enemy or ally references you can match against `target.ref`.
Get fresh objects after a fight or reconnect.

## What else can I do?

| Situation          | Methods on `game`                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| Combat             | `play('Defend')`, `usePotion(potion, target)`, `endTurn()`                                        |
| Deck               | `deck({ upgrades: true })` previews upgrades. `piles()` shows what's left to draw, not the order. |
| Event or rest site | Pick an enabled option from `decision.choices` and call `choose(choice)`.                         |
| Crystal Sphere     | Print `game.present(decision).crystalSphere.grid`. Aim `divineCell({ x, y })` at a `?`.           |
| Map                | Pick a room from `decision.nextRooms` and call `travel(room)`.                                    |
| Rewards            | `collectLoot()` takes gold and opens the ordinary card reward without picking a card.             |
| Card offer         | `inspectCard(offer, { upgrades: true })` previews it. `pickCard(offer)` takes it.                 |
| Treasure           | `takeRelic(offer)` or `declineRelic()` when allowed.                                              |
| Shop               | `buy(offer)` or `removeCard(card)`. Check for new offers after a purchase.                        |
| Game over          | `finishResults()` advances the results screen. Check for unlocks.                                 |

## Crystal Sphere

Read **x** across the top and **y** down the left, starting at zero.
`setDivinationTool('big')` selects a centered 3×3 clipped at the edges.
`'small'` reveals just the center. Switching is free. Each reveal costs one
charge, even if some neighbors are already open.

The legend identifies visible fragments. Only fully uncovered items appear in
`revealedItems`. For structured data, use `decision.crystalSphere.cells` and
`rules.itemSizes`. Pass an enabled cell's `detail` to `game.divineCell()`.

## When a move needs another choice

Even ending your turn can make you choose a card during the enemy turn.

```js
const turn = await game.endTurn();
console.log(game.present(turn));
```

If `turn.status` is `'choice_required'`, read the prompt and choices in
`turn.decision`. Suppose it asks for one card and you want the first
eligible one:

```js
const cards = turn.decision.choices.filter(
  (c) => c.kind === 'select_card' && c.enabled && !c.selected,
);
await game.selectCards([cards[0]]);
const next = await game.waitForAction(turn.action);
console.log(game.present(next));
```

`selectCards()` confirms the selection when needed. If `next.status` is
still `'choice_required'`, read the new prompt. Keep waiting on the original
`turn.action` after each choice. Calling `endTurn()` again would start a new move.

## If a move stops halfway

`playCards`, `buy` and `claimRewards` can stop partway through a list.
Check `results` for what happened and `remaining` for what wasn't submitted.
If the call throws, look for `error.results` and `error.remaining`.
Card names must match at each step. If an earlier play upgraded a card,
check the current hand for its new name.
Resolve any new choice before deciding whether to continue.

**A timeout doesn't undo a move.** Don't resend the whole list. On the
same connection, check the last submission without repeating it:

```js
const progress = await game.recover();
console.log(progress.status, progress.results, progress.remaining);
```

If the acceptance reply was lost, `recover()` throws with
`error.reason === 'submission_unknown'`. Read `await game.state()` before
acting again. Do the same if the result has expired. On a fresh connection,
`recover()` can show another player's latest operation.

After an error stops the queue, `await game.resumeQueue()` lets you make
new moves once nothing is running. It doesn't replay the old ones.

## Watch a run

```js
for await (const frame of game.spectate()) {
  console.log(frame.view);
}
```

You'll see the latest settled position and updates as the player makes
decisions. A slow reader can miss intermediate positions.
For a single update, use `await game.spectateOnce({ timeoutMs: 15000 })`
instead. It returns `null` if no position is available before the timeout.

`game.close()` disconnects without quitting. `game.abandonRun()` ends the run.

## Editor support

Save the [game types](./client.d.mts) and [Stagehand types](./stagehand.d.mts)
beside `client.mjs` for completions and method details. Import only `client.mjs`.

For screenshots, menu input and inspection, open the Stagehand guide at
`/api.md` on the running game. Use `const client = game.client` with its examples.
