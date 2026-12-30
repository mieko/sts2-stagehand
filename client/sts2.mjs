import { defineGame, createSpectator } from 'godot-stagehand';
import { cardVariant, deckChanges } from './cards.mjs';
import { present } from './present.mjs';
import { decisionKind, choiceView, decisionView } from './decision.mjs';
import { isSettledObservation, observationKey, observationBoundary } from './spectator.mjs';
export * from 'godot-stagehand';
export { present } from './present.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
class DecisionTimeoutError extends Error {}
function cardByName(cards, name) {
  const wanted = name.toLowerCase();
  const title = (card) => card.name ?? card.label;
  const matches = cards.filter((card) => title(card).toLowerCase() === wanted);
  if (!matches.length) {
    const upgrade = cards.find((card) => title(card).toLowerCase() === wanted + '+');
    const hint = upgrade ? ` Found "${title(upgrade)}" instead.` : '';
    throw new Error(`Card "${name}" not found.${hint}`);
  }
  if (new Set(matches.map(cardVariant)).size > 1)
    throw new Error(`Card "${name}" has different variants. Pass a specific card object.`);

  return matches[0];
}

function creatureTarget(state, target) {
  if (typeof target !== 'string') {
    if (target && !target.ref) throw new TypeError('Pass a creature object or exact creature name');

    return target;
  }

  const creatures = [...(state.combat?.enemies ?? []), ...(state.combat?.allies ?? [])].filter(
    (e) => e.ref === target || e.name.toLowerCase() === target.toLowerCase(),
  );
  if (creatures.length !== 1)
    throw new Error('Target is missing or ambiguous; use a creature object');

  return creatures[0];
}

function serviceOutcome(outcome) {
  const result = { ...outcome };
  if (result.selectedChoice) result.selectedChoice = choiceView(result.selectedChoice);
  if (result.blocker?.choice)
    result.blocker = { ...result.blocker, choice: choiceView(result.blocker.choice) };
  if (result.results) result.results = result.results.map(serviceOutcome);
  if (result.selection) result.selection = serviceOutcome(result.selection);
  if (result.automaticOutcome) result.automaticOutcome = serviceOutcome(result.automaticOutcome);
  return result;
}

export const sts2 = {
  label: 'Sts2',
  contract: 'Sts2',
  version: '2',
  requires: ['request', 'operate', 'operation', 'inspect'],
  bind: (remote) => new Sts2(remote.client, remote),
};

export const connect = defineGame({
  address: 'http://localhost:27120',
  services: { sts2 },
  root: 'sts2',
});

export class Sts2 {
  #tail = Promise.resolve();
  #queueError;
  #humanDelayMs = 0;
  #autoSkipDialogue = false;
  #deckBeforeCombat;
  #lastSubmission;
  constructor(client, endpoint) {
    this.client = client;
    this.endpoint = endpoint;
    Object.assign(
      this,
      createSpectator(
        (match, options) => this.endpoint.waitFor(match, options),
        (state) =>
          isSettledObservation(state)
            ? {
                key: observationKey(state),
                boundary: observationBoundary(state),
                view: present(state),
              }
            : null,
      ),
    );
  }
  async state() {
    return (await this.endpoint.observe()).value;
  }
  async info() {
    return this.endpoint.invoke('inspect', { kind: 'game' });
  }
  async deck({ upgrades = false } = {}) {
    return (await this.endpoint.invoke('inspect', { kind: 'deck', upgrades })).cards;
  }
  async inspectCard(card, { upgrades = false } = {}) {
    const model = card?.detail?.item ?? card?.detail ?? card?.model ?? card;
    const ref = typeof card === 'string' ? card : (card?.cardRef ?? model?.ref);
    if (typeof ref !== 'string' || !ref)
      throw new TypeError('Pass an observed card or offer with a card reference');

    return this.endpoint.invoke('inspect', { kind: 'card', card: ref, upgrades });
  }
  async piles() {
    return this.endpoint.invoke('inspect', { kind: 'piles' });
  }
  async operation(operation) {
    const receipt = await this.endpoint.invoke('operation', { operation });
    return {
      ...receipt,
      ...(receipt.outcome && { outcome: serviceOutcome(receipt.outcome) }),
    };
  }

  // Passive recovery: await the submitted work, never resubmit its remaining tail.
  async recover(options) {
    options?.signal?.throwIfAborted();
    await this.#tail;
    const submission = this.#lastSubmission;
    if (submission?.missingReceipt) {
      const error = new Error(
        'No receipt for this move. Check the game state before acting again.',
      );
      error.reason = 'submission_unknown';
      throw error;
    }

    let outcome;
    if (submission?.action) outcome = await this.#waitAction(submission.action, options);
    else {
      // Only a fresh connection can fall back to the latest shared operation.
      const receipt = await this.operation(submission?.operation);
      this.#lastSubmission ??= { operation: receipt.operation };
      outcome = await this.#waitOperation(receipt, options);
    }
    return {
      ...outcome,
      decision: outcome.state ? decisionView(outcome.state) : undefined,
    };
  }
  async decision({ wait = false, ...options } = {}) {
    const state = wait ? await this.waitFor((s) => s.ready, options) : await this.state();
    if (!this.#queueError && state.ready)
      return (await this.#enqueue(async () => ({ status: 'ready', state: await this.state() })))
        .decision;

    return decisionView(state);
  }

  present(value, options) {
    return present(value, options);
  }
  async brief(options) {
    return present(await this.decision(options));
  }
  setHumanDelay(milliseconds = 0) {
    if (!Number.isInteger(milliseconds) || milliseconds < 0 || milliseconds > 5000)
      throw new RangeError('Human delay must be an integer in 0..5000 milliseconds');

    this.#humanDelayMs = milliseconds;
  }
  setDialogueAutoskip(enabled = false) {
    if (typeof enabled !== 'boolean') throw new TypeError('Dialogue autoskip must be boolean');

    this.#autoSkipDialogue = enabled;
  }
  async #pace() {
    if (this.#humanDelayMs) await pause(this.#humanDelayMs);
  }

  #enqueue(work, { trackDeck = false } = {}) {
    const result = this.#tail.then(async () => {
      if (this.#queueError)
        throw new Error('Action queue stopped: ' + this.#queueError.message, {
          cause: this.#queueError,
        });

      try {
        const beforeState = trackDeck ? await this.state() : null;
        const beforeDeck = beforeState?.player && !beforeState.combat ? await this.deck() : null;
        const outcome = await this.#settle(await work());
        if (beforeDeck && outcome.state?.combat) this.#deckBeforeCombat ??= beforeDeck;
        const baseline = this.#deckBeforeCombat ?? beforeDeck;
        if (baseline && outcome.state?.player && !outcome.state.combat) {
          try {
            outcome.deckChanges = deckChanges(baseline, await this.deck());
            this.#deckBeforeCombat = undefined;
          } catch (error) {
            error.outcome = outcome;
            throw error;
          }
        }
        if (outcome.state && !outcome.state.player) this.#deckBeforeCombat = undefined;
        if (['unconfirmed', 'failed', 'cancelled'].includes(outcome.status)) {
          const error = new Error(
            'Action did not finish successfully: ' +
              (outcome.warning ?? outcome.error ?? outcome.status),
          );
          error.outcome = outcome;
          error.results = outcome.results;
          error.remaining = outcome.remaining;
          throw error;
        }

        return {
          ...outcome,
          decision: outcome.state
            ? {
                ...decisionView(outcome.state),
                automaticSteps: outcome.automaticSteps,
                outcomeText: outcome.outcomeText,
              }
            : undefined,
        };
      } catch (error) {
        this.#queueError = error;
        throw error;
      }
    });
    this.#tail = result.catch(() => {});
    return result;
  }

  async resumeQueue() {
    await this.#tail;
    const state = await this.state();
    if (
      ['accepted', 'running'].includes(state.pending?.status) ||
      ['accepted', 'running'].includes(state.operation?.status)
    )
      throw new Error('The game action is still running; observe or wait for its outcome');

    this.#queueError = undefined;
    return state;
  }

  travel(point, options) {
    return this.#enqueue(() => this.#operate('travel', { room: point }, options));
  }

  async #operate(kind, params, options) {
    options?.signal?.throwIfAborted();
    this.#lastSubmission = { missingReceipt: true };
    const accepted = await this.endpoint.invoke('operate', {
      kind,
      ...params,
      humanDelayMs: this.#humanDelayMs,
      autoSkipDialogue: this.#autoSkipDialogue,
    });
    this.#lastSubmission = { operation: accepted.operation };
    return this.#waitOperation(accepted, options);
  }

  async #waitOperation(accepted, options) {
    try {
      let receipt = accepted;
      if (['accepted', 'running'].includes(accepted.status)) {
        receipt = await this.waitFor(
          (current) =>
            current.operation === accepted.operation &&
            !['accepted', 'running'].includes(current.status),
          {
            ...options,
            read: () => this.operation(accepted.operation),
            timeoutMs: options?.timeoutMs ?? accepted.completionTimeoutMs ?? 60_000,
          },
        );
      }
      return receipt.outcome;
    } catch (error) {
      error.operation = accepted.operation;
      throw error;
    }
  }

  async #settle(outcome) {
    if (
      !outcome.state ||
      outcome.operation ||
      ['unconfirmed', 'failed', 'cancelled'].includes(outcome.status)
    )
      return outcome;

    return this.#operate('settle', { outcome });
  }

  takeRelic(relic, options) {
    return this.#enqueue(async () => {
      const state = await this.state();
      const matches = state.choices.filter(
        (c) =>
          c.enabled &&
          (['NRelicBasicHolder', 'NTreasureRoomRelicHolder'].includes(c.type) ||
            (c.type === 'NRewardButton' && c.detail?.category === 'RelicReward')) &&
          (typeof relic === 'string'
            ? c.label.toLowerCase() === relic.toLowerCase()
            : c.ref === relic?.ref),
      );
      if (matches.length !== 1)
        throw new Error('Relic offer is missing or ambiguous; use an offer object');

      return this.#choose(matches[0], options);
    });
  }

  declineRelic(options) {
    return this.#enqueue(async () => {
      const state = await this.state();
      if (state.screen === 'NTreasureRoom') return this.#chooseType('NProceedButton', options);

      if (decisionKind(state) !== 'relic_selection') throw new Error('No relic offer is active');

      const skip = state.choices.find((c) => c.enabled && c.label === 'Skip');
      if (!skip) throw new Error('The game does not offer a decline action here');

      return this.#choose(skip, options);
    });
  }

  pickCard(card, options) {
    return this.#enqueue(() => this.#pickCard(card, options), { trackDeck: true });
  }

  pickBundle(bundle, { confirm = true, ...options } = {}) {
    return this.#enqueue(async () => {
      const state = await this.state();
      if (decisionKind(state) !== 'bundle_selection')
        throw new Error('No bundle selection is active');

      const matches = state.choices
        .filter((c) => c.type === 'NCardBundle' && c.enabled)
        .filter((c) => (typeof bundle === 'string' ? c.label === bundle : c.ref === bundle?.ref));
      if (matches.length !== 1)
        throw new Error('Bundle is missing or ambiguous; pass its choice object');

      let result = await this.#choose(matches[0], options);
      if (confirm && result.state.choices.some((c) => c.type === 'NConfirmButton' && c.enabled))
        result = await this.#chooseType('NConfirmButton', options);
      return result;
    });
  }

  setDivinationTool(tool, options) {
    return this.#enqueue(async () => {
      const state = await this.state();
      if (!state.crystalSphere) throw new Error('No Crystal Sphere decision is active');

      const button = state.choices.find(
        (c) => c.type === 'NDivinationButton' && c.enabled && c.detail?.tool === tool,
      );
      if (!button) throw new Error('That divination tool is unavailable');

      if (button.detail.active) return { status: 'completed', state };

      return this.#choose(button, options);
    });
  }

  divineCell({ x, y }, options) {
    return this.#enqueue(() => {
      if (![x, y].every((value) => Number.isInteger(value) && value >= 0 && value <= 2147483647))
        throw new TypeError('Cell coordinates must be nonnegative 32-bit integers');
      // BigInt uses the protocol's native-int encoding. Ordinary JSON numbers
      // become floats in Godot and fail the managed callback's GetInt32 parse.
      return this.#request('divineCell', { x: BigInt(x), y: BigInt(y) }, options);
    });
  }

  async #pickCard(card, options, { unselected = false } = {}) {
    const state = await this.state();
    const candidates = state.choices.filter(
      (c) =>
        c.enabled &&
        (!unselected || c.selected !== true) &&
        c.type.includes('CardHolder') &&
        !c.type.includes('Preview'),
    );
    const matches =
      typeof card === 'string'
        ? [cardByName(candidates, card)]
        : candidates.filter((c) => c.ref === card?.ref || c.cardRef === card?.ref);
    if (matches.length !== 1)
      throw new Error('Card choice is missing or ambiguous; pass its choice object');

    return this.#choose(matches[0], options);
  }

  selectCards(cards, options) {
    return this.#enqueue(() => this.#selectCards(cards, options), { trackDeck: true });
  }

  async #selectCards(cards, { confirm = true, ...options } = {}) {
    return this.#operate('selectCards', { cards, confirm }, options);
  }

  upgradeCard(card, options) {
    return this.#enqueue(
      async () => {
        let state = await this.state();
        if (state.screen === 'NRestSiteRoom') {
          const smith = state.choices.find(
            (c) => c.type === 'NRestSiteButton' && c.label === 'Smith' && c.enabled,
          );
          if (!smith) throw new Error('Smith is unavailable at this rest site');

          state = (await this.#choose(smith, options)).state;
        }
        if (state.screen !== 'NDeckUpgradeSelectScreen')
          throw new Error('No deck upgrade selection is active');

        let result = await this.#pickCard(card, options);
        if (decisionKind(result.state) === 'card_preview')
          result = await this.#chooseType('NConfirmButton', options);
        return result;
      },
      { trackDeck: true },
    );
  }

  removeCard(card, options) {
    return this.#enqueue(
      async () => {
        let state = await this.state();
        let purchase;
        if (
          state.screen === 'NDeckCardSelectScreen' &&
          state.pending?.kind === 'buy' &&
          state.pending.purpose === 'card_removal' &&
          state.pending.status === 'choice_required'
        ) {
          purchase = { action: state.pending.action, state };
        } else {
          if (decisionKind(state) !== 'shop')
            throw new Error(
              'removeCard needs a shop or its purchased removal grid; use selectCards/confirmSelection for the current choice',
            );

          const removal = state.choices.find((c) => c.type === 'NMerchantCardRemoval' && c.enabled);
          if (!removal) throw new Error('Card removal is unavailable or unaffordable');

          purchase = await this.#buy(removal, options);
          state = purchase.state;
          if (purchase.status !== 'choice_required' || decisionKind(state) !== 'card_selection')
            return purchase;
        }
        let result = await this.#pickCard(card, options);
        if (result.status !== 'observed_change') return result;

        if (decisionKind(result.state) === 'card_preview')
          result = await this.#chooseType('NConfirmButton', options);
        if (result.status !== 'observed_change') return result;

        return this.#waitAction(purchase.action, options);
      },
      { trackDeck: true },
    );
  }

  proceed(options) {
    return this.#enqueue(async () => {
      const state = await this.state();
      let matches = state.choices.filter(
        (c) =>
          c.enabled &&
          /^(proceed|continue|confirm|embark|leave|confirmbutton|previewconfirm)$/i.test(c.label),
      );
      if (!matches.length)
        matches = state.choices.filter((c) => c.enabled && c.type === 'NConfirmButton');
      if (matches.length !== 1)
        throw new Error('No single clear proceed/confirm choice; inspect decision().choices');

      return this.#choose(matches[0], options);
    });
  }

  confirmSelection(options) {
    return this.#enqueue(() => this.#chooseType('NConfirmButton', options), { trackDeck: true });
  }
  cancelSelection(options) {
    return this.#enqueue(() => this.#chooseType('NBackButton', options));
  }

  async #chooseType(type, options) {
    const state = await this.state();
    const matches = state.choices.filter((c) => c.enabled && c.type === type);
    if (matches.length !== 1)
      throw new Error(`No single enabled ${type} choice in the current decision`);

    return this.#choose(matches[0], options);
  }

  continueRun(options = {}) {
    return this.#enqueue(async () => {
      options = { timeoutMs: 30_000, ...options };
      await this.waitFor((state) => state.ready, options);
      return this.#chooseType('NMainMenuContinueButton', options);
    });
  }

  revealEpoch(epoch, options) {
    return this.#enqueue(() => this.#epoch(epoch, 'Obtained', options));
  }
  inspectEpoch(epoch, options) {
    return this.#enqueue(() => this.#epoch(epoch, 'Complete', options));
  }
  closeEpoch(options) {
    return this.#enqueue(async () => {
      if (decisionKind(await this.state()) !== 'epoch')
        throw new Error('No epoch detail screen is open');

      return this.#chooseType('NCloseButton', { timeoutMs: 30_000, ...options });
    });
  }
  confirmUnlock(options) {
    return this.#enqueue(async () => {
      if (decisionKind(await this.state()) !== 'unlock')
        throw new Error('No unlock confirmation screen is open');

      await this.waitFor(
        (s) => s.ready && s.choices.some((c) => c.type === 'NUnlockConfirmButton' && c.enabled),
        options,
      );
      return this.#chooseType('NUnlockConfirmButton', { timeoutMs: 30_000, ...options });
    });
  }

  async #epoch(epoch, requiredState, options) {
    const state = await this.state();
    const matches = state.choices
      .filter((c) => c.type === 'NEpochSlot' && c.enabled && c.detail?.state === requiredState)
      .filter((c) =>
        typeof epoch === 'string'
          ? [c.label, c.detail.id].some((v) => v?.toLowerCase() === epoch.toLowerCase())
          : c.ref === epoch?.ref,
      );
    if (matches.length !== 1)
      throw new Error(
        'Epoch is missing, ambiguous or not in the required state; inspect timeline.epochs',
      );

    return this.#choose(matches[0], { timeoutMs: 30_000, ...options });
  }

  returnToMenu(options) {
    return this.#enqueue(() => this.#operate('returnToMenu', {}, options));
  }

  finishResults(options) {
    return this.#enqueue(async () => {
      let state = await this.state();
      if (decisionKind(state) !== 'game_over') throw new Error('No run result screen is open');

      let runResult = state.result;
      const outcomeText = new Set(state.text),
        results = [];
      for (let step = 0; step < 2; step++) {
        state = await this.waitFor(
          (s) =>
            s.screen !== 'NGameOverScreen' ||
            s.choices.some(
              (c) =>
                c.enabled &&
                ['NGameOverContinueButton', 'NReturnToMainMenuButton'].includes(c.type),
            ),
          options,
        );
        if (state.screen !== 'NGameOverScreen') break;
        runResult = state.result ?? runResult;
        const button =
          state.choices.find((c) => c.enabled && c.type === 'NReturnToMainMenuButton') ??
          state.choices.find((c) => c.enabled && c.type === 'NGameOverContinueButton');
        for (const line of state.text ?? []) outcomeText.add(line);
        const result = await this.#choose(button, { timeoutMs: 30_000, ...options });
        results.push(result);
        state = result.state;
        runResult = state.result ?? runResult;
        if (result.status !== 'observed_change')
          return { ...result, results, runResult, outcomeText: [...outcomeText] };

        if (state.screen !== 'NGameOverScreen') break;
      }
      return {
        status: state.screen === 'NGameOverScreen' ? 'choice_required' : 'completed',
        state,
        results,
        runResult,
        outcomeText: [...outcomeText],
      };
    });
  }

  startRun({ character, ...options } = {}) {
    return this.#enqueue(() => this.#operate('startRun', { character }, options));
  }

  claimGold(options) {
    return this.#enqueue(async () => {
      let state = await this.state();
      const rewards = state.choices.filter(
        (c) => c.enabled && c.type === 'NRewardButton' && c.detail?.category === 'GoldReward',
      );
      const results = [];
      for (const reward of rewards) {
        const result = await this.#choose(reward, options);
        results.push(result);
        state = result.state;
        if (result.status !== 'observed_change') return { ...result, results };
      }
      return { status: 'completed', results, state };
    });
  }

  openCardReward(options) {
    return this.#enqueue(() => this.#openCardReward(options));
  }

  async #openCardReward(options) {
    const state = await this.state();
    if (decisionKind(state) === 'card_reward') return { status: 'ready', state };

    const reward = state.choices.find(
      (c) => c.enabled && c.type === 'NRewardButton' && c.detail?.category === 'CardReward',
    );
    if (!reward)
      throw new Error(
        'No ordinary card reward to open; choose a visible special_card_reward explicitly',
      );

    return this.#choose(reward, options);
  }

  openShop(options) {
    return this.#enqueue(() => this.#operate('openShop', {}, options));
  }

  leaveShop(options) {
    return this.#enqueue(async () => {
      let state = await this.state();
      if (decisionKind(state) === 'shop') {
        state = (await this.#chooseType('NBackButton', options)).state;
      }
      if (decisionKind(state) !== 'shop_entrance') throw new Error('Not at the shop entrance');

      return this.#chooseType('NProceedButton', options);
    });
  }
  close() {
    this.client.close();
  }
  async screenshot() {
    if (!this.client.screen) throw new Error('Screen capture unavailable');
    return this.client.screen.capture();
  }

  async waitFor(predicate, options) {
    try {
      return await this.endpoint.waitFor(predicate, options);
    } catch (error) {
      if (error.name !== 'TimeoutError' || options?.signal?.aborted) throw error;
      throw new DecisionTimeoutError(
        'Decision wait timed out; no game action was cancelled or retried',
        { cause: error },
      );
    }
  }

  ready(options) {
    return this.decision({ ...options, wait: true });
  }

  async waitForAction(action, options) {
    const outcome = await this.#waitAction(action, options);
    return { ...outcome, decision: decisionView(outcome.state) };
  }

  async #request(kind, params, options) {
    options?.signal?.throwIfAborted();
    await this.#pace();
    options?.signal?.throwIfAborted();
    this.#lastSubmission = { missingReceipt: true };
    const accepted = await this.endpoint.invoke('request', { kind, ...params });
    this.#lastSubmission = { action: accepted.action };
    try {
      return await this.#waitAction(accepted.action, options);
    } catch (error) {
      error.action = accepted.action;
      throw error;
    }
  }

  async #waitAction(action, { signal, timeoutMs = 60_000 } = {}) {
    let completed = false;
    const state = await this.waitFor(
      ({ pending, ready }) => {
        // Events only wake this wait. Each observation reads the host's single action slot.
        if (!pending) return false;

        if (pending.action !== action) {
          const error = new Error(
            `The result for action ${action} is no longer available. Check the current decision before acting again.`,
          );
          error.action = action;
          error.reason = 'action_result_unavailable';
          if (completed) error.actionStatus = 'completed';

          throw error;
        }

        if (pending.status === 'completed') completed = true;

        return (
          ['failed', 'cancelled'].includes(pending.status) ||
          (ready && !['accepted', 'running'].includes(pending.status))
        );
      },
      { signal, timeoutMs },
    );
    return { action, status: state.pending.status, error: state.pending.error, state };
  }

  play(card, target, options) {
    return this.#enqueue(() => this.#play(card, target, options));
  }

  async #play(card, target, options) {
    if (typeof card !== 'string' && !card?.ref)
      throw new TypeError('Pass a hand card object or exact card name');

    const state = await this.state();
    if (typeof card === 'string') card = cardByName(state.combat?.hand ?? [], card);
    target = creatureTarget(state, target);
    return this.#request('play', { card: card.ref, target: target?.ref }, options);
  }

  abandonRun(options) {
    return this.#enqueue(() => this.#request('abandonRun', {}, options));
  }

  endTurn(options) {
    return this.#enqueue(() => this.#request('endTurn', {}, options));
  }

  playCards(plays, { endTurn = false, ...options } = {}) {
    return this.#enqueue(() => this.#operate('playCards', { plays, endTurn }, options));
  }

  async #buy(item, options) {
    return this.#operate('buy', { items: [item] }, options);
  }

  buy(items, options) {
    return this.#enqueue(() =>
      this.#operate(
        'buy',
        {
          items: Array.isArray(items) ? items : [items],
        },
        options,
      ),
    );
  }

  claimRewards(items, options) {
    return this.#enqueue(() =>
      this.#operate(
        'claimRewards',
        {
          items: Array.isArray(items) ? items : [items],
        },
        options,
      ),
    );
  }

  collectLoot(params = {}, options) {
    return this.#enqueue(() => this.#operate('collectLoot', params, options));
  }

  usePotion(potion, target, options) {
    return this.#enqueue(() => this.#potion('potion', potion, target, options));
  }

  throwPotionAtShopkeeper(potion, options) {
    return this.#enqueue(async () => {
      const state = await this.state();
      const matches =
        state.player?.potions.filter((p) =>
          typeof potion === 'string'
            ? p.name.toLowerCase() === potion.toLowerCase()
            : p.ref === potion?.ref,
        ) ?? [];
      if (matches.length !== 1)
        throw new Error('Potion is missing or ambiguous; pass its current potion object');

      const target = matches[0].targets?.find((t) => t.kind === 'shopkeeper');
      if (!matches[0].usable || !target)
        throw new Error(
          'No shopkeeper target is available; this happens before entering the shop inventory',
        );

      return this.#potion('potion', matches[0], target, options);
    });
  }

  discardPotion(potion, options) {
    return this.#enqueue(() => this.#potion('discardPotion', potion, undefined, options));
  }

  async #potion(kind, potion, target, options) {
    const state = await this.state();
    if (typeof potion === 'string') {
      const matches =
        state.player?.potions.filter((p) => p.name.toLowerCase() === potion.toLowerCase()) ?? [];
      if (matches.length !== 1)
        throw new Error('Potion is missing or ambiguous; use its current potion object');

      potion = matches[0];
    }
    if (!potion?.ref) throw new TypeError('Pass a current potion object or exact potion name');

    target = creatureTarget(state, target);
    return this.#request(kind, { potion: potion.ref, target: target?.ref }, options);
  }

  choose(choice, options) {
    return this.#enqueue(() => this.#choose(choice, options), { trackDeck: true });
  }

  async #choose(choice, options) {
    return this.#operate('choose', { choice }, options);
  }
}
