import type {
  Binding,
  ConnectOptions,
  Observer,
  RemoteService,
  StagehandClient,
} from 'godot-stagehand';
export * from 'godot-stagehand';

export const sts2: Binding<Sts2>;
export function connect(address?: string | URL, options?: ConnectOptions): Promise<Sts2>;

export interface Sts2 extends Observer<{
  boundary: 'settled_position' | 'choice_required';
  view: Presentation;
}> {}

export class Sts2 {
  constructor(client: StagehandClient, endpoint: RemoteService);
  readonly client: StagehandClient;
  readonly endpoint: RemoteService;
  close(): void;
  info(): Promise<GameInfo>;
  /** Read without advancing any presentation screens. */
  state(): Promise<State>;
  waitFor(
    predicate: (state: State) => boolean | Promise<boolean>,
    options?: WaitOptions,
  ): Promise<State>;
  /** May advance forced presentation. Use state() or spectate() to watch. */
  decision(options?: WaitOptions & { wait?: boolean }): Promise<Decision>;
  ready(options?: WaitOptions): Promise<Decision>;
  brief(options?: WaitOptions & { wait?: boolean }): Promise<Presentation>;
  present: typeof present;
  screenshot(): Promise<{ image: Uint8Array; width: number; height: number; mime: string }>;
  deck(options?: { upgrades?: boolean }): Promise<Card[]>;
  inspectCard(card: string | Ref, options?: { upgrades?: boolean }): Promise<Card>;
  piles(): Promise<{ draw: { order: 'unknown'; cards: Card[] }; discard: Card[]; exhaust: Card[] }>;
  setHumanDelay(milliseconds?: number): void;
  setDialogueAutoskip(enabled?: boolean): void;

  /**
   * Use current objects when a name is ambiguous. `present()` groups identical cards
   * in the current hand. Pass `group` for the first copy or `{ ref: group.refs[1] }`
   * for the second. Inspect the next decision before acting again.
   */
  play(card: CardInput, target?: Target, options?: WaitOptions): Promise<ActionOutcome>;
  playCards(
    plays: readonly PlayItem[],
    options?: WaitOptions & { endTurn?: boolean },
  ): Promise<Outcome<PlayItem>>;
  /** Resolve an intervening choice, then waitForAction(result.action) without resubmitting. */
  endTurn(options?: WaitOptions): Promise<ActionOutcome>;
  usePotion(
    potion: PotionInput,
    target?: Target | PotionTarget,
    options?: WaitOptions,
  ): Promise<ActionOutcome>;
  discardPotion(potion: PotionInput, options?: WaitOptions): Promise<ActionOutcome>;
  throwPotionAtShopkeeper(potion: PotionInput, options?: WaitOptions): Promise<ActionOutcome>;
  choose(choice: PickByName, options?: WaitOptions): Promise<Outcome>;
  pickCard(card: PickByName, options?: WaitOptions): Promise<Outcome>;
  pickBundle(bundle: PickByName, options?: WaitOptions & { confirm?: boolean }): Promise<Outcome>;
  selectCards(
    cards: Selection,
    options?: WaitOptions & { confirm?: boolean },
  ): Promise<Outcome<PickByName>>;
  confirmSelection(options?: WaitOptions): Promise<Outcome>;
  cancelSelection(options?: WaitOptions): Promise<Outcome>;
  upgradeCard(card: PickByName, options?: WaitOptions): Promise<Outcome>;
  removeCard(card: PickByName, options?: WaitOptions): Promise<Outcome>;
  travel(room: MapPoint, options?: WaitOptions): Promise<Outcome>;
  proceed(options?: WaitOptions): Promise<Outcome>;

  buy(items: Selection, options?: WaitOptions): Promise<Outcome<PickByName>>;
  openShop(options?: WaitOptions): Promise<Outcome>;
  leaveShop(options?: WaitOptions): Promise<Outcome>;
  collectLoot(params?: LootOptions, options?: WaitOptions): Promise<Outcome<RawChoice>>;
  claimRewards(items: Selection, options?: WaitOptions): Promise<Outcome<PickByName>>;
  claimGold(options?: WaitOptions): Promise<Outcome>;
  openCardReward(options?: WaitOptions): Promise<Outcome>;
  takeRelic(offer: PickByName, options?: WaitOptions): Promise<Outcome>;
  declineRelic(options?: WaitOptions): Promise<Outcome>;
  /** Switch for free. Small covers one cell, big a centered 3×3 clipped at the board edges. */
  setDivinationTool(tool: 'big' | 'small', options?: WaitOptions): Promise<Outcome>;
  /** Spend one charge at an enabled covered cell. Pass its detail from decision.crystalSphere.cells. */
  divineCell(cell: { x: number; y: number }, options?: WaitOptions): Promise<ActionOutcome>;

  startRun(options?: WaitOptions & { character?: string }): Promise<Outcome>;
  continueRun(options?: WaitOptions): Promise<Outcome>;
  finishResults(options?: WaitOptions): Promise<Outcome>;
  revealEpoch(epoch: PickByName, options?: WaitOptions): Promise<Outcome>;
  inspectEpoch(epoch: PickByName, options?: WaitOptions): Promise<Outcome>;
  closeEpoch(options?: WaitOptions): Promise<Outcome>;
  /** Wait for this panel to leave. The next decision can be another queued unlock. */
  confirmUnlock(options?: WaitOptions): Promise<Outcome>;
  returnToMenu(options?: WaitOptions): Promise<Outcome>;
  /** Destructive. Abandons the current single-player run. */
  abandonRun(options?: WaitOptions): Promise<ActionOutcome>;

  /** Without an ID this reads the latest shared operation, possibly another client’s. */
  operation(id?: string): Promise<Receipt>;
  waitForAction(action: string, options?: WaitOptions): Promise<ActionOutcome>;
  /**
   * Observe the last submission without replay. Rejects with reason 'submission_unknown'
   * if the acceptance reply was lost. A fresh connection sees the latest shared operation.
   */
  recover(options?: WaitOptions): Promise<Step & { decision?: Decision }>;
  resumeQueue(): Promise<State>;
}

type Data = Record<string, unknown>;
type Ref = { ref: string };
/** Supply an exact name or a current reference when names collide. */
type PickByName = string | Ref;
// A caller may keep just { ref }. Whole observations must match the requested kind.
type BareRef = Ref & { name?: never; label?: never };
type CardInput = string | BareRef | Card | CompactCard;
type PotionInput = string | BareRef | Potion;
type Target = string | BareRef | Creature;
type PotionTarget = Ref & { name: string; kind: 'shopkeeper' };
type Selection = PickByName | readonly PickByName[];
type Cost = number | 'X';

export interface WaitOptions {
  signal?: AbortSignal;
  /** Local deadline. An accepted action can still complete after timeout. */
  timeoutMs?: number;
}

export interface Play {
  card: CardInput;
  target?: Target;
  select?: Selection;
}

export type PlayItem = Play | CardInput;

export interface LootOptions {
  gold?: boolean;
  potions?: boolean | readonly PickByName[];
  relics?: readonly PickByName[];
  openCardReward?: boolean;
}

interface CardValue {
  nativeType: string;
  base: number;
  enchanted: number;
  preview: number;
  unit: string | null;
  power: string | null;
  meaning: Data | null;
}

export interface CardDetails {
  id: string;
  name: string;
  description: string;
  cost: Cost;
  starCost?: Cost | null;
  type: string;
  target: string;
  upgraded: boolean;
  replay: number;
  costScope: 'current_card';
  valueContext: {
    source: 'cached_native_model';
    descriptionPile: string;
    modelPile: string | null;
    upgradePreview: string;
    globalHooksEligible: boolean;
    target: 'not_recorded';
    prospectiveDamage: false;
  };
  canUpgrade: boolean;
  canRemove: boolean;
  mechanics?: string[];
  effects?: (string | Data)[];
  values: Record<string, CardValue>;
  enchantment?: Data | null;
  affliction?: Data | null;
}

/** An observed card. An upgrade preview has no playable reference. */
export interface Card extends CardDetails, Ref {
  deckRef?: string | null;
  canPlay: boolean | null;
  reason: string | null;
  legalTargets: string[] | null;
  upgrade: CardDetails | null;
}

export interface Potion extends Ref {
  name: string;
  description: string;
  usable: boolean;
  target: string;
  targets: PotionTarget[];
}

interface Power {
  name: string;
  amount: number;
  description: string;
}

interface Relic {
  id: string | null;
  name: string;
  counter: number | null;
  stacks: number | null;
  status: string | null;
  usedUp: boolean | null;
}

export interface Player {
  ref: string | null;
  facing: 'Left' | 'Right' | null;
  name: string;
  hp: number;
  maxHp: number;
  block: number;
  energy: number | null;
  maxEnergy: number | null;
  stars: number | null;
  gold: number;
  statuses: Power[];
  potions: Potion[];
  /** Potion capacity. Subtract potions.length for the number of empty slots. */
  maxPotions: number;
  relics: (Relic & { description: string; mechanics: string[]; effects: Data[] })[];
}

export interface Creature extends Ref {
  name: string;
  hp: number;
  maxHp: number;
  block: number;
  statuses: Power[];
}

export interface Enemy extends Creature {
  relativePosition: { side: 'Left' | 'Right' | null; behind: boolean | null } | null;
  intents: {
    label: string;
    damageScope: 'native_local_player_preview' | null;
    type: string;
    title: string;
    description: string;
    isAttack: boolean;
    damagePerHit: number | null;
    hits: number | null;
    totalDamage: number | null;
  }[];
}

type Companion = Creature & { alive: boolean };

export interface Combat extends Ref {
  ready: boolean;
  round: number;
  /** Local player turn. An extra turn advances this without advancing the round. */
  turn: number;
  side: string;
  phase: string | null;
  hand: Card[];
  enemies: Enemy[];
  allies: Companion[];
  pets: Companion[];
  orbOrder: 'evoke_next_first';
  ongoing: true;
  inactiveEnemies: (Ref & { name: string; hp: number; alive: false; statuses: Power[] })[];
  orbs: {
    name: string;
    description: string;
    queuePosition: number;
    evokeNext: boolean;
    passive: number;
    evoke: number;
  }[];
  orbSlots: number;
  noLivingEnemies: boolean;
  drawCount: number;
  discardCount: number;
  exhaustCount: number;
}

interface Incoming {
  scope: 'native_local_player_intent_preview';
  note: string;
  knownDamage: number;
  /** Null while any attack is unknown or an intent is hidden. */
  totalDamage: number | null;
  unknownAttacks: number;
  hiddenIntents: number;
}

export interface MapPoint extends Ref {
  boss: { id: string; name: string } | null;
  col: number;
  row: number;
  type: string;
  state: string;
  leadsTo: { col: number; row: number }[];
}

interface ButtonChoice extends Ref {
  label: string;
  enabled: boolean;
  /** A skipped reward can still be enabled and reopened. */
  skipped?: boolean;
  cardRef?: string | null;
  offerRef?: string | null;
  selected?: boolean | null;
  blockedReason?: string | null;
  blockedBy?: 'potion_inventory_full' | null;
}

export interface RawChoice extends ButtonChoice {
  type: string;
  detail: Data | null;
  rect?: number[];
}

export type ChoiceKind =
  | 'buy_card'
  | 'buy_relic'
  | 'buy_potion'
  | 'remove_card'
  | 'event_option'
  | 'advance_dialogue'
  | 'rest_option'
  | 'reward'
  | 'relic_reward'
  | 'potion_reward'
  | 'gold_reward'
  | 'card_reward'
  | 'special_card_reward'
  | 'select_card'
  | 'deselect_card'
  | 'select_bundle'
  | 'select_relic'
  | 'take_relic'
  | 'confirm_unlock'
  | 'reveal_epoch'
  | 'inspect_epoch'
  | 'locked_epoch'
  | 'epoch'
  | 'divine_cell'
  | 'ui';

type Footprint = [width: number, height: number];

type Cell = {
  x: number;
  y: number;
  hidden: boolean;
  highlighted: boolean;
  /** Visible fragment kind. Only revealedItems establishes completion. */
  revealedItem: string | null;
};

export type Choice = Omit<RawChoice, 'rect' | 'detail'> &
  (
    | { kind: 'divine_cell'; detail: Cell }
    | { kind: 'select_bundle'; detail: { cards: Card[] } }
    | { kind: Exclude<ChoiceKind, 'divine_cell' | 'select_bundle'>; detail: Data | null }
  ) & {
    description?: string;
    price?: number | null;
    cost?: Cost | null;
    starCost?: Cost | null;
    replay?: number | null;
    target?: string;
    upgraded?: boolean;
  };

/** Passive observation, including the native screen and pending work. */
export interface State {
  ready: boolean;
  screen: string;
  act: number | null;
  floor: number | null;
  totalFloor: number | null;
  room: string | null;
  player: Player | null;
  combat: Combat | null;
  choices: RawChoice[];
  text: string[];
  map: MapPoint[] | null;
  selection: {
    prompt: string;
    min: number;
    max: number;
    confirm: boolean;
    canCancel: boolean;
    selected: Card[] | null;
  } | null;
  shop: { open: boolean; canBrowse: boolean; kind: 'ordinary' | 'fake' } | null;
  pending: {
    action: string;
    kind: 'play' | 'endTurn' | 'potion' | 'discardPotion' | 'abandonRun' | 'buy' | 'divineCell';
    purpose: 'card_removal' | null;
    status: 'accepted' | 'running' | ActionStatus;
    error: string | null;
  } | null;
  operation: (Operation & { atChoiceStop: boolean }) | null;
  result: RunResult | null;
  preview: Card[] | null;
  ascension: number | null;
  navigation: {
    atMainMenu: boolean;
    canReturnToMenu: boolean;
    pendingEpochReveals: number;
    menuDepth: number | null;
  } | null;
  epoch: { title: string; description: string; unlocks: string } | null;
  unlock: {
    text: string[];
    cards: Card[];
    relics: Relic[];
    potions: { name: string; description: string }[];
    character: { name: string; id: string } | null;
  } | null;
  timeline: { busy: boolean; backEnabled: boolean; canReturnToMenu: boolean } | null;
  crystalSphere: {
    rules: {
      tools: { small: Footprint; big: Footprint };
      center: 'enabled_covered_cell';
      edges: 'clip';
      revealCost: number;
      switchCost: number;
      /** Possible sizes by revealedItem kind, independent of this board's placements. */
      itemSizes: Partial<Record<string, Footprint[]>>;
    };
    remaining: number;
    tool: string | null;
    finished: boolean;
    /** Fully uncovered items only. */
    revealedItems:
      | {
          type: string;
          x: number | null;
          y: number | null;
          width: number | null;
          height: number | null;
        }[]
      | null;
  } | null;
  event: { title: string; description: string | null; finished: boolean } | null;
  dialogue: {
    source: 'ancient_dialogue' | 'speech_bubble';
    text: string[];
    canAdvance: boolean;
    lastLine: boolean | null;
    line: number | null;
    ref?: string | null;
  } | null;
}

export type DecisionKind =
  | 'combat'
  | 'card_selection'
  | 'card_preview'
  | 'bundle_selection'
  | 'rewards'
  | 'card_reward'
  | 'relic_selection'
  | 'treasure'
  | 'event'
  | 'map'
  | 'shop'
  | 'shop_entrance'
  | 'rest'
  | 'crystal_sphere'
  | 'game_over'
  | 'timeline'
  | 'tutorial'
  | 'epoch'
  | 'unlock'
  | 'menu'
  | 'choice';

type CombatView = Combat & { incoming: Incoming };

type Position<T> =
  { kind: 'combat'; combat: T } | { kind: Exclude<DecisionKind, 'combat'>; combat: T | null };

/** A selection can interrupt combat while the original action is still pending. */
export type Decision = Omit<State, 'combat' | 'choices' | 'timeline' | 'crystalSphere'> & {
  choices: Choice[];
  timeline?: NonNullable<State['timeline']> & { epochs: Choice[] };
  crystalSphere?: NonNullable<State['crystalSphere']> & {
    cells: Extract<Choice, { kind: 'divine_cell' }>[];
    tools: Choice[];
  };
  nextRooms?: MapPoint[];
  offers?: Choice[];
  canDecline?: boolean;
  automaticSteps?: string[];
  outcomeText?: string[];
} & Position<CombatView>;

export interface RunResult {
  win: boolean;
  score: number | null;
  stats: {
    floorsClimbed: number;
    goldGained: number;
    elitesKilled: number;
    bossesSlain: number;
    ascension: number;
  };
  phase:
    'outcome' | 'summary_animation' | 'earned_epochs' | 'summary' | 'leaderboard' | 'transition';
  earnedEpochCount: number;
  pendingEpochReveals: number;
  scoreUnlocksRemaining: number;
}

export interface GameInfo {
  available: boolean;
  version: string | null;
  commit: string | null;
  branch: string | null;
  date: string | null;
  mainAssemblyHash: string | null;
  mod: {
    version: string | null;
    developerMode?: boolean;
    resources: {
      apiDocs: string;
      gameDocs: string;
      jsEntrypoint: string;
      types: string;
      stagehandTypes: string;
    };
  } | null;
}

// A native action has its own ID. A service operation can stop before submitting one.
type ActionStatus = 'completed' | 'choice_required' | 'failed' | 'cancelled';
export type StepStatus = ActionStatus | 'ready' | 'observed_change' | 'unconfirmed';
type RequestItem = Play | PickByName;

interface Operation {
  operation: string;
  kind:
    | 'playCards'
    | 'selectCards'
    | 'buy'
    | 'claimRewards'
    | 'collectLoot'
    | 'choose'
    | 'settle'
    | 'travel'
    | 'openShop'
    | 'returnToMenu'
    | 'startRun';
  completionTimeoutMs: number;
  status: 'accepted' | 'running' | StepStatus;
}

export type Receipt = Operation &
  ({ status: 'accepted' | 'running'; outcome?: never } | { status: StepStatus; outcome: Step });

interface DeckChanges<T> {
  added: T[];
  removed: T[];
  changed: { before: T; after: T }[];
  replacement?: { before: T; after: T };
}

interface Blocker {
  kind: 'potion_inventory_full';
  choice: Choice;
}

export interface Step<T = RequestItem> {
  status: StepStatus;
  action?: string;
  operation?: string;
  selectedChoice?: Choice;
  blocker?: Blocker;
  results?: Step[];
  /** Steps not submitted. An uncertain attempted step is excluded. */
  remaining?: T[];
  endTurnPending?: boolean;
  turnEnded?: boolean;
  combatEnded?: boolean;
  selection?: Step<PickByName>;
  state?: State | null;
  stateScope?: 'last_observed';
  executionStatus?: StepStatus;
  automaticOutcome?: Step & { kind: string };
  automaticSteps?: string[];
  attempted?: Data;
  error?: string | null;
  warning?: string;
  runResult?: RunResult | null;
  outcomeText?: string[];
  deckChanges?: DeckChanges<Card>;
}

export interface Outcome<T = RequestItem> extends Step<T> {
  state: State;
  decision: Decision;
}

export interface ActionOutcome extends Outcome {
  action: string;
  status: ActionStatus;
}

export interface PresentationOptions {
  map?: boolean;
  /** Include full owned relic details, including descriptions and hover tips. */
  inventory?: boolean;
  diagnostics?: boolean;
}

/** Compact views omit zero replay and empty detail. Diagnostics can retain native nulls. */
export interface CompactCard extends Ref {
  id: string;
  name: string;
  description: string;
  cost: Cost | null;
  starCost?: Cost | null;
  type: string;
  target: string;
  upgraded: boolean;
  replay?: number | null;
  canPlay?: boolean | null;
  legalTargets?: string[] | null;
  reason?: string | null;
  deckRef?: string | null;
  canUpgrade?: boolean;
  canRemove?: boolean;
  mechanics?: string[];
  effects?: (string | Data)[];
  enchantment?: Data | null;
  affliction?: Data | null;
  values?: Record<
    string,
    CardValue | { value: number; unit?: string; base?: number; enchanted?: number }
  >;
}

type SelectionKind = 'select_card' | 'deselect_card';

export type CompactChoice = ButtonChoice & { price?: number | null; model?: Data | null } & (
    | { kind: SelectionKind; count: number; refs: string[] }
    | { kind: Exclude<ChoiceKind, SelectionKind>; count?: never; refs?: never }
  );

interface CompactStep {
  status: StepStatus;
  action?: string;
  selectedChoice?: CompactChoice;
  deckChanges?: DeckChanges<CompactCard>;
}

type CompactCombat = Omit<CombatView, 'ref' | 'hand'> & {
  hand: (CompactCard & { count: number; refs: string[] })[];
  handInChoices: string[];
};

export type Presentation = Position<CompactCombat> & {
  ready: boolean;
  status?: StepStatus;
  action?: string;
  stateScope?: 'last_observed';
  executionStatus?: StepStatus;
  remaining?: RequestItem[];
  blocker?: Blocker;
  outcomes?: CompactStep[];
  selectedChoice?: CompactChoice;
  deckChanges?: DeckChanges<CompactCard>;
  at: Pick<State, 'act' | 'floor' | 'totalFloor' | 'room'>;
  player:
    | (Omit<Player, 'ref' | 'relics'> & {
        /** Every owned relic in order. Absent if the source omitted inventory. */
        relics?: ({ name: string } & Partial<Player['relics'][number]>)[];
      })
    | null;
  choices: CompactChoice[];
  selection:
    | (Omit<NonNullable<State['selection']>, 'selected'> & {
        selected?: (Ref & { name: string })[];
      })
    | null;
  preview: CompactCard[] | null;
  nextRooms?: MapPoint[];
  /** Present with { map: true } when the map is visible. */
  map?: (Pick<MapPoint, 'ref' | 'type' | 'state' | 'boss'> & { at: string; to: string[] })[];
  event: State['event'];
  dialogue: State['dialogue'];
  shop: State['shop'];
  result: State['result'];
  navigation: State['navigation'];
  epoch: State['epoch'];
  unlock: (Omit<NonNullable<State['unlock']>, 'cards'> & { cards: CompactCard[] }) | null;
  timeline?: NonNullable<State['timeline']> & { history: { completed: number; locked: number } };
  crystalSphere?: NonNullable<State['crystalSphere']> & {
    /** ASCII board. Columns are x, rows are y, and ? marks legal centers. */
    grid: string;
    legend: Record<string, string>;
  };
  text?: string[];
  pending?: State['pending'];
  operation?: State['operation'];
  automaticSteps?: string[];
  outcomeText?: string[];
};

/** Format a snapshot, decision or outcome without reading or advancing the game. */
export function present(
  value: State | Decision | Outcome,
  options?: PresentationOptions,
): Presentation;
