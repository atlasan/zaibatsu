// Package data loads the language-neutral game content from spec/data into
// domain types. It mirrors impl/ts/src/data. See DOCS/architecture.md.
package data

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

// FindSpecDir walks up from the current working directory to locate the repo's
// spec/data directory, so tests and the demo work regardless of where they run.
func FindSpecDir() (string, error) {
	dir, err := os.Getwd()
	if err != nil {
		return "", err
	}
	for {
		candidate := filepath.Join(dir, "spec", "data")
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			return candidate, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", fmt.Errorf("could not locate spec/data above working directory")
		}
		dir = parent
	}
}

func readJSON(path string, v any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("read %s: %w", path, err)
	}
	if err := json.Unmarshal(b, v); err != nil {
		return fmt.Errorf("parse %s: %w", path, err)
	}
	return nil
}

// Load reads the game data of a load root pack (e.g. "speedrunners") from the given spec/data directory, in the
// given mode (default: the root's default mode). It is the one pack pipeline (ADR-0028, T-DATA-035): verify the
// root's manifest entry, resolve the load order (the v2 dependency closure, or the legacy descriptor of a v1
// manifest), read every declared file through the manifest guard, compose the selected mode's play set, expand
// behaviour references on the raw trees, decode, resolve block layouts and validate. Mirrors loadGameData.
func Load(specDataDir, pack string, modeID ...string) (*domain.GameData, error) {
	mode := ""
	if len(modeID) > 0 {
		mode = modeID[0]
	}
	src, err := openPackSource(specDataDir, pack)
	if err != nil {
		return nil, err
	}
	packs, err := src.resolve()
	if err != nil {
		return nil, err
	}
	records, libraries, err := src.records(packs)
	if err != nil {
		return nil, err
	}
	comp, err := ComposePacks(packs, records, mode)
	if err != nil {
		return nil, err
	}
	// The play set must declare the collections an executable game needs; say which packs it plays.
	for _, collection := range []string{"blocks", "pawns", "cards"} {
		if len(comp.Collections[collection]) == 0 {
			id, _ := packRecordID(comp.Mode)
			return nil, fmt.Errorf("mode \"%s\" plays packs %s but none declares %s", id, strings.Join(comp.PlayPacks, ", "), collection)
		}
	}
	// Behaviours are expanded on the raw trees and not kept: GameData never holds a {use} reference.
	library := behaviourLibrary(libraries)
	gd := &domain.GameData{}
	if err := remarshal(comp.Mode, &gd.Mode); err != nil {
		id, _ := packRecordID(comp.Mode)
		return nil, fmt.Errorf("parse mode \"%s\": %w", id, err)
	}
	lent := map[string][]recordOrigin{}
	for _, collection := range []string{"blocks", "pawns", "cards", "controlCards", "threats", "missions"} {
		list, from := comp.Collections[collection], src.origins(packs, records, comp, collection)
		if comp.Collections[collection], lent[collection], err = lentRecords(gd.Mode, collection, list, from); err != nil {
			return nil, err
		}
	}
	origins := func(collection string) []recordOrigin { return lent[collection] }
	if gd.Blocks, err = decodeRecords[domain.Block](comp.Collections["blocks"], origins("blocks"), "blocks", library); err != nil {
		return nil, err
	}
	if gd.Pawns, err = decodeRecords[domain.Pawn](comp.Collections["pawns"], origins("pawns"), "pawns", library); err != nil {
		return nil, err
	}
	if gd.Cards, err = decodeRecords[domain.ActionCard](comp.Collections["cards"], origins("cards"), "cards", library); err != nil {
		return nil, err
	}
	if gd.ControlCards, err = decodeRecords[domain.ControlCard](comp.Collections["controlCards"], origins("controlCards"), "controlCards", library); err != nil {
		return nil, err
	}
	if gd.Threats, err = decodeRecords[domain.Threat](comp.Collections["threats"], origins("threats"), "threats", library); err != nil {
		return nil, err
	}
	if gd.Missions, err = decodeRecords[domain.MissionCard](comp.Collections["missions"], origins("missions"), "missions", library); err != nil {
		return nil, err
	}
	gd.Modes = make([]domain.Mode, 0, len(comp.Modes))
	for _, tree := range comp.Modes {
		var m domain.Mode
		if err := remarshal(tree, &m); err != nil {
			id, _ := packRecordID(tree)
			return nil, fmt.Errorf("parse mode \"%s\": %w", id, err)
		}
		gd.Modes = append(gd.Modes, m)
	}
	if len(gd.Modes) == 0 {
		gd.Modes = []domain.Mode{gd.Mode}
	}
	gd.Blocks = playedCores(gd.Blocks, gd.Mode)
	layouts, err := src.layouts()
	if err != nil {
		return nil, err
	}
	gd.Layouts = layouts
	// Check each block against its declared layout and fill the derived
	// cross-edge boundary map from that layout's entrance mapping.
	if err := domain.ResolveBlockLayouts(gd.Blocks, gd.Layouts); err != nil {
		return nil, err
	}
	if err := validate(gd); err != nil {
		return nil, err
	}
	return gd, nil
}

// lentRecords keeps the records each pack lends to the mode; a pack without a component list lends all of them.
func lentRecords(mode domain.Mode, collection string, list []any, from []recordOrigin) ([]any, []recordOrigin, error) {
	for pack, parts := range mode.Components {
		for _, id := range parts[collection] {
			found := false
			for i, record := range list {
				own, _ := packRecordID(record)
				found = found || own == id && from[i].pack == pack
			}
			if !found {
				return nil, nil, fmt.Errorf("mode %q lists unknown %s component %s/%s", mode.ID, collection, pack, id)
			}
		}
	}
	records, origins := []any{}, []recordOrigin{}
	for i, record := range list {
		id, _ := packRecordID(record)
		if parts, limited := mode.Components[from[i].pack]; !limited || slices.Contains(parts[collection], id) {
			records, origins = append(records, record), append(origins, from[i])
		}
	}
	return records, origins, nil
}

// playedCores keeps the Central Cores a mode names; a mode that names none plays every Core of its packs.
func playedCores(blocks []domain.Block, mode domain.Mode) []domain.Block {
	if mode.CentralCores == nil {
		return blocks
	}
	out := make([]domain.Block, 0, len(blocks))
	for _, block := range blocks {
		if !block.IsCentralCore || slices.Contains(mode.CentralCores, block.ID) {
			out = append(out, block)
		}
	}
	return out
}

// remarshal decodes a raw tree into a typed value through its JSON encoding.
func remarshal(tree any, into any) error {
	raw, err := json.Marshal(tree)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, into)
}

// decodeRecords expands the behaviour references of blocks and cards (each at its origin's site) and decodes the
// records one by one into the collection's domain type; the result is never nil. Errors name the origin file:
// "expand <path>: ..." or "parse <path>: ...".
func decodeRecords[T any](records []any, origins []recordOrigin, collection string, library map[string]behaviour) ([]T, error) {
	if len(origins) != len(records) {
		return nil, fmt.Errorf("compose %s: %d records but %d origins", collection, len(records), len(origins))
	}
	out := make([]T, 0, len(records))
	for index, tree := range records {
		origin := origins[index]
		expanded, err := expandRecordRefs(collection, tree, library, origin.site)
		if err != nil {
			return nil, fmt.Errorf("expand %s: %w", origin.path, err)
		}
		var record T
		if err := remarshal(expanded, &record); err != nil {
			return nil, fmt.Errorf("parse %s: %w", origin.path, err)
		}
		out = append(out, record)
	}
	return out, nil
}

// LoadDefault locates spec/data and loads the given pack.
func LoadDefault(pack string) (*domain.GameData, error) {
	dir, err := FindSpecDir()
	if err != nil {
		return nil, err
	}
	return Load(dir, pack)
}

// LoadThreats returns the threats available to a load root: the threats files of its whole closure (availability,
// not play), in load order. regression reads the frozen provisional-v1 corpus.
func LoadThreats(pack string, regression ...bool) ([]domain.Threat, error) {
	dir, err := FindSpecDir()
	if err != nil {
		return nil, err
	}
	if len(regression) > 0 && regression[0] {
		dir = filepath.Join(dir, "..", "fixtures", "provisional-v1", "spec", "data")
	}
	return LoadThreatsFrom(dir, pack)
}

// LoadThreatsFrom is LoadThreats for a given spec/data directory. Threat ids are unique across the closure; a
// closure in which no pack declares threats is an error. Mirrors loadThreatsFrom.
func LoadThreatsFrom(specDataDir, pack string) ([]domain.Threat, error) {
	src, err := openPackSource(specDataDir, pack)
	if err != nil {
		return nil, err
	}
	packs, err := src.resolve()
	if err != nil {
		return nil, err
	}
	var trees []any
	var origins []recordOrigin
	owners := map[string]int{}
	declared := false
	for at, member := range packs {
		path, ok := src.paths[member.ID]["threats"]
		if !ok {
			continue
		}
		declared = true
		list, err := src.readCollection(path, "threats")
		if err != nil {
			return nil, err
		}
		for index, tree := range list {
			id, ok := packRecordID(tree)
			if !ok {
				return nil, fmt.Errorf("pack %s threats record %d has no id", member.ID, index)
			}
			if prior, ok := owners[id]; ok {
				if prior == at {
					return nil, fmt.Errorf("duplicate threats id \"%s\" in pack %s", id, member.ID)
				}
				return nil, fmt.Errorf("duplicate threats id \"%s\" in packs %s and %s", id, packs[prior].ID, member.ID)
			}
			owners[id] = at
			trees = append(trees, tree)
			origins = append(origins, recordOrigin{path: path.full, site: fmt.Sprintf("threats[%d]", index)})
		}
	}
	if !declared {
		return nil, fmt.Errorf("pack %s declares no threats in its packs", pack)
	}
	return decodeRecords[domain.Threat](trees, origins, "threats", nil)
}

// LoadMode selects a validated mode of a load root and recomposes its play set: the mode's expansions decide which
// packs' records are in play. The official default stays the root's defaultMode.
func LoadMode(pack, modeID string) (*domain.GameData, error) {
	if modeID == "" {
		return nil, fmt.Errorf("unknown mode \"%s\"", modeID)
	}
	dir, err := FindSpecDir()
	if err != nil {
		return nil, err
	}
	return Load(dir, pack, modeID)
}

// validate performs light structural checks the loader guarantees to the engine.
func validate(gd *domain.GameData) error {
	if len(gd.Blocks) == 0 {
		return fmt.Errorf("no blocks loaded")
	}
	cores := 0
	for _, b := range gd.Blocks {
		if b.IsCentralCore {
			cores++
		}
	}
	wanted := 1
	if gd.Mode.CentralCores != nil {
		wanted = len(gd.Mode.CentralCores)
	}
	if cores != wanted {
		if wanted == 1 {
			return fmt.Errorf("expected exactly one Central Core block, found %d", cores)
		}
		return fmt.Errorf("expected %d Central Core blocks, found %d", wanted, cores)
	}
	starters := 0
	for _, p := range gd.Pawns {
		if p.IsStarter {
			starters++
		}
	}
	if starters == 0 {
		return fmt.Errorf("no starter pawns found")
	}
	if len(gd.Cards) == 0 {
		return fmt.Errorf("no action cards loaded")
	}
	if gd.Mode.ID == "" {
		return fmt.Errorf("mode has no id")
	}
	return nil
}
