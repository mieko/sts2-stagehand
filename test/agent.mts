import { connect, connectStagehand, sts2, present, type Decision } from './client.mjs';

const game = await connect();
const d: Decision = await game.decision();
if (d.kind === 'combat' && d.ready && d.combat.enemies.length) {
  const target = d.combat.enemies[0]!;
  const card = d.combat.hand.find((c) => c.canPlay && c.legalTargets?.includes(target.ref));
  if (card) {
    const result = await game.play(card, target);
    console.log(present(result), result.decision.kind);
    if (result.decision.kind === 'rewards') await game.collectLoot({ potions: true });
    // @ts-expect-error The next decision may have left combat.
    result.decision.combat.hand.length;
  }
}
if (d.nextRooms?.length) await game.travel(d.nextRooms[0]!);
const buttons = await game.client.scene?.query({
  class: 'Button',
  include: ['text', 'visibleInTree'],
});
const shown: boolean | undefined = buttons?.nodes[0]?.visibleInTree;
await game.client.input?.tap({ action: 'ui_accept' });
const frame = await game.spectateOnce({ timeoutMs: 500 });
if (frame) console.log(frame.view.combat?.hand[0]?.refs);
const session = await connectStagehand('http://localhost:27120', { services: { sts2 } });
await session.services.sts2?.endTurn();
// @ts-expect-error A target must have a real creature reference, not an index.
await game.play('Strike', 0);
const state = await game.state();
// @ts-expect-error A passive state is not a normalized decision.
state.kind;
console.log(game.present(state).kind, present(state).nextRooms);
const view = present(d, { map: true });
if (d.crystalSphere && view.crystalSphere) {
  console.log(view.crystalSphere.grid.split('\n'), view.crystalSphere.legend);
  for (const cell of d.crystalSphere.cells) {
    const kind = cell.detail.revealedItem;
    if (kind) console.log(d.crystalSphere.rules.itemSizes[kind]);
  }
  const target = d.crystalSphere.cells.find((cell) => cell.enabled);
  if (target) await game.divineCell(target.detail);
}
if (view.player) console.log(view.player.maxPotions - view.player.potions.length);
for (const relic of view.player?.relics ?? []) {
  console.log(relic.name, relic.counter?.toFixed(0));
  // @ts-expect-error A compact passive relic can have just its name.
  relic.description.toLowerCase();
}
console.log(present(d, { inventory: true }).player?.relics?.[0]?.description);
console.log(view.map?.[0].at, view.choices[0]?.price, view.combat?.drawCount);
// @ts-expect-error A zero replay count is omitted from compact cards.
view.combat?.hand[0].replay.toFixed(0);
console.log(view.combat?.hand[0]?.replay?.toFixed(0));
console.log(frame?.view.combat?.pets[0]?.hp, frame?.view.selection?.prompt);
if (d.combat) {
  const enemy = d.combat.enemies[0];
  const card = d.combat.hand[0];
  await game.play({ ref: card.ref }, enemy);
  await game.play('a modded name', { ref: enemy.ref });
  // @ts-expect-error Observed enemies aren't cards.
  await game.play(enemy);
  // @ts-expect-error A card isn't a target.
  await game.play(card, card);
  // @ts-expect-error A card isn't a potion.
  await game.usePotion(card);
  if (d.player) await game.usePotion(d.player.potions[0], enemy);
}
const turn = await game.endTurn();
if (turn.status === 'choice_required') await game.waitForAction(turn.action);
const loot = await game.collectLoot();
if (loot.status === 'choice_required') {
  // @ts-expect-error An inventory stop need not have a native action.
  await game.waitForAction(loot.action);
  if (loot.blocker?.kind === 'potion_inventory_full') console.log(loot.blocker.choice.label);
}
const batch = await game.playCards(['a modded name']);
for (const item of batch.remaining ?? []) {
  if (typeof item !== 'string' && 'card' in item) console.log(item.target);
}
for (const choice of d.choices) {
  if (choice.kind === 'divine_cell' && choice.enabled) await game.divineCell(choice.detail);
  if (choice.kind === 'select_bundle') console.log(choice.detail.cards[0].name);
  // @ts-expect-error A decision kind isn't a choice kind.
  if (choice.kind === 'combat') console.log(choice.label);
}
if (frame?.view.kind === 'combat') console.log(frame.view.combat.turn, frame.view.combat.drawCount);
for (const choice of view.choices) {
  if (choice.kind === 'card_reward' && choice.enabled && !choice.skipped) console.log(choice.ref);
  if (choice.kind === 'select_card') console.log(choice.refs[0], choice.count);
}
const receipt = await game.operation();
if (receipt.status === 'unconfirmed') console.log(receipt.outcome.attempted);
console.log(loot.remaining?.[0]?.label);
session.close();
game.close();
