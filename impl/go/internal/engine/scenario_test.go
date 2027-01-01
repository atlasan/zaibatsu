package engine

// Shared rule scenarios (ADR-0047): one JSON file holds the arranged position, the actions, what each scenario must
// show and the recorded result. Both mirrors arrange and play it the same way, so a scenario is evidence for both.
// The TS runner records the results. Mirror: impl/ts/test/scenario.ts.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

type scenarioArrange struct {
	Blocks []struct {
		ID, Owner      string
		Q, R, Rotation int
	}
	Pawns []struct {
		ID, Owner, Space string
		Q, R             *int
		Attach           []domain.Attachment
	}
	Hands             map[string][]string
	Counters, Markers map[string]int
	Tokens, Pile      []string
	ControlCards      map[string]string
	Completed         []domain.CompletedMission
	Eliminated        []string
	Cleared           []string
	Phase             domain.Phase
	FaceDown          []struct {
		ID   string
		Q, R int
	}
	Rival *struct {
		Hand    []string
		Coord   *domain.Coord
		Markers []domain.Coord
		Ice     []domain.RivalIce
		Steps   []int
	}
}

type scenario struct {
	Name, Pack string
	Mode       string
	Players    int
	Seed       uint64
	Opening    bool
	Arrange    *scenarioArrange
	Steps      []struct {
		Action         any
		Advance, First bool
		Dice           []int
		Error          string
	}
	Expect map[string]any
	Result any
}

func takeID(from *[]string, id string) bool {
	at := slices.Index(*from, id)
	if at < 0 {
		return false
	}
	*from = append(append([]string{}, (*from)[:at]...), (*from)[at+1:]...)
	return true
}

func mapKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

func arrangeScenario(t *testing.T, s *domain.GameState, gd *domain.GameData, a *scenarioArrange) {
	t.Helper()
	takeCard := func(id string) {
		if takeID(&s.Deck, id) {
			return
		}
		for _, p := range s.Players {
			if takeID(&p.Hand, id) {
				return
			}
		}
		t.Fatalf("scenario card %s is not available", id)
	}
	pawnID := func(id string) string {
		if strings.HasPrefix(id, "$") {
			return s.PlayerByID(id[1:]).PawnID
		}
		return id
	}
	s.Phase = domain.PhaseAction
	if a.Phase != "" {
		s.Phase = a.Phase
	}
	for _, p := range s.Players {
		s.Deck = append(append([]string{}, p.Hand...), s.Deck...)
		p.Hand = []string{}
	}
	for _, b := range a.Blocks {
		if !takeID(&s.BlockPile, b.ID) {
			t.Fatalf("scenario block %s is not in the pile", b.ID)
		}
		s.Cybernet.Blocks = append(s.Cybernet.Blocks, &domain.PlacedBlock{BlockID: b.ID, Rotation: b.Rotation, Coord: domain.Coord{Q: b.Q, R: b.R}, OwnerID: b.Owner})
		if b.Owner != "" {
			s.PlayerByID(b.Owner).ControlMarkersPlaced++
		}
	}
	for _, p := range a.Pawns {
		id := pawnID(p.ID)
		pawn := s.Cybernet.PawnByID(id)
		if pawn == nil {
			takeID(&s.Reserve, id)
			pawn = &domain.PawnOnBoard{PawnID: id, OwnerID: p.Owner, SpaceID: "core"}
			s.Cybernet.PlacePawn(pawn)
			SetPawnControl(s, id, p.Owner)
		}
		if p.Q != nil {
			pawn.Coord = domain.Coord{Q: *p.Q, R: *p.R}
		}
		if p.Space != "" {
			pawn.SpaceID = p.Space
		}
		for _, att := range p.Attach {
			takeCard(att.CardID)
			s.AttachmentSerial++
			if att.Slot == "" {
				att.Slot = cardByID(gd, att.CardID).Attach.Slot
			}
			att.InstanceID = fmt.Sprintf("scenario-%d", s.AttachmentSerial)
			pawn.Attachments = append(pawn.Attachments, att)
		}
	}
	for _, id := range mapKeys(a.Hands) {
		for _, card := range a.Hands[id] {
			takeCard(card)
			s.PlayerByID(id).Hand = append(s.PlayerByID(id).Hand, card)
		}
	}
	for _, p := range s.Players {
		p.BonusCounters = a.Counters[p.ID]
		p.ControlMarkersPlaced += a.Markers[p.ID]
	}
	for _, id := range mapKeys(a.ControlCards) {
		for i := range s.ControlCards {
			if s.ControlCards[i].CardID == id {
				s.ControlCards[i].OwnerID, s.ControlCards[i].Zone = a.ControlCards[id], "control"
			}
		}
	}
	for _, m := range a.Completed {
		takeCard(m.CardID)
		s.PlayerByID(m.OwnerID).ControlMarkersPlaced += m.Markers
		s.CompletedMissions = append(s.CompletedMissions, m)
	}
	for _, id := range a.Eliminated {
		s.Cybernet.RemovePawn(pawnID(id))
		s.Eliminated = append(s.Eliminated, pawnID(id))
	}
	stack := func(from *[]string, ids []string) {
		for _, id := range slices.Backward(ids) {
			if !takeID(from, id) {
				t.Fatalf("scenario piece %s is not in the pile", id)
			}
			*from = append(*from, id)
		}
	}
	stack(&s.ThreatPile, a.Tokens)
	for _, b := range a.Blocks {
		if err := DeployThreats(s, gd, domain.Coord{Q: b.Q, R: b.R}); err != nil {
			t.Fatal(err)
		}
	}
	for _, key := range a.Cleared {
		s.Threats = slices.DeleteFunc(s.Threats, func(t domain.ThreatOnBoard) bool {
			return fmt.Sprintf("%d,%d:%s", t.Coord.Q, t.Coord.R, t.SpaceID) == key
		})
		s.ClearedEvents = append(s.ClearedEvents, key)
	}
	stack(&s.BlockPile, a.Pile)
}

func arrangeRival(t *testing.T, s *domain.GameState, a *scenarioArrange) {
	t.Helper()
	for _, b := range a.FaceDown {
		if !takeID(&s.BlockPile, b.ID) {
			t.Fatalf("scenario block %s is not in the pile", b.ID)
		}
		s.Cybernet.FaceDown = append(s.Cybernet.FaceDown, domain.FaceDownBlock{BlockID: b.ID, Coord: domain.Coord{Q: b.Q, R: b.R}})
	}
	rival, want := s.Rival, a.Rival
	if rival == nil || want == nil {
		return
	}
	if want.Hand != nil {
		s.Deck = append(append([]string{}, rival.Hand...), s.Deck...)
		rival.Hand = []string{}
		for _, card := range want.Hand {
			if !takeID(&s.Deck, card) {
				t.Fatalf("scenario card %s is not available", card)
			}
			rival.Hand = append(rival.Hand, card)
		}
	}
	if want.Coord != nil {
		rival.Coord = want.Coord
		for i := range s.Threats {
			if chaosSection(s.Threats[i].ID) != "" {
				s.Threats[i].Coord = *want.Coord
			}
		}
	}
	if want.Markers != nil {
		rival.Markers = want.Markers
	}
	if want.Steps != nil {
		rival.Steps = want.Steps
	}
	for _, token := range want.Ice {
		rival.IcePile = slices.DeleteFunc(rival.IcePile, func(value int) bool { return value == token.Value })
		rival.Ice = append(rival.Ice, token)
		for i := range s.Threats {
			if chaosSection(s.Threats[i].ID) == token.Section {
				s.Threats[i].Status = "eliminated"
			}
		}
	}
}

// setScenarioDice reseeds the match with the first seed whose next dice are the wanted ones.
func setScenarioDice(t *testing.T, s *domain.GameState, dice []int) {
	t.Helper()
next:
	for seed := uint64(1); seed < 200000; seed++ {
		rng := domain.NewRNG(seed)
		for _, die := range dice {
			if rng.Intn(6)+1 != die {
				continue next
			}
		}
		s.RNG = domain.NewRNG(seed)
		return
	}
	t.Fatal("no seed rolls the scenario dice")
}

// resolveScenario replaces "$p1" by a player's starting pawn and "$" by the open choice.
func resolveScenario(s *domain.GameState, value any) any {
	switch v := value.(type) {
	case string:
		if v == "$" && s.PendingChoice != nil {
			return s.PendingChoice.ID
		}
		if strings.HasPrefix(v, "$") {
			if p := s.PlayerByID(v[1:]); p != nil {
				return p.PawnID
			}
		}
	case []any:
		out := make([]any, len(v))
		for i := range v {
			out[i] = resolveScenario(s, v[i])
		}
		return out
	case map[string]any:
		out := map[string]any{}
		for k := range v {
			out[k] = resolveScenario(s, v[k])
		}
		return out
	}
	return value
}

var (
	scenarioPart   = regexp.MustCompile(`\[[^\]]+\]|[^.\[]+`)
	scenarioPlayer = regexp.MustCompile(`\$(p\d)`)
)

// scenarioPath follows a dotted path; "[key=value]" picks a list entry and "length" counts.
func scenarioPath(root any, path string) any {
	at := root
	for _, part := range scenarioPart.FindAllString(path, -1) {
		if strings.HasPrefix(part, "[") {
			key, want, _ := strings.Cut(part[1:len(part)-1], "=")
			list, _ := at.([]any)
			at = nil
			for _, entry := range list {
				if m, ok := entry.(map[string]any); ok && fmt.Sprint(m[key]) == want {
					at = entry
					break
				}
			}
			continue
		}
		switch v := at.(type) {
		case []any:
			if part == "length" {
				at = float64(len(v))
				continue
			}
			var i int
			if _, err := fmt.Sscan(part, &i); err != nil || i >= len(v) {
				return nil
			}
			at = v[i]
		case map[string]any:
			at = v[part]
		default:
			return nil
		}
	}
	return at
}

func asJSON(t *testing.T, value any) any {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func playScenario(t *testing.T, sc scenario) {
	t.Helper()
	pack, players, seed := "shadowraiders", 2, uint64(1)
	if sc.Pack != "" {
		pack = sc.Pack
	}
	if sc.Players > 0 {
		players = sc.Players
	}
	if sc.Seed > 0 {
		seed = sc.Seed
	}
	gd, err := data.LoadDefault(pack)
	if sc.Mode != "" {
		gd, err = data.LoadMode(pack, sc.Mode)
	}
	if err != nil {
		t.Fatal(err)
	}
	if !sc.Opening {
		gd.Mode.Setup = nil
	}
	names := []string{}
	for i := range players {
		names = append(names, fmt.Sprintf("P%d", i+1))
	}
	s, err := NewGame(Config{Data: gd, AllowProvisional: true, PlayerNames: names, Seed: seed})
	if err != nil {
		t.Fatal(err)
	}
	if sc.Arrange != nil {
		arrangeScenario(t, s, gd, sc.Arrange)
		arrangeRival(t, s, sc.Arrange)
		shareTeamMarkers(s, gd)
		if err := settleMissions(s, gd, &[]EngineEvent{}); err != nil {
			t.Fatal(err)
		}
	}
	events := []any{}
	for i, step := range sc.Steps {
		if len(step.Dice) > 0 {
			setScenarioDice(t, s, step.Dice)
		}
		if step.Action == nil && !step.Advance && !step.First {
			continue
		}
		var r TransitionResult
		switch {
		case step.Advance:
			r = AdvancePhase(s, gd)
		case step.First:
			r = ApplyWithEvents(s, gd, AvailableActions(s, gd)[0].Responses[0])
		default:
			raw, _ := json.Marshal(resolveScenario(s, step.Action))
			var a Action
			if err := json.Unmarshal(raw, &a); err != nil {
				t.Fatal(err)
			}
			r = ApplyWithEvents(s, gd, a)
		}
		if step.Error != "" && (r.Accepted || !strings.Contains(r.Error, step.Error)) || step.Error == "" && !r.Accepted {
			t.Errorf("step %d: accepted %t, error %q, want %q", i, r.Accepted, r.Error, step.Error)
		}
		if r.Accepted {
			events = append(events, r.Events)
		} else {
			events = append(events, map[string]any{"error": r.Error})
		}
	}
	var after any
	if err := json.Unmarshal([]byte(Snapshot(s)), &after); err != nil {
		t.Fatal(err)
	}
	for _, path := range mapKeys(sc.Expect) {
		full := scenarioPlayer.ReplaceAllStringFunc(path, func(m string) string { return s.PlayerByID(m[1:]).PawnID })
		if got, want := scenarioPath(after, full), resolveScenario(s, sc.Expect[path]); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: got %v, want %v", path, got, want)
		}
	}
	result, _ := sc.Result.(map[string]any)
	reportDifference(t, "events", asJSON(t, events), result["events"])
	reportDifference(t, "after", after, result["after"])
}

// reportDifference names the first paths where the Go result leaves the recorded one.
func reportDifference(t *testing.T, path string, got, want any) {
	t.Helper()
	if reflect.DeepEqual(got, want) || got == nil && want == "" { // Go omits an empty string that TS writes
		return
	}
	g, gm := got.(map[string]any)
	w, wm := want.(map[string]any)
	if gm && wm {
		keys := map[string]bool{}
		for k := range g {
			keys[k] = true
		}
		for k := range w {
			keys[k] = true
		}
		for _, k := range mapKeys(keys) {
			reportDifference(t, path+"."+k, g[k], w[k])
		}
		return
	}
	gl, ga := got.([]any)
	wl, wa := want.([]any)
	if ga && wa && len(gl) == len(wl) {
		for i := range gl {
			reportDifference(t, fmt.Sprintf("%s.%d", path, i), gl[i], wl[i])
		}
		return
	}
	a, _ := json.Marshal(got)
	b, _ := json.Marshal(want)
	t.Errorf("%s: got %s, want %s", path, a, b)
}

// runScenarios plays the scenarios of golden/<file> whose name has the prefix.
func runScenarios(t *testing.T, file string, only func(string) bool) {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "golden", file))
	if err != nil {
		t.Fatal(err)
	}
	var golden struct{ Scenarios []scenario }
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	played := 0
	for _, sc := range golden.Scenarios {
		if only(sc.Name) {
			played++
			t.Run(sc.Name, func(t *testing.T) { playScenario(t, sc) })
		}
	}
	if played == 0 {
		t.Fatalf("no scenario of %s matches", file)
	}
}
