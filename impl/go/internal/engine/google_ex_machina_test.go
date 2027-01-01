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

// Google ex Machina (SR-BOARD-029). Mirror: impl/ts/test/google-ex-machina.test.ts.
const googleCard = "google-ex-machina-control"

var googleCoord = domain.Coord{Q: 1, R: 0}

func googleFixture(t *testing.T) malwareFixture {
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
	s.BlockPile = slices.DeleteFunc(s.BlockPile, func(id string) bool { return id == "google-ex-machina" })
	s.BlockPile = append(s.BlockPile, "google-ex-machina")
	return f
}

// googleOpen reveals Google ex Machina with the capsule (E2) facing the Core, then walks the actor onto it.
func googleOpen(t *testing.T, f malwareFixture) [][]EngineEvent {
	t.Helper()
	reveal := antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	placed := antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "place:0:2"})
	moved := antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.actor, CardID: "move-1", Path: []SpaceRef{{Coord: googleCoord, SpaceID: "capsule"}}})
	return [][]EngineEvent{reveal.Events, placed.Events, moved.Events}
}
func googleCapture(t *testing.T, f malwareFixture, pawn, card string) TransitionResult {
	t.Helper()
	f.s.RNG = domain.NewRNG(5)
	return antroAccept(t, f, Action{Type: ActPlayIcebreakBlk, PawnID: pawn, CardID: card, Coord: &googleCoord})
}
func googleBegin(t *testing.T, f malwareFixture, player int) TransitionResult {
	t.Helper()
	f.s.CurrentPlayer = player
	f.s.Phase = domain.PhaseBeginning
	f.s.RNG = domain.NewRNG(11)
	r := AdvancePhase(f.s, f.gd)
	if !r.Accepted {
		t.Fatal(r)
	}
	return r
}
func googleReady(t *testing.T) malwareFixture {
	t.Helper()
	f := googleFixture(t)
	googleOpen(t, f)
	googleCapture(t, f, f.actor, "worm")
	return f
}
func googleCardState(f malwareFixture) domain.ControlCardState {
	for _, c := range f.s.ControlCards {
		if c.CardID == googleCard {
			return c
		}
	}
	return domain.ControlCardState{}
}
func googleChoose(f malwareFixture, cardID string) Action {
	a := Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "skip"}
	if cardID != "" {
		a.OptionID = "search"
		a.CardID = cardID
	}
	return a
}
func googleReject(t *testing.T, f malwareFixture, a Action) {
	t.Helper()
	before, rng := Snapshot(f.s), *f.s.RNG
	if ApplyWithEvents(f.s, f.gd, a).Accepted {
		t.Fatal("accepted", a)
	}
	after := *f.s.RNG
	if Snapshot(f.s) != before || after.Intn(100000) != rng.Intn(100000) {
		t.Fatal("rejection mutated state", a)
	}
}
func googleProfile(t *testing.T, f malwareFixture, playerID string) HandSizeProfile {
	t.Helper()
	profile, err := HandSizeProfileFor(f.s, f.gd, playerID)
	if err != nil {
		t.Fatal(err)
	}
	return profile
}

func TestGoogleExMachinaCaptureTakesControlCard(t *testing.T) {
	f := googleFixture(t)
	b, ok := f.gd.BlockByID("google-ex-machina")
	if !ok || b.IceValue != domain.IceBlack || !b.BlackIce || !slices.Equal(b.IceFaces, []int{6}) || b.BonusFragments != 5 || !reflect.DeepEqual(b.BonusCorners, []bool{true, true, false, true, true, true}) || !reflect.DeepEqual(b.Edges, []bool{false, true, false, true, true, true}) || !slices.Equal(b.NonPlayableZoneIDs, []string{"h3", "h5"}) || len(b.SpaceArrows) != 0 || b.Effects.InCybernet != nil || b.Effects.UnderControl == nil || b.Effects.UnderControl.Kind != "gain-control-card" || b.Effects.UnderControl.Text != "Place the Google Ex Machina card under your control." || b.Provisional {
		t.Fatal("printed Google ex Machina record", b)
	}
	if !reflect.DeepEqual(b.BoundarySpaces, [][]string{{}, {"capsule"}, {}, {"lower-left"}, {"dice"}, {"disc"}}) || len(b.Spaces) != 4 {
		t.Fatal("entrances", b.BoundarySpaces)
	}
	disc, capsule, dice := b.Spaces[0], b.Spaces[1], b.Spaces[2]
	if disc.ID != "disc" || disc.Capacity != 1 || !slices.Equal(disc.ZoneIDs, []string{"h2"}) || capsule.ID != "capsule" || capsule.Type != "normal" || capsule.Capacity != 2 || !slices.Equal(capsule.ZoneIDs, []string{"h1", "h4"}) || dice.ID != "dice" || dice.Capacity != 1 || !slices.Equal(dice.ZoneIDs, []string{"h7"}) || b.Spaces[3].ID != "lower-left" || b.Spaces[3].Type != "normal" || b.Spaces[3].Capacity != 1 || !slices.Equal(b.Spaces[3].ZoneIDs, []string{"h6"}) {
		t.Fatal("printed spaces", b.Spaces)
	}
	if m := dice.Modifier; m == nil || m.Kind != "defense" || len(m.Dice) != 2 || m.Dice[0].Value != 1 || m.Dice[0].Shielded || m.Dice[1].Value != 2 || m.Dice[1].Shielded {
		t.Fatal("unshielded defense dice 1 and 2", dice.Modifier)
	}
	var def domain.ControlCard
	for _, c := range f.gd.ControlCards {
		if c.ID == googleCard {
			def = c
		}
	}
	if def.Name != "Google ex Machina" || def.Subject != (domain.CardSubject{Kind: "block", ID: "google-ex-machina"}) || def.HandSize != -1 || !reflect.DeepEqual(def.PhaseEffects, []domain.ControlCardPhaseEffect{{Trigger: "begin-turn", Kind: "search-action-deck", Optional: true}}) {
		t.Fatal("printed control card", def)
	}
	if c := googleCardState(f); c.OwnerID != "" || c.Zone != "common" {
		t.Fatal("the card starts common", c)
	}
	googleOpen(t, f)
	googleCapture(t, f, f.actor, "worm")
	if c := googleCardState(f); c.OwnerID != "p1" || c.Zone != "control" {
		t.Fatal("capture takes the card", c)
	}
	if got := googleProfile(t, f, "p1"); got != (HandSizeProfile{Base: 5, ControlCards: -1, Maximum: 4}) {
		t.Fatal("the card lowers its holder's hand size", got)
	}
}

func TestGoogleExMachinaEntrancesFaceCore(t *testing.T) {
	f := googleFixture(t)
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	ids := []string{}
	for _, a := range AvailableActions(f.s, f.gd)[0].Responses {
		if strings.HasPrefix(a.OptionID, "place:0:") {
			ids = append(ids, a.OptionID)
		}
	}
	// Rotation r turns local edge e toward direction (e+r) mod 6; the Core lies in direction 3 from (1,0).
	// Entrances E2, E4, E5 and E6 (indices 1, 3, 4, 5) face it at rotations 2, 0, 5 and 4.
	if !slices.Equal(ids, []string{"place:0:0", "place:0:2", "place:0:4", "place:0:5"}) {
		t.Fatal("four entrances", ids)
	}
}

// The lower-left disc is entered through E4 and touches capsule and dice, not the title disc.
func TestGoogleExMachinaLowerLeftDiscEntranceAndLinks(t *testing.T) {
	f := googleFixture(t)
	antroAccept(t, f, Action{Type: ActPlaySearch, PawnID: f.actor, CardID: "dj"})
	antroAccept(t, f, Action{Type: ActResolveChoice, ChoiceID: f.s.PendingChoice.ID, OptionID: "place:0:0"})
	move := func(space string) Action {
		return Action{Type: ActPlayMove, PawnID: f.actor, CardID: "move-2", Path: []SpaceRef{{Coord: googleCoord, SpaceID: "lower-left"}, {Coord: googleCoord, SpaceID: space}}}
	}
	restrictionReject(t, f.s, f.gd, move("disc"))
	for _, space := range []string{"capsule", "dice"} {
		if r := ApplyWithEvents(CloneState(f.s), f.gd, move(space)); !r.Accepted {
			t.Fatal("lower-left touches", space, r)
		}
	}
}

func TestGoogleExMachinaBeginTurnSearch(t *testing.T) {
	f := googleFixture(t)
	initial := Snapshot(f.s)
	opened := googleOpen(t, f)
	captured := googleCapture(t, f, f.actor, "worm")
	controlled := Snapshot(f.s)
	start := googleBegin(t, f, 0)
	c := f.s.PendingChoice
	if f.s.Phase != domain.PhaseBeginning || c == nil || c.Kind != "search-deck" || c.PlayerID != "p1" || c.CardID != googleCard {
		t.Fatal("the holder's beginning opens the search", c)
	}
	options := AvailableActions(f.s, f.gd)
	ids := slices.Clone(f.s.Deck)
	slices.Sort(ids)
	ids = slices.Compact(ids)
	got := []string{}
	for _, a := range options[0].Responses {
		if a.OptionID == "search" {
			got = append(got, a.CardID)
		} else {
			got = append(got, a.OptionID)
		}
	}
	if !slices.Equal(got, append([]string{"skip"}, ids...)) || len(AvailableActions(f.s, f.gd, "p2")) != 0 {
		t.Fatal("responses", got)
	}
	pending := Snapshot(f.s)
	observer, err := PlayerView(f.s, f.gd, "p2")
	if err != nil {
		t.Fatal(err)
	}
	googleReject(t, f, googleChoose(f, "no-such-card"))
	wrongPlayer := googleChoose(f, ids[0])
	wrongPlayer.PlayerID = "p2"
	googleReject(t, f, wrongPlayer)
	withTarget := googleChoose(f, ids[0])
	withTarget.TargetID = f.target
	googleReject(t, f, withTarget)
	stale := googleChoose(f, ids[0])
	stale.ChoiceID = "stale"
	googleReject(t, f, stale)
	const wanted = "dummy"
	deck, rng := slices.Clone(f.s.Deck), *f.s.RNG
	if !slices.Contains(deck, wanted) {
		t.Fatal("fixture deck lacks", wanted)
	}
	r := antroAccept(t, f, googleChoose(f, wanted))
	rest := slices.Clone(deck)
	at := slices.Index(rest, wanted)
	rest = slices.Delete(rest, at, at+1)
	rng.Shuffle(rest)
	hand := f.s.Players[0].Hand
	if !slices.Equal(f.s.Deck, rest) || hand[len(hand)-1] != wanted || f.s.Phase != domain.PhaseAction || f.s.PendingChoice != nil {
		t.Fatal("the search takes the card and shuffles the deck")
	}
	types := []string{}
	for _, e := range r.Events {
		types = append(types, string(e.Type))
	}
	if !slices.Equal(types, []string{"choice-resolved", "deck-searched", "phase-advanced"}) {
		t.Fatal("events", types)
	}
	history := map[string][]EngineEvent{}
	for key, id := range map[string]string{"holder": "p1", "other": "p2", "spectator": ""} {
		events, err := EventsForPlayer(f.s, r.Events, id)
		if err != nil {
			t.Fatal(err)
		}
		history[key] = events
		i := slices.IndexFunc(events, func(e EngineEvent) bool { return e.Type == "deck-searched" })
		if i < 0 || (id == "p1") != (events[i].CardID == wanted) || id != "p1" && events[i].CardID != "" {
			t.Fatal("only the holder sees the searched card", id, events)
		}
	}
	value := map[string]any{"initial": initial, "controlled": controlled, "pending": pending, "options": options, "observer": observer, "finished": Snapshot(f.s), "events": append(opened, captured.Events, start.Events, r.Events), "history": history}
	raw, _ := json.Marshal(value)
	var gotJSON, want any
	_ = json.Unmarshal(raw, &gotJSON)
	_ = json.Unmarshal([]byte(readGolden(t, "google-ex-machina.json")), &want)
	if !reflect.DeepEqual(gotJSON, want) {
		t.Fatal("Google ex Machina shared evidence mismatch")
	}
	if Snapshot(CloneState(f.s)) != Snapshot(f.s) {
		t.Fatal("clone")
	}
}

func TestGoogleExMachinaDecliningReadsNoRandomness(t *testing.T) {
	f := googleReady(t)
	googleBegin(t, f, 0)
	deck, hand, rng := slices.Clone(f.s.Deck), slices.Clone(f.s.Players[0].Hand), *f.s.RNG
	r := antroAccept(t, f, googleChoose(f, ""))
	after := *f.s.RNG
	if !slices.Equal(f.s.Deck, deck) || !slices.Equal(f.s.Players[0].Hand, hand) || after.Intn(100000) != rng.Intn(100000) || f.s.Phase != domain.PhaseAction {
		t.Fatal("declining changes nothing")
	}
	if slices.ContainsFunc(r.Events, func(e EngineEvent) bool { return e.Type == "deck-searched" }) {
		t.Fatal("no search event on decline")
	}
	empty := googleReady(t)
	empty.s.Discard = append(empty.s.Discard, empty.s.Deck...)
	empty.s.Deck = nil
	googleBegin(t, empty, 0)
	responses := AvailableActions(empty.s, empty.gd)[0].Responses
	if len(responses) != 1 || responses[0].OptionID != "skip" {
		t.Fatal("an empty deck offers only skip", responses)
	}
	antroAccept(t, empty, googleChoose(empty, ""))
	if empty.s.Phase != domain.PhaseAction {
		t.Fatal("skip ends the beginning")
	}
}

func TestGoogleExMachinaOnlyTheHolderSearches(t *testing.T) {
	f := googleReady(t)
	f.s.CurrentPlayer = 1
	antroAccept(t, f, Action{Type: ActPlayMove, PawnID: f.target, CardID: "move-1", Path: []SpaceRef{{Coord: googleCoord, SpaceID: "capsule"}}})
	googleCapture(t, f, f.target, "move-2")
	if googleCardState(f).OwnerID != "p2" || googleProfile(t, f, "p1").Maximum != 5 || googleProfile(t, f, "p2").Maximum != 4 {
		t.Fatal("takeover moves the card and its hand size")
	}
	googleBegin(t, f, 0)
	if f.s.PendingChoice != nil || f.s.Phase != domain.PhaseAction {
		t.Fatal("the former holder has no search")
	}
	googleBegin(t, f, 1)
	if c := f.s.PendingChoice; c == nil || c.Kind != "search-deck" || c.PlayerID != "p2" {
		t.Fatal("the new holder searches", c)
	}
}

func TestGoogleExMachinaValidatorAcceptsOnlyThePrintedCardEffect(t *testing.T) {
	gd, err := data.LoadDefault("speedrunners")
	if err != nil {
		t.Fatal(err)
	}
	var def domain.ControlCard
	for _, c := range gd.ControlCards {
		if c.ID == googleCard {
			def = c
		}
	}
	if err := ValidateControlCardPhaseEffects(&def); err != nil {
		t.Fatal(err)
	}
	effect := def.PhaseEffects[0]
	pawn := def
	pawn.Subject = domain.CardSubject{Kind: "pawn", ID: "gynoid"}
	twice, required, late, other := def, def, def, def
	twice.PhaseEffects = []domain.ControlCardPhaseEffect{effect, effect}
	required.PhaseEffects = []domain.ControlCardPhaseEffect{{Trigger: effect.Trigger, Kind: effect.Kind}}
	late.PhaseEffects = []domain.ControlCardPhaseEffect{{Trigger: "end-turn", Kind: effect.Kind, Optional: true}}
	other.PhaseEffects = []domain.ControlCardPhaseEffect{{Trigger: effect.Trigger, Kind: "steal-random-card", Optional: true}}
	for _, bad := range []domain.ControlCard{pawn, twice, required, late, other} {
		if err := ValidateControlCardPhaseEffects(&bad); err == nil || !strings.Contains(err.Error(), "control-card phase effect") {
			t.Fatal("accepted", bad, err)
		}
	}
}
