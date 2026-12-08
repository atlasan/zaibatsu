// Package datatest builds temporary repositories for loader tests (ADR-0028, T-DATA-035): copies of canonical spec
// data and validation manifests derived from the pack.json files the way tools/validate-spec.ts derives them, so a
// test can load packs under a v2 or v1 manifest without touching spec/validation/manifest.json. It reads pack.json
// leniently and never imports the data package, so data's own tests can use it. Test support only; mirrors
// impl/ts/test/pack-repo.ts.
package datatest

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"testing"
)

const (
	packSchemaPath = "spec/schema/pack.schema.json"
	layoutsPath    = "spec/data/block-layouts.json"
	layoutSchema   = "spec/schema/block-layout.schema.json"
	behavioursPath = "spec/data/shared/behaviours.json"
)

// RepoRoot returns the repository root above the working directory (the first directory holding spec/data).
func RepoRoot(t testing.TB) string {
	t.Helper()
	dir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	for {
		if info, err := os.Stat(filepath.Join(dir, "spec", "data")); err == nil && info.IsDir() {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			t.Fatal("could not locate spec/data above the working directory")
		}
		dir = parent
	}
}

// copyFile copies one file, creating its directory.
func copyFile(t testing.TB, from, to string) {
	t.Helper()
	raw, err := os.ReadFile(from)
	if err != nil {
		t.Fatal(err)
	}
	WriteFile(t, to, raw)
}

// WriteFile writes a file, creating its directory.
func WriteFile(t testing.TB, path string, raw []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		t.Fatal(err)
	}
}

// TempRepo returns a temporary repository root holding copies of the canonical spec/schema/*.json files and
// spec/data/block-layouts.json, and nothing else.
func TempRepo(t testing.TB) string {
	t.Helper()
	canonical := RepoRoot(t)
	root := t.TempDir()
	schemas, err := filepath.Glob(filepath.Join(canonical, "spec", "schema", "*.json"))
	if err != nil {
		t.Fatal(err)
	}
	for _, schema := range schemas {
		copyFile(t, schema, filepath.Join(root, "spec", "schema", filepath.Base(schema)))
	}
	copyFile(t, filepath.Join(canonical, filepath.FromSlash(layoutsPath)), filepath.Join(root, filepath.FromSlash(layoutsPath)))
	return root
}

// CopyCanonical returns TempRepo plus a copy of every canonical pack directory (spec/data/<id>/*), with no manifest.
func CopyCanonical(t testing.TB) string {
	t.Helper()
	canonical := RepoRoot(t)
	root := TempRepo(t)
	dirs, err := os.ReadDir(filepath.Join(canonical, "spec", "data"))
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range dirs {
		if !dir.IsDir() {
			continue
		}
		files, err := os.ReadDir(filepath.Join(canonical, "spec", "data", dir.Name()))
		if err != nil {
			t.Fatal(err)
		}
		for _, file := range files {
			if !file.IsDir() {
				copyFile(t, filepath.Join(canonical, "spec", "data", dir.Name(), file.Name()), filepath.Join(root, "spec", "data", dir.Name(), file.Name()))
			}
		}
	}
	return root
}

// descriptor is the lenient view of a pack.json the manifest derivation needs.
type descriptor struct {
	DependsOn []string `json:"dependsOn"`
	Files     map[string]struct {
		Path   string `json:"path"`
		Schema string `json:"schema"`
	} `json:"files"`
	Patches []struct {
		Collection string `json:"collection"`
	} `json:"patches"`
}

// packDirs lists the directories of spec/data holding a pack.json, by id (directory name).
func packDirs(t testing.TB, root string) map[string]descriptor {
	t.Helper()
	out := map[string]descriptor{}
	dirs, err := os.ReadDir(filepath.Join(root, "spec", "data"))
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range dirs {
		raw, err := os.ReadFile(filepath.Join(root, "spec", "data", dir.Name(), "pack.json"))
		if !dir.IsDir() || err != nil {
			continue
		}
		var pack descriptor
		_ = json.Unmarshal(raw, &pack) // an undecodable pack.json is still listed; the loader reports it
		out[dir.Name()] = pack
	}
	return out
}

// closure is the depth-first post-order over dependsOn in declared order (root last), skipping unknown packs and
// back-edges.
func closure(packs map[string]descriptor, root string) []string {
	var order []string
	state := map[string]int{} // 1 visiting, 2 done
	var visit func(id string)
	visit = func(id string) {
		pack, ok := packs[id]
		if !ok || state[id] != 0 {
			return
		}
		state[id] = 1
		for _, dependency := range pack.DependsOn {
			visit(dependency)
		}
		state[id] = 2
		order = append(order, id)
	}
	visit(root)
	return order
}

// entry hashes the given repository paths into one manifest entry (deduplicated, sorted); ok is false when a path
// does not exist (tools/validate-spec.ts writes no entry then either).
func entry(t testing.TB, root, keyName, key string, paths []string) (map[string]any, bool) {
	t.Helper()
	sort.Strings(paths)
	paths = slices.Compact(paths)
	files := make([]map[string]string, 0, len(paths))
	for _, path := range paths {
		raw, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(path)))
		if err != nil {
			return nil, false
		}
		digest := sha256.Sum256(raw)
		files = append(files, map[string]string{"path": path, "sha256": hex.EncodeToString(digest[:])})
	}
	return map[string]any{keyName: key, "files": files}, true
}

func writeManifest(t testing.TB, root string, version int, entries []map[string]any) {
	t.Helper()
	raw, err := json.MarshalIndent(map[string]any{"manifestVersion": version, "generatedBy": "datatest", "entries": entries}, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	WriteFile(t, filepath.Join(root, "spec", "validation", "manifest.json"), raw)
}

// WriteManifestV2 writes spec/validation/manifest.json v2 for every spec/data/<id>/pack.json under root: one entry
// per pack keyed pack, listing pack.schema.json and, for each pack of its closure, its pack.json, its declared files
// and their schemas, plus the layout registry and its schema when a closure pack declares blocks or extends one.
func WriteManifestV2(t testing.TB, root string) {
	t.Helper()
	packs := packDirs(t, root)
	ids := make([]string, 0, len(packs))
	for id := range packs {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	entries := []map[string]any{}
	for _, id := range ids {
		paths := []string{packSchemaPath}
		blocks := false
		for _, member := range closure(packs, id) {
			pack := packs[member]
			paths = append(paths, "spec/data/"+member+"/pack.json")
			for collection, file := range pack.Files {
				paths = append(paths, "spec/data/"+member+"/"+file.Path)
				if file.Schema != "" {
					paths = append(paths, file.Schema)
				}
				blocks = blocks || collection == "blocks"
			}
			for _, patch := range pack.Patches {
				blocks = blocks || patch.Collection == "blocks"
			}
		}
		if blocks {
			paths = append(paths, layoutsPath, layoutSchema)
		}
		if e, ok := entry(t, root, "pack", id, paths); ok {
			entries = append(entries, e)
		}
	}
	writeManifest(t, root, 2, entries)
}

// WriteManifestV1 writes spec/validation/manifest.json v1 with one entry keyed expansion per given directory,
// listing its *.json files except pack.json, plus the shared behaviours file and the layout registry when present:
// what the synthesized legacy descriptor reads.
func WriteManifestV1(t testing.TB, root string, dirs ...string) {
	t.Helper()
	entries := []map[string]any{}
	for _, dir := range dirs {
		var paths []string
		files, _ := filepath.Glob(filepath.Join(root, "spec", "data", dir, "*.json"))
		for _, file := range files {
			if filepath.Base(file) != "pack.json" {
				paths = append(paths, "spec/data/"+dir+"/"+filepath.Base(file))
			}
		}
		for _, optional := range []string{behavioursPath, layoutsPath} {
			if _, err := os.Stat(filepath.Join(root, filepath.FromSlash(optional))); err == nil {
				paths = append(paths, optional)
			}
		}
		if e, ok := entry(t, root, "expansion", dir, paths); ok {
			entries = append(entries, e)
		}
	}
	writeManifest(t, root, 1, entries)
}

// Unlist removes a repository path from every entry of root's manifest.
func Unlist(t testing.TB, root, path string) {
	t.Helper()
	manifestPath := filepath.Join(root, "spec", "validation", "manifest.json")
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		t.Fatal(err)
	}
	var manifest map[string]any
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	for _, item := range manifest["entries"].([]any) {
		e := item.(map[string]any)
		files := []any{}
		for _, file := range e["files"].([]any) {
			if file.(map[string]any)["path"] != path {
				files = append(files, file)
			}
		}
		e["files"] = files
	}
	if raw, err = json.MarshalIndent(manifest, "", "  "); err != nil {
		t.Fatal(err)
	}
	WriteFile(t, manifestPath, raw)
}

// SpecData returns root's spec/data directory.
func SpecData(root string) string {
	return filepath.Join(root, "spec", "data")
}

// RemovePackDescriptors deletes every spec/data/<id>/pack.json under root (a pre-pack layout for v1 manifests).
func RemovePackDescriptors(t testing.TB, root string) {
	t.Helper()
	files, _ := filepath.Glob(filepath.Join(root, "spec", "data", "*", "pack.json"))
	for _, file := range files {
		if err := os.Remove(file); err != nil {
			t.Fatal(err)
		}
	}
}
