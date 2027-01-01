// Command mirror-play plays a seeded random-legal game for N steps and prints one
// canonical JSON record per step (NDJSON). --official builds the match strictly, as an official mode
// does, and runs the printed starting-player roll (ADR-0044). It is the Go half of the
// differential parity harness; impl/ts/src/mirror-play.ts is its mirror and
// tools/mirror-diff.ts compares the two streams. See DOCS/parity.md
// ("Differential parity harness").
//
//	go run ./cmd/mirror-play --pack speedrunners --seed 7 --players 3 --steps 200
package main

import (
	"bufio"
	"flag"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/data"
	"github.com/zaibatsu/zaibatsu-go/internal/domain"
	"github.com/zaibatsu/zaibatsu-go/internal/engine"
)

// policySalt separates the harness's choice stream from the game RNG stream.
const policySalt = 0x5EED

// candidates expands the engine's action templates into concrete actions, in
// template order: responses as listed (then, for a template that also lists
// targets, such as a move that may stop in place or step, its targets), one action per direction, a one-space
// path per target (for a resolve-choice also the target as coord + spaceId,
// with option "relocate" when unset),
// otherwise the template itself (when it needs no completion).
// An assign-delete template is followed by one concentrated assignment (every
// die on that target) per non-attacking pawn, then per live threat, at the
// attack's coordinate; dice limited to a class are discarded. An
// assign-threat-attack template becomes the threatAllocations. A bare resolve-choice template is followed by a discard
// of the responder's first min(max(amount, 1), hand size) hand cards (a short hand discards what it holds, ADR-0030) (when its option is unset
// or "discard"), then by "sacrifice" (when its option is unset).
func candidates(s *domain.GameState, options []engine.AvailableAction) []engine.Action {
	out := []engine.Action{}
	for _, o := range options {
		if o.Action.Type == engine.ActAssignDelete && s.PendingAttack != nil {
			at := s.PendingAttack
			concentrate := func(id string) {
				a := o.Action
				a.TargetIDs = make([]string, len(at.Roll))
				for i := range a.TargetIDs {
					if i >= len(at.DieClasses) || at.DieClasses[i] == "" {
						a.TargetIDs[i] = id
					}
				}
				out = append(out, a)
			}
			out = append(out, o.Action)
			for _, pawn := range s.Cybernet.Pawns {
				if pawn.Coord == at.Coord && !slices.Contains(at.AttackerIDs, pawn.PawnID) {
					concentrate(pawn.PawnID)
				}
			}
			for _, threat := range s.Threats {
				if threat.Coord == at.Coord && threat.Status != "eliminated" {
					concentrate(threat.ID)
				}
			}
			continue
		}
		if o.Action.Type == engine.ActAssignThreatAttack && s.PendingThreats != nil {
			out = append(out, threatAllocations(s, o.Action)...)
			continue
		}
		if c := s.PendingChoice; o.Action.Type == engine.ActResolveChoice && c != nil && len(o.Responses) == 0 && len(o.Targets) == 0 && len(o.Directions) == 0 && len(o.UnresolvedTargets) == 0 {
			out = append(out, o.Action)
			if p := s.PlayerByID(c.PlayerID); p != nil && len(o.Action.CardIDs) == 0 && (o.Action.OptionID == "" || o.Action.OptionID == "discard") {
				a := o.Action
				a.OptionID, a.CardIDs = "discard", append([]string{}, p.Hand[:min(max(c.Amount, 1), len(p.Hand))]...)
				out = append(out, a)
			}
			if o.Action.OptionID == "" {
				a := o.Action
				a.OptionID = "sacrifice"
				out = append(out, a)
			}
			continue
		}
		out = append(out, o.Responses...)
		switch {
		case len(o.Directions) > 0:
			for _, d := range o.Directions {
				a := o.Action
				a.Dir = d
				out = append(out, a)
			}
		case len(o.UnresolvedTargets) > 0:
		case len(o.Targets) > 0:
			for _, t := range o.Targets {
				a := o.Action
				a.Path = []engine.SpaceRef{t}
				out = append(out, a)
				if o.Action.Type == engine.ActResolveChoice {
					r := o.Action
					coord := t.Coord
					r.Coord, r.SpaceID = &coord, t.SpaceID
					if r.OptionID == "" {
						r.OptionID = "relocate"
					}
					out = append(out, r)
				}
			}
		case len(o.Responses) == 0:
			out = append(out, o.Action)
		}
	}
	return out
}

// threatAllocations is one allocation over the active player's pawns, attackers first, then one that sends the dice
// left over to the other pawns there.
func threatAllocations(s *domain.GameState, template engine.Action) []engine.Action {
	at, active, count := s.PendingThreats, s.CurrentPlayerPtr().ID, 0
	for _, t := range s.Threats {
		if t.Status == "active" && t.Coord == at.Coord {
			count++
		}
	}
	attackers, own, others := []string{}, []string{}, []string{}
	for _, p := range s.Cybernet.PawnsAt(at.Coord) {
		switch {
		case p.OwnerID != active:
			others = append(others, p.PawnID)
		case slices.Contains(at.AttackerIDs, p.PawnID):
			attackers = append(attackers, p.PawnID)
		default:
			own = append(own, p.PawnID)
		}
	}
	own = append(attackers, own...)
	out := []engine.Action{}
	allocate := func(rest []string) {
		if len(own)+len(rest) == 0 {
			return
		}
		a := template
		a.TargetIDs = make([]string, count)
		for i := range a.TargetIDs {
			switch {
			case i < len(own):
				a.TargetIDs[i] = own[i]
			case len(rest) > 0:
				a.TargetIDs[i] = rest[(i-len(own))%len(rest)]
			default:
				a.TargetIDs[i] = own[i%len(own)]
			}
		}
		out = append(out, a)
	}
	allocate(nil)
	if len(others) > 0 {
		allocate(others)
	}
	return out
}

// goalMoves keeps the moves that take control or finish a mission; without one, every move that is not ending the turn or
// discarding.
// It is the opt-in --goal policy, which brings official matches to a winner in fewer steps.
func goalMoves(legal []engine.Action) []engine.Action {
	best, rest := []engine.Action{}, []engine.Action{}
	for _, a := range legal {
		switch a.Type {
		case engine.ActIcebreakBlk, engine.ActPlayIcebreakBlk, engine.ActCompleteMission:
			best = append(best, a)
		case engine.ActPass, engine.ActDiscardAttachment:
		default:
			rest = append(rest, a)
		}
	}
	if len(best) > 0 {
		return best
	}
	if len(rest) > 0 {
		return rest
	}
	return legal
}

func eventTypes(events []engine.EngineEvent) []string {
	out := []string{}
	for _, e := range events {
		out = append(out, string(e.Type))
	}
	return out
}

func main() {
	pack := flag.String("pack", "speedrunners", "content pack to load")
	mode := flag.String("mode", "", "mode id within the pack (default: the pack's default mode)")
	regression := flag.Bool("regression", false, "load the frozen provisional-v1 regression corpus")
	official := flag.Bool("official", false, "strict official construction with the printed starting-player roll (ADR-0044)")
	goal := flag.Bool("goal", false, "prefer moves that take control or finish a mission, and end the turn last")
	seed := flag.Uint64("seed", 1, "game seed (the policy stream uses seed+0x5EED)")
	players := flag.Int("players", 2, "player count")
	steps := flag.Int("steps", 100, "maximum number of steps after setup")
	flag.Parse()

	var gd *domain.GameData
	var err error
	switch {
	case *regression:
		if *mode != "" {
			gd, err = data.LoadRegression(*pack, *mode)
		} else {
			gd, err = data.LoadRegression(*pack)
		}
	case *mode != "":
		gd, err = data.LoadMode(*pack, *mode)
	default:
		gd, err = data.LoadDefault(*pack)
	}
	if err == nil && *official {
		gd, err = engine.OfficialBundle(gd)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "load:", err)
		os.Exit(2)
	}
	names := make([]string, *players)
	for i := range names {
		names[i] = fmt.Sprintf("P%d", i+1)
	}
	out := bufio.NewWriter(os.Stdout)
	defer out.Flush()
	emit := func(fields ...string) {
		out.WriteString("{" + strings.Join(fields, ",") + "}\n")
	}
	s, err := engine.NewGame(engine.Config{Data: gd, PlayerNames: names, Seed: *seed, AllowProvisional: !*official, RollStartingPlayer: *official})
	if err != nil {
		emit(`"kind":"setup-error"`, `"step":0`)
		return
	}
	emit(`"kind":"setup"`, `"state":`+engine.CanonicalState(s), `"step":0`)
	policy := domain.NewRNG(*seed + policySalt)
	for step := 1; step <= *steps && s.WinnerID == ""; step++ {
		options := candidates(s, engine.AvailableActions(s, gd))
		// Legal moves are the candidates a cloned state accepts, in candidate
		// order, then "advance the phase" when a clone accepts that.
		legal := []engine.Action{}
		for _, a := range options {
			if engine.ApplyWithEvents(engine.CloneState(s), gd, a).Accepted {
				legal = append(legal, a)
			}
		}
		canAdvance := engine.AdvancePhase(engine.CloneState(s), gd).Accepted
		if *goal {
			legal = goalMoves(legal)
			canAdvance = canAdvance && (len(legal) == 0 || legal[0].Type == engine.ActPass || legal[0].Type == engine.ActDiscardAttachment)
		}
		total := len(legal)
		if canAdvance {
			total++
		}
		counts := []string{fmt.Sprintf(`"candidates":%d`, len(options))}
		if total == 0 {
			emit(append(counts, `"kind":"stuck"`, fmt.Sprintf(`"step":%d`, step))...)
			return
		}
		pick := policy.Intn(total)
		var result engine.TransitionResult
		action, kind := `"action":null`, `"kind":"phase"`
		if pick < len(legal) {
			action, kind = `"action":`+engine.CanonicalValue(legal[pick], true), `"kind":"action"`
			result = engine.ApplyWithEvents(s, gd, legal[pick])
		} else {
			result = engine.AdvancePhase(s, gd)
		}
		emit(fmt.Sprintf(`"accepted":%t`, result.Accepted), action, counts[0],
			`"events":`+engine.CanonicalValue(eventTypes(result.Events), false),
			kind, fmt.Sprintf(`"legal":%d`, total), `"state":`+engine.CanonicalState(s), fmt.Sprintf(`"step":%d`, step))
	}
}
