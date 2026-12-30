using System.Reflection;
using System.Runtime.CompilerServices;
using MegaCrit.Sts2.Core.Models;
using MegaCrit.Sts2.Core.Models.Cards;
using MegaCrit.Sts2.Core.Nodes.Cards;
using MegaCrit.Sts2.Core.Nodes.Screens.CardSelection;
using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.Entities.Players;
using MegaCrit.Sts2.Core.Entities.Potions;
using MegaCrit.Sts2.Core.Events.Custom.CrystalSphereEvent;
using MegaCrit.Sts2.Core.Events.Custom.CrystalSphereEvent.CrystalSphereItems;
using MegaCrit.Sts2.Core.Localization.DynamicVars;
using MegaCrit.Sts2.Core.Models.Enchantments;
using MegaCrit.Sts2.Core.Runs;
using MegaCrit.Sts2.Core.ValueProps;
using Stagehand.Sts2;

// Managed shells exercise the real installed game types and production extraction
// without loading an engine, creating native nodes, or touching a game/save.
static object Shell(Type type) => RuntimeHelpers.GetUninitializedObject(type);
static void Set(object owner, string field, object value) => owner.GetType()
    .GetField(field, BindingFlags.Instance | BindingFlags.NonPublic)!.SetValue(owner, value);
var read = typeof(Sts2Host).GetMethod("EligibleCards", BindingFlags.Static | BindingFlags.NonPublic)!;
var eligible = Enumerable.Range(0, 31).Select(_ => (CardModel)Shell(typeof(Hotfix))).ToList();
var excluded = (CardModel)Shell(typeof(Hotfix));
var cases = 0;
foreach (var type in new[] { typeof(NCombatPileCardSelectScreen), typeof(NDeckCardSelectScreen),
    typeof(NDeckUpgradeSelectScreen), typeof(NDeckTransformSelectScreen) })
{
    var screen = Shell(type);
    var grid = Shell(typeof(NCardGrid));
    Set(screen, "_grid", grid);
    Set(screen, "_cards", Array.Empty<CardModel>());
    Set(grid, "_cards", eligible);
    // Materialized holders are intentionally absent. They cannot establish the
    // full eligible set, particularly for a target after the first 25 cards.
    Set(grid, "_cardRows", new List<List<MegaCrit.Sts2.Core.Nodes.Cards.Holders.NGridCardHolder>>());
    var actual = (CardModel[])read.Invoke(null, [screen])!;
    if (actual.Length != 31 || !ReferenceEquals(actual[30], eligible[30]))
        throw new Exception(type.Name + " omitted an eligible unmaterialized card");

    Set(screen, "_cards", new[] { excluded });
    Set(grid, "_cards", new List<CardModel> { eligible[30] });
    actual = (CardModel[])read.Invoke(null, [screen])!;
    if (actual.Length != 1 || !ReferenceEquals(actual[0], eligible[30]) || actual.Contains(excluded))
        throw new Exception(type.Name + " used a stale/unfiltered screen list");

    cases += 2;
}
Console.WriteLine($"Native selection ownership: {cases} cases passed (no engine/game launched)");

// Ambergris can deal another hand without the enemies taking a turn.
var endTurn = typeof(Sts2Host).GetMethod("EndTurnComplete", BindingFlags.Static | BindingFlags.NonPublic)!;
var combat = (MegaCrit.Sts2.Core.Combat.CombatState)Shell(typeof(MegaCrit.Sts2.Core.Combat.CombatState));
var player = (PlayerCombatState)Shell(typeof(PlayerCombatState));
combat.RoundNumber = 2;
player.IncrementTurnNumber();
player.IncrementTurnNumber();
var submittedTurn = player.TurnNumber;
bool Completed(bool ready) => (bool)endTurn.Invoke(null, [combat, player, submittedTurn, ready])!;
if (Completed(true))
    throw new Exception("The still-playable original hand cannot complete endTurn");

player.IncrementTurnNumber();
if (Completed(false) || !Completed(true))
    throw new Exception("An extra turn must complete when playable, even within the same round");

submittedTurn = player.TurnNumber;
combat.RoundNumber++;
if (Completed(true))
    throw new Exception("A round change alone cannot complete endTurn");

player.IncrementTurnNumber();
if (!Completed(true) || !(bool)endTurn.Invoke(null, [null, null, player.TurnNumber, false])!)
    throw new Exception("A new ordinary turn or combat exit must complete endTurn");

Console.WriteLine("Native endTurn: original hand, extra turn, readiness, ordinary turn and combat exit passed");

// A native choice can suspend BeforeHandDraw while the executor is busy and
// PlayerCombatState.Phase is Start. Its active screen is the interaction boundary.
var awaitsChoice = typeof(Sts2Host).GetMethod("IsCardSelection", BindingFlags.Static | BindingFlags.NonPublic)
    ?? throw new Exception("The host must recognize native card-choice boundaries");
foreach (var type in new[] { typeof(NCombatPileCardSelectScreen), typeof(NDeckCardSelectScreen),
    typeof(NDeckUpgradeSelectScreen), typeof(NDeckTransformSelectScreen), typeof(NChooseACardSelectionScreen) })
{
    if (!(bool)awaitsChoice.Invoke(null, [Shell(type)])!)
        throw new Exception(type.Name + " was not recognized as a native card choice");
}
if ((bool)awaitsChoice.Invoke(null, [null])! || (bool)awaitsChoice.Invoke(null, [Shell(typeof(NCardGrid))])!)
    throw new Exception("An absent overlay or bare grid is not a card-choice boundary");

Console.WriteLine("Native card-choice boundaries: five real screens recognized, absent/non-screen rejected");

foreach (var mode in Enum.GetValues<MegaCrit.Sts2.Core.Nodes.Combat.NPlayerHand.Mode>())
{
    var hand = Shell(typeof(MegaCrit.Sts2.Core.Nodes.Combat.NPlayerHand));
    Set(hand, "_currentMode", mode);
    var expected = mode is MegaCrit.Sts2.Core.Nodes.Combat.NPlayerHand.Mode.SimpleSelect
        or MegaCrit.Sts2.Core.Nodes.Combat.NPlayerHand.Mode.UpgradeSelect;
    if ((bool)awaitsChoice.Invoke(null, [hand])! != expected)
        throw new Exception($"Native hand-choice boundary was classified incorrectly: {mode}");
}
Console.WriteLine("Native hand selection: SimpleSelect/UpgradeSelect recognized, None/Play rejected");

// Continue sets up the run before the local player is available. Other menu
// buttons can still be enabled while the save loads.
var host = Shell(typeof(Sts2Host));
var interactionReady = typeof(Sts2Host).GetMethod("InteractionReady", BindingFlags.Instance | BindingFlags.NonPublic)!;
var menuRoot = Shell(typeof(MegaCrit.Sts2.Core.Nodes.NGame));
object[] menuChoices = [new { Enabled = false }, new { Enabled = true }];
bool MenuReady() => (bool)interactionReady.Invoke(host, [menuRoot, menuChoices, false])!;
if (!MenuReady())
    throw new Exception("An idle menu with enabled controls should be ready");

Set(RunManager.Instance, "<State>k__BackingField", Shell(typeof(RunState)));
if (MenuReady())
    throw new Exception("A disabled Continue button is not a new decision while loading a save");
Set(RunManager.Instance, "<State>k__BackingField", null!);
Console.WriteLine("Native Continue: idle menu ready, save loading before player setup blocked");

// Comparison IDs describe permanent-deck model identity, independently of the
// action references that reset at a combat boundary.
Set(host, "_deckRefs", new Dictionary<CardModel, string>(ReferenceEqualityComparer.Instance));
var deckRef = typeof(Sts2Host).GetMethod("DeckRef", BindingFlags.Instance | BindingFlags.NonPublic)!;
var first = (string)deckRef.Invoke(host, [eligible[0]])!;
var duplicate = (string)deckRef.Invoke(host, [eligible[1]])!;
if (first == duplicate || (string)deckRef.Invoke(host, [eligible[0]])! != first)
    throw new Exception("Permanent deck comparison identity merged or changed a card copy");

Console.WriteLine("Permanent deck comparison identity: distinct copies and stable reread passed");

static void Field(object owner, Type type, string name, object value) => type
    .GetField(name, BindingFlags.Instance | BindingFlags.NonPublic)!.SetValue(owner, value);
static void Mutable(AbstractModel model) => Field(model, typeof(AbstractModel), "<IsMutable>k__BackingField", true);

var original = (Radiate)Shell(typeof(Radiate));
Mutable(original);
Field(original, typeof(CardModel), "_keywords", new HashSet<CardKeyword>());
Field(original, typeof(CardModel), "_temporaryStarCosts", new List<TemporaryCardCost>());
Field(original, typeof(CardModel), "_canonicalInstance", original);
var vars = new DynamicVarSet([new DamageVar(3, ValueProp.Move)]);
vars.InitializeWithOwner(original);
Field(original, typeof(CardModel), "_dynamicVars", vars);
var owner = (Player)Shell(typeof(Player));
Set(owner, "_runState", NullRunState.Instance);
Set(owner, "_runPiles", Array.Empty<CardPile>());
Field(original, typeof(CardModel), "_owner", owner);
var enchantment = (Instinct)Shell(typeof(Instinct));
Mutable(enchantment);
Field(original, typeof(CardModel), "<Enchantment>k__BackingField", enchantment);
original.UpdateDynamicVarPreview(CardPreviewMode.Normal, null, original.DynamicVars);
if (original.DynamicVars.Damage.PreviewValue != 6) throw new Exception("Instinct fixture should show native base3 doubled6");
var projection = typeof(Sts2Host).Assembly.GetType("Stagehand.Sts2.ModelProjection")!;
var makePreview = projection.GetMethod("CreateUpgradePreview", BindingFlags.Static | BindingFlags.NonPublic)!;
var upgraded = (CardModel)makePreview.Invoke(null, [original])!;
if (upgraded.DynamicVars.Damage.BaseValue != 4 || upgraded.DynamicVars.Damage.PreviewValue != 8)
    throw new Exception("Native Radiate upgrade preview must include Instinct: base4 doubled8");

if (original.IsUpgraded || original.DynamicVars.Damage.BaseValue != 3 || original.DynamicVars.Damage.PreviewValue != 6
    || !ReferenceEquals(original.Enchantment, enchantment) || ReferenceEquals(upgraded.Enchantment, enchantment)
    || ReferenceEquals(upgraded.DynamicVars, original.DynamicVars))
    throw new Exception("Detached upgrade preview mutated or retained mutable source state");

Console.WriteLine("Native enchanted upgrade preview: 6→8, source card/enchantment untouched");

// A reward is not in the deck. Its native model still supports the same detached
// preview, including keyword-only upgrades that have no numeric value change.
var offered = (KnowThyPlace)Shell(typeof(KnowThyPlace));
Mutable(offered);
Field(offered, typeof(CardModel), "_keywords", new HashSet<CardKeyword> { CardKeyword.Exhaust });
Field(offered, typeof(CardModel), "_temporaryStarCosts", new List<TemporaryCardCost>());
Field(offered, typeof(CardModel), "_canonicalInstance", offered);
Field(offered, typeof(CardModel), "_owner", owner);
Field(offered, typeof(CardModel), "_energyCost", new CardEnergyCost(offered, 0, false));
var offeredVars = new DynamicVarSet([
    new PowerVar<MegaCrit.Sts2.Core.Models.Powers.WeakPower>(1m),
    new PowerVar<MegaCrit.Sts2.Core.Models.Powers.VulnerablePower>(1m) ]);
offeredVars.InitializeWithOwner(offered);
Field(offered, typeof(CardModel), "_dynamicVars", offeredVars);
var offerPreview = (CardModel)makePreview.Invoke(null, [offered])!;
if (!offerPreview.IsUpgraded || offerPreview.Keywords.Contains(CardKeyword.Exhaust)
    || offerPreview.DynamicVars.Weak.BaseValue != 1 || offerPreview.DynamicVars.Vulnerable.BaseValue != 1
    || offerPreview.EnergyCost.GetWithModifiers(CostModifiers.Local) != 0
    || offerPreview.UpgradePreviewType != CardUpgradePreviewType.Deck)
    throw new Exception("Unowned Know Thy Place preview must remove only Exhaust, at native deck-preview scope");

if (offered.IsUpgraded || !offered.Keywords.Contains(CardKeyword.Exhaust)
    || offered.DynamicVars.Weak.BaseValue != 1 || offered.DynamicVars.Vulnerable.BaseValue != 1
    || offered.EnergyCost.GetWithModifiers(CostModifiers.Local) != 0
    || ReferenceEquals(offered.DynamicVars, offerPreview.DynamicVars)
    || ReferenceEquals(offered.EnergyCost, offerPreview.EnergyCost) || offered.Pile != null)
    throw new Exception("Offered-card upgrade inspection mutated or attached the unowned source model");

Console.WriteLine("Native unowned Know Thy Place preview: Exhaust removed, costs/debuffs and source unchanged");

var numbers = projection.GetMethod("CardValues", BindingFlags.Static | BindingFlags.NonPublic)
    ?? throw new Exception("Card inspection must expose native structured values");
static System.Text.Json.JsonElement Project(MethodInfo method, params object[] args) =>
    System.Text.Json.JsonSerializer.SerializeToElement(method.Invoke(null, args), new System.Text.Json.JsonSerializerOptions
    {
        PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase
    });
CardModel NativeCard(Type type)
{
    var card = (CardModel)Shell(type);
    Mutable(card);
    Field(card, typeof(CardModel), "_keywords", new HashSet<CardKeyword>(card.CanonicalKeywords));
    Field(card, typeof(CardModel), "_temporaryStarCosts", new List<TemporaryCardCost>());
    Field(card, typeof(CardModel), "_canonicalInstance", card);
    Field(card, typeof(CardModel), "_owner", owner);
    var nativeVars = (IEnumerable<DynamicVar>)typeof(CardModel)
        .GetProperty("CanonicalVars", BindingFlags.Instance | BindingFlags.NonPublic)!.GetValue(card)!;
    var values = new DynamicVarSet(nativeVars);
    values.InitializeWithOwner(card);
    Field(card, typeof(CardModel), "_dynamicVars", values);
    return card;
}
var crush = NativeCard(typeof(CrushUnder));
var celestial = NativeCard(typeof(CelestialMight));
var crushValues = Project(numbers, crush);
var crushUpgrade = (CardModel)makePreview.Invoke(null, [crush])!;
var crushNextValues = Project(numbers, crushUpgrade);
if (crushValues.GetProperty("Damage").GetProperty("preview").GetDecimal() != 8
    || crushValues.GetProperty("StrengthLoss").GetProperty("preview").GetDecimal() != 1
    || crushNextValues.GetProperty("Damage").GetProperty("preview").GetDecimal() != 9
    || crushNextValues.GetProperty("StrengthLoss").GetProperty("preview").GetDecimal() != 2
    || crushValues.GetProperty("StrengthLoss").GetProperty("meaning").GetProperty("direction").GetString() != "loss"
    || crushValues.GetProperty("StrengthLoss").GetProperty("meaning").GetProperty("duration").GetString() != "affected_side_turn_end")
    throw new Exception("Crush Under must expose native damage and temporary Strength loss for current/upgrade models");

var celestialValues = Project(numbers, celestial);
var celestialUpgrade = (CardModel)makePreview.Invoke(null, [celestial])!;
if (celestialValues.GetProperty("Damage").GetProperty("preview").GetDecimal() != 6
    || celestialValues.GetProperty("Repeat").GetProperty("preview").GetDecimal() != 3
    || Project(numbers, celestialUpgrade).GetProperty("Repeat").GetProperty("preview").GetDecimal() != 4
    || celestialValues.GetProperty("Repeat").GetProperty("unit").GetString() != "hits")
    throw new Exception("Celestial Might must expose native per-hit damage and hit count independently");

original.DynamicVars.Damage.PreviewValue = 12;
var cached = Project(numbers, original).GetProperty("Damage");
if (cached.GetProperty("base").GetDecimal() != 3 || cached.GetProperty("enchanted").GetDecimal() != 6
    || cached.GetProperty("preview").GetDecimal() != 12 || original.DynamicVars.Damage.PreviewValue != 12)
    throw new Exception("Native cached previews and base/enchantment values must stay distinct and unchanged");

var valueContext = projection.GetMethod("CardValueContext", BindingFlags.Static | BindingFlags.NonPublic)!;
var context = Project(valueContext, original, PileType.None);
if (context.GetProperty("source").GetString() != "cached_native_model"
    || context.GetProperty("target").GetString() != "not_recorded"
    || context.GetProperty("prospectiveDamage").GetBoolean())
    throw new Exception("Numeric card previews must not masquerade as prospective target damage");

var weak = Project(numbers, offered).GetProperty("WeakPower");
if (weak.GetProperty("power").GetString() != "WeakPower" || weak.GetProperty("unit").GetString() != "stacks")
    throw new Exception("Native typed power values must retain their power identity");

var unknown = NativeCard(typeof(KnowThyPlace));
var templateVars = new DynamicVarSet([new DynamicVar("Unmapped", 2), new BoolVar("Flag", true), new StringVar("Text", "template")]);
templateVars.InitializeWithOwner(unknown);
Field(unknown, typeof(CardModel), "_dynamicVars", templateVars);
var unknownValues = Project(numbers, unknown);
if (unknownValues.GetProperty("Unmapped").GetProperty("unit").ValueKind != System.Text.Json.JsonValueKind.Null
    || unknownValues.GetProperty("Unmapped").GetProperty("preview").GetDecimal() != 2
    || unknownValues.TryGetProperty("Flag", out _) || unknownValues.TryGetProperty("Text", out _))
    throw new Exception("Unknown numeric units stay unknown; nonnumeric template data must not masquerade as zero effects");

Console.WriteLine("Native card values: current/upgrade damage, hit count, temporary Strength, cached context and source preservation passed");

var relativeSide = typeof(Sts2Host).GetMethod("SurroundedSide", BindingFlags.Static | BindingFlags.NonPublic)!;
foreach (var (facing, left, right, expectedSide, behind) in new[] {
    (MegaCrit.Sts2.Core.Models.Powers.SurroundedPower.Direction.Right, true, false, "Left", true),
    (MegaCrit.Sts2.Core.Models.Powers.SurroundedPower.Direction.Left, true, false, "Left", false),
    (MegaCrit.Sts2.Core.Models.Powers.SurroundedPower.Direction.Left, false, true, "Right", true),
    (MegaCrit.Sts2.Core.Models.Powers.SurroundedPower.Direction.Right, false, true, "Right", false) })
{
    var side = Project(relativeSide, facing, left, right);
    if (side.GetProperty("side").GetString() != expectedSide || side.GetProperty("behind").GetBoolean() != behind)
        throw new Exception("Surrounded relative side must match native directional power/facing semantics");
}
if (Project(relativeSide, null, true, false).ValueKind != System.Text.Json.JsonValueKind.Null
    || Project(relativeSide, MegaCrit.Sts2.Core.Models.Powers.SurroundedPower.Direction.Right, false, false)
        .GetProperty("behind").ValueKind != System.Text.Json.JsonValueKind.Null)
    throw new Exception("Absent Surrounded/side information must remain unknown");

Console.WriteLine("Native Surrounded facing: both directions/relative sides and unknown cases passed");

var freeCard = (NeutronAegis)Shell(typeof(NeutronAegis));
Mutable(freeCard);
Field(freeCard, typeof(CardModel), "_temporaryStarCosts", new List<TemporaryCardCost>());
Field(freeCard, typeof(CardModel), "_energyCost", new CardEnergyCost(freeCard, 1, false));
freeCard.SetToFreeThisTurn();
var costs = projection.GetMethod("Costs", BindingFlags.Static | BindingFlags.NonPublic)!;
var actualCosts = costs.Invoke(null, [freeCard, false])!;
if ((int)actualCosts.GetType().GetProperty("Energy")!.GetValue(actualCosts)! != 0
    || (int)actualCosts.GetType().GetProperty("Stars")!.GetValue(actualCosts)! != 0)
    throw new Exception("Native Power Potion free-play costs must waive both budgets");

Console.WriteLine("Native temporary free-play projection: energy0/stars0");

var blade = (SovereignBlade)Shell(typeof(SovereignBlade));
Mutable(blade);
Field(blade, typeof(CardModel), "_temporaryStarCosts", new List<TemporaryCardCost>());
Field(blade, typeof(CardModel), "_energyCost", new CardEnergyCost(blade, 2, false));
var printed = costs.Invoke(null, [blade, true])!;
if ((int)printed.GetType().GetProperty("Energy")!.GetValue(printed)! != 2
    || printed.GetType().GetProperty("Stars")!.GetValue(printed) != null
    || (string)printed.GetType().GetProperty("Scope")!.GetValue(printed)! != "printed_related_card")
    throw new Exception("Related card costs must be marked printed, without claiming playability");

blade.EnergyCost.UpgradeBy(-1);
printed = costs.Invoke(null, [blade, true])!;
if ((int)printed.GetType().GetProperty("Energy")!.GetValue(printed)! != 1)
    throw new Exception("Printed cost must retain native local upgrade changes");

Console.WriteLine("Related card costs: printed scope, absent stars and upgraded energy preserved");

var resultPhase = typeof(Sts2Host).GetMethod("ResultPhase", BindingFlags.Static | BindingFlags.NonPublic)
    ?? throw new Exception("Result phase must follow native control readiness, not container visibility");
foreach (var (animating, next, menu, board, earned, expected) in new[] {
    (false, true, false, false, 4, "outcome"),
    (true, false, false, false, 5, "summary_animation"),
    (false, false, true, false, 5, "earned_epochs"),
    (false, false, true, false, 0, "summary"),
    (false, false, false, true, 5, "leaderboard"),
    (false, false, false, false, 5, "transition") })
{
    if ((string)resultPhase.Invoke(null, [animating, next, menu, board, earned])! != expected)
        throw new Exception("Incorrect native result interaction phase: " + expected);
}
Console.WriteLine("Native ending phase: outcome, score animation, earned epochs, summary, leaderboard and transition passed");

foreach (var (type, method) in new[] {
    (typeof(MegaCrit.Sts2.Core.Nodes.GodotExtensions.NClickableControl), "ForceClick"),
    (typeof(MegaCrit.Sts2.Core.Nodes.Screens.CharacterSelect.NCharacterSelectButton), "Select") })
{
    var activate = type.GetMethod(method, BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
    if (activate == null || activate.GetParameters().Length != 0)
        throw new Exception($"Native service activation is unavailable: {type.Name}.{method}()");
}
Console.WriteLine("Native service UI activation: shared clickable handler and character selection method present");

var gameInfo = typeof(Sts2Host).GetMethod("GameInfo", BindingFlags.Static | BindingFlags.NonPublic)!;
var nativeRelease = new MegaCrit.Sts2.Core.Debug.ReleaseInfo
{
    Version = "v0.107.1",
    Commit = "59260271",
    Branch = "v0.107.1",
    Date = DateTime.Parse("2026-06-18T15:43:56-07:00"),
    MainAssemblyHash = -1718063421
};
var facts = gameInfo.Invoke(null, [nativeRelease])!;
if ((string)facts.GetType().GetProperty("Version")!.GetValue(facts)! != nativeRelease.Version
    || (string)facts.GetType().GetProperty("Commit")!.GetValue(facts)! != nativeRelease.Commit
    || (int)facts.GetType().GetProperty("MainAssemblyHash")!.GetValue(facts)! != nativeRelease.MainAssemblyHash)
    throw new Exception("Game release metadata must preserve the native installed-game facts");
var unavailable = gameInfo.Invoke(null, [null])!;
if ((bool)unavailable.GetType().GetProperty("Available")!.GetValue(unavailable)!
    || unavailable.GetType().GetProperty("Version")!.GetValue(unavailable) != null)
    throw new Exception("Absent game metadata must remain explicitly unavailable");
Console.WriteLine("Native game release metadata: version, commit/hash and explicit unavailability preserved");

// The reward list can reappear without text on an unclaimed button. The native
// reward description is the localized title, distinct from the potion effect.
var rewardInfo = typeof(Sts2Host).GetMethod("RewardInfo", BindingFlags.Static | BindingFlags.NonPublic)!;
var potion = new { Title = "Block Potion", DynamicDescription = "Gain 12 Block." };
var reward = new { Description = potion.Title, Potion = potion };
(string Label, object Detail) ProjectReward(string text) => ((string, object))rewardInfo.Invoke(null, [reward, text])!;
if (ProjectReward("").Label != potion.Title || ProjectReward("Visible reward").Label != "Visible reward")
    throw new Exception("An unlabelled reward needs its native title without replacing visible text");
Console.WriteLine("Reward labels: visible text and localized title fallback passed");

var ancientLayout = typeof(MegaCrit.Sts2.Core.Nodes.Events.NAncientEventLayout);
foreach (var field in new[] { "_dialogueHitbox", "_dialogueContainer", "_currentDialogueLine", "_fakeNextButton" })
    if (ancientLayout.GetField(field, BindingFlags.Instance | BindingFlags.NonPublic) == null)
        throw new Exception($"Native Ancient dialogue binding missing: {field}");
if (typeof(MegaCrit.Sts2.Core.Nodes.GodotExtensions.NClickableControl).GetProperty("IsEnabled")?.PropertyType != typeof(bool))
    throw new Exception("Ancient dialogue availability requires the native enabled flag");
Console.WriteLine("Native Ancient bindings: actual advance hitbox and current-line fields present; no caption matching");

var sphereProjection = typeof(Sts2Host).GetMethod("SphereCellInfo", BindingFlags.Static | BindingFlags.NonPublic)!;
var sphereCell = new CrystalSphereCell(4, 5);
sphereCell.SetItem(new CrystalSphereGold(false));
(bool Enabled, object Detail) ProjectCell(bool finished) => ((bool, object))sphereProjection.Invoke(null, [sphereCell, finished])!;
var activeCell = ProjectCell(false);
if (!activeCell.Enabled || activeCell.Detail.GetType().GetProperty("RevealedItem")!.GetValue(activeCell.Detail) != null)
    throw new Exception("An active covered cell is selectable without exposing its hidden item");
var finishedCell = ProjectCell(true);
if (finishedCell.Enabled)
    throw new Exception("A finished Crystal Sphere must not advertise covered cells as actionable");
if (!(bool)finishedCell.Detail.GetType().GetProperty("Hidden")!.GetValue(finishedCell.Detail)!
    || (int)finishedCell.Detail.GetType().GetProperty("X")!.GetValue(finishedCell.Detail)! != 4
    || (int)finishedCell.Detail.GetType().GetProperty("Y")!.GetValue(finishedCell.Detail)! != 5
    || finishedCell.Detail.GetType().GetProperty("RevealedItem")!.GetValue(finishedCell.Detail) != null)
    throw new Exception("Finished covered cells must retain public grid coordinates without exposing hidden contents");
sphereCell.IsHidden = false;
var revealedCell = ProjectCell(false);
if (revealedCell.Enabled || (string)revealedCell.Detail.GetType().GetProperty("RevealedItem")!.GetValue(revealedCell.Detail)! != "CrystalSphereGold")
    throw new Exception("An uncovered cell is inspection data, not another reveal action");
Console.WriteLine("Crystal Sphere cells: active→finished eligibility, covered-grid retention and hidden-item guard passed");

var sphereRules = typeof(Sts2Host).GetField("SphereRules", BindingFlags.Static | BindingFlags.NonPublic)!.GetValue(null);
var rules = System.Text.Json.JsonSerializer.SerializeToElement(sphereRules, System.Text.Json.JsonSerializerOptions.Web);
CrystalSphereItem[] variants = [
    (CrystalSphereCardReward)Shell(typeof(CrystalSphereCardReward)), new CrystalSphereCurse(),
    new CrystalSphereGold(false), new CrystalSphereGold(true),
    new CrystalSpherePotion(PotionRarity.Common), new CrystalSpherePotion(PotionRarity.Rare),
    new CrystalSphereRelic()
];
foreach (var kind in variants.GroupBy(item => item.GetType().Name))
{
    var sizes = rules.GetProperty("itemSizes").GetProperty(kind.Key).EnumerateArray()
        .Select(size => (size[0].GetInt32(), size[1].GetInt32())).ToHashSet();
    if (!sizes.SetEquals(kind.Select(item => (item.Size.X, item.Size.Y))))
        throw new Exception($"Crystal Sphere public footprints disagree with native {kind.Key}");
}
Console.WriteLine("Crystal Sphere rules: all five native item kinds and both gold and potion sizes passed");

// These native menus initialize Godot resources on reflected instance access.
// Check their adapter bindings without constructing engine-owned screens.
var nativeFlags = BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public;
var unlockHolder = typeof(MegaCrit.Sts2.Core.Nodes.Screens.Timeline.NTimelineScreen)
    .GetField("_unlockScreenHolder", nativeFlags);
if (unlockHolder == null || !typeof(Godot.Node).IsAssignableFrom(unlockHolder.FieldType))
    throw new Exception("Timeline no longer exposes the holder used to observe outgoing unlock panels");

var standardField = typeof(MegaCrit.Sts2.Core.Nodes.Screens.MainMenu.NSingleplayerSubmenu)
    .GetField("_standardButton", nativeFlags);
var soloField = typeof(MegaCrit.Sts2.Core.Nodes.Screens.MainMenu.NMainMenu)
    .GetField("_singleplayerButton", nativeFlags);
if (standardField?.FieldType != typeof(MegaCrit.Sts2.Core.Nodes.Screens.MainMenu.NSubmenuButton)
    || soloField?.FieldType != typeof(MegaCrit.Sts2.Core.Nodes.Screens.MainMenu.NMainMenuTextButton))
    throw new Exception("Native Singleplayer/Standard identity bindings changed");
var mapHandler = typeof(MegaCrit.Sts2.Core.Nodes.Screens.Map.NMapScreen)
    .GetMethod("OnMapPointSelectedLocally", nativeFlags);
if (mapHandler?.ReturnType != typeof(void)
    || mapHandler.GetParameters().Single().ParameterType != typeof(MegaCrit.Sts2.Core.Nodes.Screens.Map.NMapPoint))
    throw new Exception("Native travel handler no longer accepts the current map point");
var fakeHandler = typeof(MegaCrit.Sts2.Core.Nodes.Events.Custom.NFakeMerchant)
    .GetMethod("OpenInventory", nativeFlags);
if (fakeHandler?.IsPrivate != true || fakeHandler.GetParameters().Length != 0)
    throw new Exception("Fake Merchant's private native inventory handler changed");
var submenuStack = typeof(MegaCrit.Sts2.Core.Nodes.Screens.MainMenu.NSubmenuStack);
if (submenuStack.GetMethod("Pop", nativeFlags)?.ReturnType != typeof(void)
    || submenuStack.GetField("_submenus", nativeFlags)?.FieldType
        != typeof(Stack<MegaCrit.Sts2.Core.Nodes.Screens.MainMenu.NSubmenu>))
    throw new Exception("Native menu navigation/depth bindings changed");
Console.WriteLine("Native navigation bindings: owned Standard/Singleplayer, typed map handler, private Fake Merchant handler and menu stack verified");

var administration = typeof(Sts2Host).GetMethod("IsAdministrationType", BindingFlags.NonPublic | BindingFlags.Static)!;
foreach (var type in new[] { typeof(MegaCrit.Sts2.Core.Nodes.Screens.Settings.NSettingsScreen), typeof(MegaCrit.Sts2.Core.Nodes.Screens.Settings.NSettingsPanel) })
    if (!(bool)administration.Invoke(null, [type])!)
        throw new Exception("Local settings must not be exposed as gameplay choices");
if ((bool)administration.Invoke(null, [typeof(MegaCrit.Sts2.Core.Nodes.Screens.Map.NMapScreen)])!)
    throw new Exception("Map gameplay is not an administrative control");
Console.WriteLine("Native settings boundary: settings screen/panel excluded, gameplay retained");
