package data

// Validation manifest gate and pack source (ADR-0028, T-DATA-035). Every loader entry point opens a packSource
// for its load root: the manifest entry of the root is verified file by file (hash), and every later read goes
// through the entry's listed set, so a loader never reads a file validate-spec has not validated. The manifest
// version picks the descriptor: v2 entries are keyed by pack and list the root's whole dependency closure, whose
// pack.json files resolve the load order; a v1 entry is keyed by expansion and is read through a synthesized
// legacy descriptor (the frozen provisional-v1 corpus, and canonical data until T-DATA-036 writes v2). Both run
// the same pipeline. Mirrors the manifest and pack-source half of impl/ts/src/data/index.ts.

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"github.com/zaibatsu/zaibatsu-go/internal/domain"
)

type manifestFile struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
}

// manifestEntry is one validated load root: keyed by pack (v2) or expansion (v1).
type manifestEntry struct {
	Pack      string         `json:"pack,omitempty"`
	Expansion string         `json:"expansion,omitempty"`
	Files     []manifestFile `json:"files"`
}

type validationManifest struct {
	ManifestVersion int             `json:"manifestVersion"`
	Entries         []manifestEntry `json:"entries"`
}

const manifestHint = "run `bun tools/validate-spec.ts` from the repo root"

// legacyPackGuard rejects a v1 manifest entry whose root directory holds a pack.json, so canonical data can never
// silently fall back to the legacy descriptor. It stays off until T-DATA-036 writes the v2 manifest (canonical data
// still carries pack.json files under a v1 manifest); the loader-case vectors force it on.
var legacyPackGuard = false

// legacyFiles are the files a synthesized v1 descriptor declares, by collection, when they exist.
var legacyFiles = []struct{ collection, name string }{
	{"blocks", "blocks.json"},
	{"pawns", "pawns.json"},
	{"cards", "action-cards.json"},
	{"mode", "mode.json"},
	{"controlCards", "control-cards.json"},
	{"threats", "threats.json"},
	{"missions", "missions.json"},
	{"modes", "modes.json"},
}

// sourcePath is one file a pack source reads: its manifest path (repository-relative, slash-separated) and its
// path on disk, which messages name.
type sourcePath struct {
	rel  string
	full string
}

// packSource reads the files of one load root through its verified manifest entry.
type packSource struct {
	specDataDir string
	repoRoot    string
	specRel     string // specDataDir relative to repoRoot, slash-separated (normally spec/data)
	root        string
	version     int
	listed      map[string]bool
	// paths holds each resolved pack's declared files by collection (filled by resolve).
	paths map[string]map[string]sourcePath
}

func sha256File(path string) (string, error) {
	content, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(content)
	return hex.EncodeToString(digest[:]), nil
}

func repoRootFromSpecDataDir(specDataDir string) string {
	return filepath.Dir(filepath.Dir(filepath.Clean(specDataDir)))
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// openPackSource verifies the manifest entry of root: the manifest exists and has version 1 or 2, an entry names
// the root (pack for v2, expansion for v1), and every listed file exists with its recorded hash.
func openPackSource(specDataDir, root string) (*packSource, error) {
	repoRoot := repoRootFromSpecDataDir(specDataDir)
	clean := filepath.Clean(specDataDir)
	src := &packSource{
		specDataDir: specDataDir,
		repoRoot:    repoRoot,
		specRel:     filepath.ToSlash(filepath.Join(filepath.Base(filepath.Dir(clean)), filepath.Base(clean))),
		root:        root,
		listed:      map[string]bool{},
		paths:       map[string]map[string]sourcePath{},
	}
	manifestPath := filepath.Join(repoRoot, "spec", "validation", "manifest.json")
	if _, err := os.Stat(manifestPath); err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("spec validation manifest is missing at %s; %s", manifestPath, manifestHint)
		}
		return nil, fmt.Errorf("stat %s: %w", manifestPath, err)
	}
	var manifest validationManifest
	if err := readJSON(manifestPath, &manifest); err != nil {
		return nil, err
	}
	if manifest.ManifestVersion != 1 && manifest.ManifestVersion != 2 {
		return nil, fmt.Errorf("unsupported spec validation manifest version %d; %s", manifest.ManifestVersion, manifestHint)
	}
	src.version = manifest.ManifestVersion
	var entry *manifestEntry
	for i := range manifest.Entries {
		key := manifest.Entries[i].Expansion
		if src.version == 2 {
			key = manifest.Entries[i].Pack
		}
		if key == root {
			entry = &manifest.Entries[i]
			break
		}
	}
	if entry == nil {
		if src.version == 2 {
			return nil, fmt.Errorf("spec validation manifest has no entry for pack %s; %s", root, manifestHint)
		}
		return nil, fmt.Errorf("spec validation manifest has no entry for expansion %s; %s", root, manifestHint)
	}
	for _, file := range entry.Files {
		target := filepath.Join(repoRoot, filepath.FromSlash(file.Path))
		if _, err := os.Stat(target); err != nil {
			if os.IsNotExist(err) {
				return nil, fmt.Errorf("validated spec file is missing: %s; %s", file.Path, manifestHint)
			}
			return nil, fmt.Errorf("stat %s: %w", target, err)
		}
		actual, err := sha256File(target)
		if err != nil {
			return nil, fmt.Errorf("hash %s: %w", target, err)
		}
		if actual != file.SHA256 {
			return nil, fmt.Errorf("spec validation manifest is stale for %s; expected %s, found %s; %s", file.Path, file.SHA256, actual, manifestHint)
		}
		src.listed[file.Path] = true
	}
	if legacyPackGuard && src.version == 1 && fileExists(filepath.Join(specDataDir, root, "pack.json")) {
		return nil, fmt.Errorf("spec validation manifest v1 cannot validate %s/%s/pack.json; %s", src.specRel, root, manifestHint)
	}
	return src, nil
}

// path returns the source path of a file under the spec/data directory, given as slash-separated parts.
func (s *packSource) path(parts ...string) sourcePath {
	rel := s.specRel
	for _, part := range parts {
		rel += "/" + part
	}
	return sourcePath{rel: rel, full: filepath.Join(append([]string{s.specDataDir}, parts...)...)}
}

// read returns a file's bytes; it fails closed for a file the root's manifest entry does not list.
func (s *packSource) read(path sourcePath) ([]byte, error) {
	if !s.listed[path.rel] {
		return nil, fmt.Errorf("pack %s: %s is not listed in its validation manifest entry; %s", s.root, path.rel, manifestHint)
	}
	raw, err := os.ReadFile(path.full)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path.full, err)
	}
	return raw, nil
}

// resolve returns the load order of the root. v2 reads every closure pack.json through the guard (a dependency
// whose pack.json does not exist is an unknown pack) and rejects a library root; v1 synthesizes the legacy
// descriptor: the root alone, declaring each legacy file of its directory that exists. The shared behaviours
// library, when it exists (the frozen corpus has none), is read as the root's behaviours source but left out of
// the descriptor's files, whose paths name files inside spec/data/<root>/ and so cannot name spec/data/shared/.
func (s *packSource) resolve() ([]Pack, error) {
	if s.version == 1 {
		pack := Pack{PackVersion: 1, ID: s.root, Name: s.root, Kind: PackKindBase, DependsOn: []string{}, legacy: true}
		paths := map[string]sourcePath{}
		if library := s.path(filepath.ToSlash(behavioursFile)); fileExists(library.full) {
			paths["behaviours"] = library
		}
		for _, file := range legacyFiles {
			if path := s.path(s.root, file.name); fileExists(path.full) {
				pack.Files.set(file.collection, &PackFile{Path: file.name})
				paths[file.collection] = path
			}
		}
		s.paths[s.root] = paths
		return []Pack{pack}, nil
	}
	decoded := map[string]Pack{}
	var readErr error
	lookup := func(id string) (Pack, bool) {
		if pack, ok := decoded[id]; ok {
			return pack, true
		}
		if readErr != nil {
			return Pack{ID: id}, true // stop the walk; the first read error is returned
		}
		descriptor := s.path(id, "pack.json")
		if !fileExists(descriptor.full) {
			return Pack{}, false
		}
		raw, err := s.read(descriptor)
		if err == nil {
			var pack Pack
			if pack, err = DecodePack(id, raw); err == nil {
				decoded[id] = pack
				return pack, true
			}
		}
		readErr = err
		return Pack{ID: id}, true
	}
	order, err := PackLoadOrder(s.root, lookup)
	if readErr != nil {
		return nil, readErr
	}
	if err != nil {
		return nil, err
	}
	if root := order[len(order)-1]; root.Kind == PackKindLibrary {
		return nil, fmt.Errorf("pack %s is a library and cannot be loaded as a game", root.ID)
	}
	for _, pack := range order {
		paths := map[string]sourcePath{}
		for _, collection := range PackCollections {
			if file := pack.Files.Get(collection); file != nil {
				paths[collection] = s.path(pack.ID, file.Path)
			}
		}
		s.paths[pack.ID] = paths
	}
	return order, nil
}

// decodeCollection decodes one declared file's bytes as raw record trees (json.Number kept, trailing data
// rejected): the mode file is its one tree; any other file is the list under its collection key (absent: empty).
func decodeCollection(raw []byte, full, collection string) ([]any, error) {
	tree, err := decodeRawTree(raw)
	if err != nil {
		return nil, fmt.Errorf("parse %s: %w", full, err)
	}
	if collection == "mode" {
		return []any{tree}, nil
	}
	object, ok := tree.(map[string]any)
	if !ok {
		return nil, fmt.Errorf("parse %s: the file must be a JSON object", full)
	}
	value, present := object[collection]
	if !present || value == nil {
		return []any{}, nil
	}
	list, ok := value.([]any)
	if !ok {
		return nil, fmt.Errorf("parse %s: \"%s\" must be a list of records", full, collection)
	}
	return list, nil
}

// readCollection reads one declared file through the guard as raw record trees (decodeCollection).
func (s *packSource) readCollection(path sourcePath, collection string) ([]any, error) {
	raw, err := s.read(path)
	if err != nil {
		return nil, err
	}
	return decodeCollection(raw, path.full, collection)
}

// records reads every declared file of the load order as raw trees, and parses each behaviours file strictly
// (parseBehaviours keeps its in-file duplicate message and the parse <path> prefix). libraries holds the parsed
// behaviours per pack in load order.
func (s *packSource) records(packs []Pack) (map[string]PackRecords, []map[string]behaviour, error) {
	records := map[string]PackRecords{}
	var libraries []map[string]behaviour
	for _, pack := range packs {
		own := PackRecords{}
		for _, collection := range PackCollections {
			path, ok := s.paths[pack.ID][collection]
			if !ok {
				continue
			}
			raw, err := s.read(path)
			if err != nil {
				return nil, nil, err
			}
			if collection == "behaviours" {
				library, err := parseBehaviours(raw)
				if err != nil {
					return nil, nil, fmt.Errorf("parse %s: %w", path.full, err)
				}
				libraries = append(libraries, library)
			}
			list, err := decodeCollection(raw, path.full, collection)
			if err != nil {
				return nil, nil, err
			}
			own[collection] = list
		}
		records[pack.ID] = own
	}
	return records, libraries, nil
}

// recordOrigin is where an emitted record was authored: a file record (its file and index) or an extend result
// (its pack.json and patch index). site is the record's path in that file, the prefix of behaviour-expansion sites.
type recordOrigin struct {
	path string
	site string
}

// origins returns the origin of every emitted record of a collection, in emission order (ComposePacks step 5): for
// each play pack, its file records, then its extend results in patch order.
func (s *packSource) origins(packs []Pack, records map[string]PackRecords, comp Composition, collection string) []recordOrigin {
	byID := map[string]Pack{}
	for _, pack := range packs {
		byID[pack.ID] = pack
	}
	out := []recordOrigin{}
	for _, id := range comp.PlayPacks {
		if path, ok := s.paths[id][collection]; ok {
			for index := range records[id][collection] {
				out = append(out, recordOrigin{path: path.full, site: fmt.Sprintf("%s[%d]", collection, index)})
			}
		}
		descriptor := s.path(id, "pack.json")
		for index, patch := range byID[id].Patches {
			if patch.Collection == collection {
				out = append(out, recordOrigin{path: descriptor.full, site: fmt.Sprintf("patches[%d].set", index)})
			}
		}
	}
	return out
}

type layoutsFile struct {
	Layouts []domain.BlockLayout `json:"layouts"`
}

// layouts reads block-layouts.json beside the pack directories through the guard. A v1 corpus that does not carry
// its own copy (spec/fixtures) uses the canonical spec/data layouts; a v2 source must carry it.
func (s *packSource) layouts() ([]domain.BlockLayout, error) {
	path := s.path("block-layouts.json")
	var lf layoutsFile
	switch {
	case fileExists(path.full):
		raw, err := s.read(path)
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &lf); err != nil {
			return nil, fmt.Errorf("parse %s: %w", path.full, err)
		}
	case s.version == 1:
		canonical, err := FindSpecDir()
		if err != nil {
			return nil, fmt.Errorf("block-layouts.json not found beside %s: %w", s.specDataDir, err)
		}
		path.full = filepath.Join(canonical, "block-layouts.json")
		if err := readJSON(path.full, &lf); err != nil {
			return nil, err
		}
	default:
		return nil, fmt.Errorf("pack %s: %s is missing", s.root, path.rel)
	}
	if len(lf.Layouts) == 0 {
		return nil, fmt.Errorf("%s declares no block layouts", path.full)
	}
	return lf.Layouts, nil
}

// ResolvePacks returns the load order the loaders use for root under the spec/data directory: the v2 dependency
// closure, or the synthesized legacy descriptor for a v1 manifest. Exported for tests and diagnostics.
func ResolvePacks(specDataDir, root string) ([]Pack, error) {
	src, err := openPackSource(specDataDir, root)
	if err != nil {
		return nil, err
	}
	return src.resolve()
}
