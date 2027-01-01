package engine

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// Financial Sector (SR-BOARD-028). Mirror: impl/ts/test/financial-sector.test.ts.
const financialSectorCard = "financial-sector-control"

func financialSectorFixture(t *testing.T) malwareFixture {
	t.Helper()
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	s, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: []string{"A", "B"}, Seed: 42})
	if err != nil {
		t.Fatal(err)
	}
	s.Phase = domain.PhaseAction
	for i := range s.Players {
		s.Deck = append(s.Deck, s.Players[i].Hand...)
		s.Players[i].Hand = nil
	}
	f := malwareFixture{gd: gd, s: s, actor: s.Players[0].PawnID, target: s.Players[1].PawnID}
	for _, id := range []string{"dj", "move-1", "move-2", "worm"} {
		f.take(t, 0, id)
	}
	for _, id := range []string{"move-1", "move-2"} {
		f.take(t, 1, id)
	}
	s.BlockPile = slices.DeleteFunc(s.BlockPile, func(id string) bool { return id == "financial-sector" })
	s.BlockPile = append(s.BlockPile, "financial-sector")
	return f
}

var financialSectorCoord = domain.Coord{Q: 1, R: 0}

// financialSectorOpen reveals Financial Sector with the towers (E3) facing the Core, then walks the actor onto them.
func financialSectorOpen(t *testing.T, f malwareFixture) [][]EngineEvent {
	t.Helper()
	reveal := antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	placed := antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "place:0:1"})
	moved := antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.actor, CardID: "move-1", Path: []SpaceRef{{Coord: financialSectorCoord, SpaceID: "towers"}}})
	return [][]EngineEvent{reveal.Events, placed.Events, moved.Events}
}
func financialSectorCapture(t *testing.T, f malwareFixture, pawn, card string) TransitionResult {
	t.Helper()
	f.s.RNG = domain.NewRNG(5)
	return antroAccept(t, f, Action{Type: ActPlayIcebreakBlk, PawnID: pawn, CardID: card, Coord: &financialSectorCoord})
}
func financialSectorCardState(f malwareFixture) domain.ControlCardState {
	for _, c := range f.s.ControlCards {
		if c.CardID == financialSectorCard {
			return c
		}
	}
	return domain.ControlCardState{}
}
func financialSectorProfile(t *testing.T, f malwareFixture, playerID string) HandSizeProfile {
	t.Helper()
	profile, err := HandSizeProfileFor(f.s, f.gd, playerID)
	if err != nil {
		t.Fatal(err)
	}
	return profile
}

func TestFinancialSectorCaptureTakesControlCard(t *testing.T) {
	f := financialSectorFixture(t)
	b, ok := f.gd.BlockByID("financial-sector")
	if !ok || b.IceValue != domain.IceBlack || !b.BlackIce || !slices.Equal(b.IceFaces, []int{6}) || b.BonusFragments != 3 || !reflect.DeepEqual(b.BonusCorners, []bool{true, true, false, false, true, false}) || !reflect.DeepEqual(b.Edges, []bool{true, false, true, false, true, true}) || !slices.Equal(b.NonPlayableZoneIDs, []string{"h4", "h6"}) || len(b.SpaceArrows) != 0 || b.Effects.InCybernet != nil || b.Effects.UnderControl == nil || b.Effects.UnderControl.Kind != "gain-control-card" || b.Effects.UnderControl.Text != "Place the Financial Sector card under your control." || b.Provisional {
		t.Fatal("printed Financial Sector record", b)
	}
	if !reflect.DeepEqual(b.BoundarySpaces, [][]string{{"dial"}, {}, {"towers"}, {}, {"left"}, {"logo"}}) || len(b.Spaces) != 4 {
		t.Fatal("entrances", b.BoundarySpaces)
	}
	logo, dial, towers := b.Spaces[0], b.Spaces[1], b.Spaces[2]
	if logo.ID != "logo" || logo.Capacity != 1 || !slices.Equal(logo.ZoneIDs, []string{"h2"}) || dial.ID != "dial" || dial.Capacity != 1 || !slices.Equal(dial.ZoneIDs, []string{"h3"}) || towers.ID != "towers" || towers.Type != "special" || towers.Capacity != domain.UnlimitedCapacity || !slices.Equal(towers.ZoneIDs, []string{"h1", "h5"}) || b.Spaces[3].ID != "left" || b.Spaces[3].Type != "normal" || b.Spaces[3].Capacity != 1 || !slices.Equal(b.Spaces[3].ZoneIDs, []string{"h7"}) {
		t.Fatal("printed spaces", b.Spaces)
	}
	var def domain.ControlCard
	for _, c := range f.gd.ControlCards {
		if c.ID == financialSectorCard {
			def = c
		}
	}
	if def.Name != "Financial Sector" || def.Subject != (domain.CardSubject{Kind: "block", ID: "financial-sector"}) || def.HandSize != 2 {
		t.Fatal("printed control card", def)
	}
	if c := financialSectorCardState(f); c.OwnerID != "" || c.Zone != "common" || c.Subject.ID != "financial-sector" {
		t.Fatal("the card starts common", c)
	}
	initial := Snapshot(financialSectorFixture(t).s)
	opened := financialSectorOpen(t, f)
	captured := financialSectorCapture(t, f, f.actor, "worm")
	if c := financialSectorCardState(f); f.s.Cybernet.At(financialSectorCoord).OwnerID != "p1" || c.OwnerID != "p1" || c.Zone != "control" {
		t.Fatal("capture takes the card", c)
	}
	if got := financialSectorProfile(t, f, "p1"); got != (HandSizeProfile{Base: 5, ControlCards: 2, Maximum: 7}) {
		t.Fatal("the card raises its holder's hand size", got)
	}
	if got := financialSectorProfile(t, f, "p2"); got != (HandSizeProfile{Base: 5, Maximum: 5}) {
		t.Fatal("the opponent is unchanged", got)
	}
	blockAt := slices.IndexFunc(captured.Events, func(e EngineEvent) bool { return e.Type == EventControlChanged && e.Element == "block" })
	cardAt := slices.IndexFunc(captured.Events, func(e EngineEvent) bool { return e.Type == EventControlChanged && e.Element == "control-card" })
	if blockAt < 0 || cardAt <= blockAt {
		t.Fatal("the card follows the block control change", captured.Events)
	}
	if e := captured.Events[cardAt]; e.ElementID != financialSectorCard || e.CardID != financialSectorCard || e.FromOwnerID != "" || e.ToOwnerID != "p1" {
		t.Fatal("card event", e)
	}
	view, err := PlayerView(f.s, f.gd, "p2")
	if err != nil {
		t.Fatal(err)
	}
	value := map[string]any{"initial": initial, "controlled": Snapshot(f.s), "options": AvailableActions(f.s, f.gd), "view": view, "events": append(opened, captured.Events)}
	raw, _ := json.Marshal(value)
	var got, want any
	_ = json.Unmarshal(raw, &got)
	_ = json.Unmarshal([]byte(readGolden(t, "financial-sector.json")), &want)
	if !reflect.DeepEqual(got, want) {
		t.Fatal("Financial Sector shared evidence mismatch")
	}
	if Snapshot(CloneState(f.s)) != Snapshot(f.s) {
		t.Fatal("clone keeps the card")
	}
}

func TestFinancialSectorEntrancesFaceCore(t *testing.T) {
	f := financialSectorFixture(t)
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	ids := []string{}
	for _, a := range AvailableActions(f.s, f.gd)[0].Responses {
		if strings.HasPrefix(a.OptionID, "place:0:") {
			ids = append(ids, a.OptionID)
		}
	}
	// Rotation r turns local edge e toward direction (e+r) mod 6; the Core lies in direction 3 from (1,0).
	// Entrances E1, E3, E5 and E6 (indices 0, 2, 4, 5) face it at rotations 3, 1, 5 and 4.
	if !slices.Equal(ids, []string{"place:0:1", "place:0:3", "place:0:4", "place:0:5"}) {
		t.Fatal("four entrances", ids)
	}
}

// The left disc is entered through E5 and touches logo and towers, not the dial.
func TestFinancialSectorLeftDiscEntranceAndLinks(t *testing.T) {
	f := financialSectorFixture(t)
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "place:0:5"})
	move := func(space string) Action {
		return Action{Type: ActPlayMove, PawnID: f.actor, CardID: "move-2", Path: []SpaceRef{{Coord: financialSectorCoord, SpaceID: "left"}, {Coord: financialSectorCoord, SpaceID: space}}}
	}
	restrictionReject(t, f.s, f.gd, move("dial"))
	for _, space := range []string{"logo", "towers"} {
		if r := ApplyWithEvents(CloneState(f.s), f.gd, move(space)); !r.Accepted {
			t.Fatal("left touches", space, r)
		}
	}
}

func TestFinancialSectorTakeoverMovesCardAndHandSize(t *testing.T) {
	f := financialSectorFixture(t)
	financialSectorOpen(t, f)
	financialSectorCapture(t, f, f.actor, "worm")
	f.s.CurrentPlayer = 1
	antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.target, CardID: "move-1", Path: []SpaceRef{{Coord: financialSectorCoord, SpaceID: "towers"}}})
	r := financialSectorCapture(t, f, f.target, "move-2")
	if c := financialSectorCardState(f); f.s.Cybernet.At(financialSectorCoord).OwnerID != "p2" || c.OwnerID != "p2" || c.Zone != "control" {
		t.Fatal("takeover moves the card", c)
	}
	if financialSectorProfile(t, f, "p1").Maximum != 5 || financialSectorProfile(t, f, "p2") != (HandSizeProfile{Base: 5, ControlCards: 2, Maximum: 7}) {
		t.Fatal("the hand size follows the card")
	}
	cardEvents := []EngineEvent{}
	for _, e := range r.Events {
		if e.Element == "control-card" {
			cardEvents = append(cardEvents, e)
		}
	}
	if len(cardEvents) != 1 || cardEvents[0].Type != EventControlChanged || cardEvents[0].FromOwnerID != "p1" || cardEvents[0].ToOwnerID != "p2" || cardEvents[0].CardID != financialSectorCard {
		t.Fatal("one card transfer event", cardEvents)
	}
}

func TestFinancialSectorVictoryStopsBeforeTheCard(t *testing.T) {
	f := financialSectorFixture(t)
	f.s.PlayerByID("p1").ControlMarkersTotal = 1
	financialSectorOpen(t, f)
	financialSectorCapture(t, f, f.actor, "worm")
	if c := financialSectorCardState(f); f.s.WinnerID != "p1" || c.Zone != "common" || c.OwnerID != "" {
		t.Fatal("victory on the ordinary marker stops before the instruction", c)
	}
}

func TestFinancialSectorValidatorAcceptsOnlyThePrintedInstruction(t *testing.T) {
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	block, _ := gd.BlockByID("financial-sector")
	if err := ValidateBlockControlCard(block, gd); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []domain.BlockEffect{{Kind: "gain-control-card", Amount: 1}, {Kind: "gain-control-card", Target: "towers"}, {Kind: "gain-control-card", Optional: true}} {
		copy := *block
		e := bad
		copy.Effects = domain.BlockEffects{UnderControl: &e}
		if err := ValidateBlockControlCard(&copy, gd); err == nil || !strings.Contains(err.Error(), "under-control timing") {
			t.Fatal("accepted", bad, err)
		}
	}
	copy := *block
	copy.Effects = domain.BlockEffects{InCybernet: &domain.BlockEffect{Kind: "gain-control-card"}}
	if err := ValidateBlockControlCard(&copy, gd); err == nil || !strings.Contains(err.Error(), "under-control timing") {
		t.Fatal("placement timing accepted", err)
	}
	without := *gd
	without.ControlCards = slices.DeleteFunc(slices.Clone(gd.ControlCards), func(c domain.ControlCard) bool { return c.ID == financialSectorCard })
	if err := ValidateBlockControlCard(block, &without); err == nil || err.Error() != "block financial-sector needs exactly one control card for its gain-control-card effect" {
		t.Fatal("missing card accepted", err)
	}
}
