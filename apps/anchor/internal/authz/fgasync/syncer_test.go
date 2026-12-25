package fgasync_test

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"sync"
	"testing"
	"time"

	openfgav1 "github.com/openfga/api/proto/openfga/v1"
	"github.com/openfga/language/pkg/go/transformer"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"anchor/internal/authz/fga"
	"anchor/internal/authz/fga/fgatest"
	"anchor/internal/authz/fgasync"
	"anchor/internal/authz/fgasync/fgasynctest"
	"anchor/internal/events"
)

// The tests sync a toy domain: documents and their owners, in product
// prod_docs. docOwners is its source, keyed by document.

const (
	productID     = "prod_docs"
	docChanged    = events.Type("doc.changed")
	modelChanged  = events.Type("model.changed")
	fieldDocID    = "doc_id"
	ownersModel   = "model\n  schema 1.1\ntype user\ntype doc\n  relations\n    define owner: [user]\n"
	ownersEditors = ownersModel + "    define editor: [user]\n"
)

// docs is the source of truth: each document's owners and editors, per
// Product. Only a model that defines editor takes the editors.
type docs struct {
	mu      sync.Mutex
	owners  map[string]map[string][]string
	editors map[string]map[string][]string
	// during runs inside Desired, to land a write in the middle of a sync.
	during func()
	// onStored runs once, at the start of the next Stored: inside the key's
	// lock, after Desired read the rows and before the store is read.
	onStored func(ctx context.Context)
	// onKeys runs once, when the next whole-Product sync lists the keys,
	// outside any lock.
	onKeys func()
	// onBulkRead runs once, right after DesiredByKey read the rows. It may set
	// the hook of the next one.
	onBulkRead func()
	failOn     string
	// failDoc fails the per-key read of one document.
	failDoc string
}

func (d *docs) setEditors(doc string, editors ...string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.editors[productID] == nil {
		d.editors[productID] = map[string][]string{}
	}
	d.editors[productID][doc] = editors
}

// take returns the hook and clears it, so a sync the hook runs does not run it again.
func take[T any](d *docs, hook *T) T {
	d.mu.Lock()
	defer d.mu.Unlock()
	taken := *hook
	var zero T
	*hook = zero
	return taken
}

func (d *docs) set(productID, doc string, owners ...string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.owners[productID] == nil {
		d.owners[productID] = map[string][]string{}
	}
	if owners == nil {
		delete(d.owners[productID], doc)
		return
	}
	d.owners[productID][doc] = owners
}

type docOwners struct{ docs *docs }

func (docOwners) Name() string { return "doc_owners" }

func (docOwners) Stale(event events.Event) ([]string, error) {
	if event.Type != docChanged {
		return nil, nil
	}
	return []string{event.Data[fieldDocID]}, nil
}

func (p docOwners) Keys(_ context.Context, productID string) ([]string, error) {
	if hook := take(p.docs, &p.docs.onKeys); hook != nil {
		hook()
	}
	p.docs.mu.Lock()
	defer p.docs.mu.Unlock()
	var keys []string
	for doc := range p.docs.owners[productID] {
		keys = append(keys, doc)
	}
	slices.Sort(keys)
	return keys, nil
}

func (p docOwners) Desired(_ context.Context, productID, doc string) ([]fga.Tuple, error) {
	if p.docs.during != nil {
		during := p.docs.during
		p.docs.during = nil
		during()
	}
	if productID == p.docs.failOn || doc == p.docs.failDoc {
		return nil, errors.New("tables unreachable")
	}
	p.docs.mu.Lock()
	defer p.docs.mu.Unlock()
	return p.docs.implied(productID, doc), nil
}

func (p docOwners) DesiredByKey(_ context.Context, productID string) (map[string][]fga.Tuple, error) {
	if productID == p.docs.failOn {
		return nil, errors.New("tables unreachable")
	}
	p.docs.mu.Lock()
	byDoc := map[string][]fga.Tuple{}
	for doc := range p.docs.owners[productID] {
		byDoc[doc] = p.docs.implied(productID, doc)
	}
	p.docs.mu.Unlock()
	if hook := take(p.docs, &p.docs.onBulkRead); hook != nil {
		hook()
	}
	return byDoc, nil
}

// implied is what a document's rows imply; the caller holds the mutex.
func (d *docs) implied(productID, doc string) []fga.Tuple {
	var tuples []fga.Tuple
	for _, owner := range d.owners[productID][doc] {
		tuples = append(tuples, owns(doc, owner))
	}
	for _, editor := range d.editors[productID][doc] {
		tuples = append(tuples, edits(doc, editor))
	}
	return tuples
}

func (p docOwners) Stored(ctx context.Context, store fga.Reader, doc string) ([]fga.Tuple, error) {
	if hook := take(p.docs, &p.docs.onStored); hook != nil {
		hook(ctx)
	}
	return store.Read(ctx, fga.Filter{Object: fga.Ref("doc", doc)})
}

func owns(doc, user string) fga.Tuple {
	return fga.Tuple{Object: fga.Ref("doc", doc), Relation: "owner", User: fga.Ref("user", user)}
}

func edits(doc, user string) fga.Tuple {
	return fga.Tuple{Object: fga.Ref("doc", doc), Relation: "editor", User: fga.Ref("user", user)}
}

// hookedEngine counts the reads, and runs a hook once, before the next write reaches the store: a
// change that lands after a sync's last check and before its write.
type hookedEngine struct {
	fga.Engine
	mu          sync.Mutex
	beforeWrite func(ctx context.Context)
	reads       int
}

func (e *hookedEngine) Read(ctx context.Context, req *openfgav1.ReadRequest) (*openfgav1.ReadResponse, error) {
	e.mu.Lock()
	e.reads++
	e.mu.Unlock()
	return e.Engine.Read(ctx, req)
}

// takeReads returns how many reads reached the store since the last call.
func (e *hookedEngine) takeReads() int {
	e.mu.Lock()
	defer e.mu.Unlock()
	reads := e.reads
	e.reads = 0
	return reads
}

func (e *hookedEngine) Write(ctx context.Context, req *openfgav1.WriteRequest) (*openfgav1.WriteResponse, error) {
	e.mu.Lock()
	hook := e.beforeWrite
	e.beforeWrite = nil
	e.mu.Unlock()
	if hook != nil {
		hook(ctx)
	}
	return e.Engine.Write(ctx, req)
}

func (e *hookedEngine) onNextWrite(hook func(ctx context.Context)) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.beforeWrite = hook
}

// models serves one DSL for every Product and counts compilations.
type models struct {
	mu       sync.Mutex
	version  string
	dsl      string
	compiles int
}

func (m *models) Model(_ context.Context, _ string) (fgasync.Model, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	dsl := m.dsl
	ver := m.version
	return fgasync.Model{Version: ver, Hash: dsl, Compile: func() (*openfgav1.AuthorizationModel, error) {
		m.mu.Lock()
		m.compiles++
		m.mu.Unlock()
		return transformer.TransformDSLToProto(dsl)
	}}, nil
}

type world struct {
	syncer *fgasync.Syncer
	marker *fgasync.Marker
	docs   *docs
	models *models
	repo   *fgasynctest.Repository
	locker *fgasynctest.Locker
	stores *fgasynctest.Stores
	engine fga.Engine
	// writes is the engine the syncer writes through.
	writes *hookedEngine
}

func givenWorld(t *testing.T) world {
	t.Helper()
	engine := fgatest.NewEngine(t)
	w := world{
		docs:   &docs{owners: map[string]map[string][]string{}, editors: map[string]map[string][]string{}},
		models: &models{dsl: ownersModel},
		repo:   fgasynctest.NewRepository(time.Now),
		locker: fgasynctest.NewLocker(),
		stores: fgasynctest.NewStores(engine),
		engine: engine,
		writes: &hookedEngine{Engine: engine},
	}
	w.repo.AddProduct(productID)
	m, err := fgasync.New(fgasync.Deps{
		Engines: fgasynctest.Engines{Engine: w.writes}, Stores: w.stores, Repository: w.repo, Locker: w.locker,
		Models: w.models, Sources: []fgasync.Source{docOwners{docs: w.docs}}, Logger: slog.New(slog.DiscardHandler),
	})
	require.NoError(t, err)
	w.syncer = m
	w.marker, err = fgasync.NewMarker(
		w.repo,
		[]fgasync.Source{docOwners{docs: w.docs}},
		func(event events.Event) bool {
			return event.Type == modelChanged
		},
	)
	require.NoError(t, err)
	return w
}

func (w world) changeDoc(ctx context.Context, t *testing.T, productID, doc string, owners ...string) {
	t.Helper()
	w.docs.set(productID, doc, owners...)
	require.NoError(t, w.marker.ObserveTx(ctx, events.Event{
		Type: docChanged, ProductID: productID, Data: events.Data{fieldDocID: doc},
	}))
}

func (w world) stored(t *testing.T, productID string) []fga.Tuple {
	t.Helper()
	tuples, err := w.stores.Store(t, w.repo, productID).Read(t.Context(), fga.Filter{})
	require.NoError(t, err)
	fga.Sort(tuples)
	return tuples
}

func readmeScope() fgasync.Scope {
	return fgasync.Scope{ProductID: productID, Source: "doc_owners", Key: "readme"}
}

func TestSync(t *testing.T) {
	t.Run("A key's sync writes what the key implies and clears its mark", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana", "bob")

		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))

		assert.Equal(t, []fga.Tuple{owns("readme", "ana"), owns("readme", "bob")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A key's sync deletes what the key no longer implies", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana", "bob")
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		w.changeDoc(t.Context(), t, productID, "readme", "bob")

		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))

		assert.Equal(t, []fga.Tuple{owns("readme", "bob")}, w.stored(t, productID))
	})

	t.Run("A key's sync leaves the tuples of other keys alone", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.changeDoc(t.Context(), t, productID, "notes", "bob")
		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))
		w.changeDoc(t.Context(), t, productID, "readme")

		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))

		assert.Equal(t, []fga.Tuple{owns("notes", "bob")}, w.stored(t, productID))
	})

	t.Run("A write landing during a sync keeps its mark for the next sync", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.docs.during = func() { w.changeDoc(t.Context(), t, productID, "readme", "ana", "carol") }

		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))

		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		assert.Equal(t, []fga.Tuple{owns("readme", "ana"), owns("readme", "carol")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("Every key of a source includes a key only its mark still names", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.changeDoc(t.Context(), t, productID, "notes", "bob")
		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))
		w.changeDoc(t.Context(), t, productID, "notes")

		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.Scope{
			ProductID: productID, Source: "doc_owners", Key: fgasync.EveryKey,
		}))

		assert.Equal(t, []fga.Tuple{owns("readme", "ana")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A mark of a source that no longer exists syncs the whole Product and goes", func(t *testing.T) {
		w := givenWorld(t)
		w.docs.set(productID, "readme", "ana")
		gone := fgasync.Scope{ProductID: productID, Source: "renamed_away", Key: "x"}
		require.NoError(t, w.repo.Mark(t.Context(), gone))

		require.NoError(t, w.syncer.Sync(t.Context(), gone))

		assert.Equal(t, []fga.Tuple{owns("readme", "ana")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A sync waits for a busy lock, then fails and keeps its mark", func(t *testing.T) {
		w := givenWorld(t)
		w.syncer.ShortenLockWait(20 * time.Millisecond)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		require.True(t, w.locker.Hold(productID))

		err := w.syncer.Sync(t.Context(), readmeScope())

		require.ErrorIs(t, err, fgasync.ErrLockBusy)
		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
	})

	t.Run("Another key syncs while one key is busy, and the busy key waits", func(t *testing.T) {
		w := givenWorld(t)
		w.syncer.ShortenLockWait(20 * time.Millisecond)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.changeDoc(t.Context(), t, productID, "notes", "bob")
		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))
		w.changeDoc(t.Context(), t, productID, "readme", "carol")
		w.changeDoc(t.Context(), t, productID, "notes", "dan")
		require.True(t, w.locker.HoldKey(productID, "doc_owners:readme"))
		defer w.locker.ReleaseKey(productID, "doc_owners:readme")

		notesErr := w.syncer.Sync(t.Context(), fgasync.Scope{ProductID: productID, Source: "doc_owners", Key: "notes"})
		readmeErr := w.syncer.Sync(t.Context(), readmeScope())

		require.NoError(t, notesErr)
		require.ErrorIs(t, readmeErr, fgasync.ErrLockBusy)
		assert.Equal(t, []fga.Tuple{owns("notes", "dan"), owns("readme", "ana")}, w.stored(t, productID))
		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
	})
}

// manyDocs is large enough that a read or a lock per key stands out from the
// pages of one read of the whole store.
const manyDocs = 300

func givenManyDocsInStep(t *testing.T) world {
	t.Helper()
	w := givenWorld(t)
	for i := range manyDocs {
		w.docs.set(productID, fmt.Sprintf("doc%03d", i), "ana")
	}
	require.NoError(t, w.syncer.Reconcile(t.Context(), productID))
	require.Len(t, w.stored(t, productID), manyDocs)
	return w
}

// The cost of a whole-Product sync follows what differs, not what exists.
func TestWholeSyncCost(t *testing.T) {
	const wholeReads = manyDocs / 10

	t.Run("A whole-Product sync locks and reads only the keys that differ", func(t *testing.T) {
		w := givenManyDocsInStep(t)
		w.changeDoc(t.Context(), t, productID, "doc007", "bob")
		w.changeDoc(t.Context(), t, productID, "doc008")
		locks := w.locker.KeyLocks()
		w.writes.takeReads()

		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))

		assert.Equal(t, 2, w.locker.KeyLocks()-locks, "the changed key and the deleted one")
		assert.Less(t, w.writes.takeReads(), wholeReads)
		stored := w.stored(t, productID)
		assert.Len(t, stored, manyDocs-1)
		assert.Contains(t, stored, owns("doc007", "bob"))
		assert.NotContains(t, stored, owns("doc007", "ana"))
		assert.NotContains(t, stored, owns("doc008", "ana"))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A reconcile of a store in step locks no key", func(t *testing.T) {
		w := givenManyDocsInStep(t)
		locks := w.locker.KeyLocks()
		w.writes.takeReads()

		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))

		assert.Zero(t, w.locker.KeyLocks()-locks)
		assert.Less(t, w.writes.takeReads(), wholeReads)
	})

	t.Run("The first rebuild of a store locks no key", func(t *testing.T) {
		w := givenManyDocsInStep(t)

		assert.Zero(t, w.locker.KeyLocks())
		assert.Less(t, w.writes.takeReads(), wholeReads)
	})
}

// A whole-Product sync compares the store with one read of the tables, so
// writes land between that read and the sync's end.
func TestWholeSyncRaces(t *testing.T) {
	whole := fgasync.WholeProduct(productID)
	givenDocs := func(t *testing.T) world {
		t.Helper()
		w := givenWorld(t)
		w.syncer.ShortenLockWait(20 * time.Millisecond)
		w.docs.set(productID, "notes", "bob")
		w.docs.set(productID, "readme", "ana")
		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))
		return w
	}

	t.Run("A key changed after the bulk read keeps its mark, and the next sync writes it", func(t *testing.T) {
		w := givenDocs(t)
		// The key already has a mark the sync read: the change gives it a newer revision.
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.docs.onBulkRead = func() { w.changeDoc(t.Context(), t, productID, "readme", "carol") }

		require.NoError(t, w.syncer.Sync(t.Context(), whole))

		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		assert.Contains(t, w.stored(t, productID), owns("readme", "ana"))
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		assert.Equal(t, []fga.Tuple{owns("notes", "bob"), owns("readme", "carol")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A key changed and synced after the bulk read keeps the newer tuples", func(t *testing.T) {
		w := givenDocs(t)
		w.changeDoc(t.Context(), t, productID, "readme", "bob")
		w.docs.onBulkRead = func() {
			w.changeDoc(t.Context(), t, productID, "readme", "carol")
			require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		}

		require.NoError(t, w.syncer.Sync(t.Context(), whole))

		assert.Equal(t, []fga.Tuple{owns("notes", "bob"), owns("readme", "carol")}, w.stored(t, productID),
			"the sync must read the key again under its lock, not write what the bulk read saw")
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A key deleted after the bulk read keeps its mark, and the next sync deletes its tuples", func(t *testing.T) {
		w := givenDocs(t)
		w.docs.onBulkRead = func() { w.changeDoc(t.Context(), t, productID, "readme") }

		require.NoError(t, w.syncer.Sync(t.Context(), whole))

		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		require.NoError(t, w.syncer.Sync(t.Context(), whole))
		assert.Equal(t, []fga.Tuple{owns("notes", "bob")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A newer model recorded after the bulk read keeps what it alone accepts", func(t *testing.T) {
		w := givenDocs(t)
		w.docs.setEditors("readme", "eve")
		w.docs.setEditors("notes", "fay")
		w.changeDoc(t.Context(), t, productID, "notes", "gil")
		w.docs.onBulkRead = func() {
			w.models.dsl = ownersEditors
			require.NoError(t, w.marker.ObserveTx(t.Context(), events.Event{Type: modelChanged, ProductID: productID}))
			require.NoError(t, w.syncer.Sync(t.Context(), whole))
		}

		require.NoError(t, w.syncer.Sync(t.Context(), whole))

		want := []fga.Tuple{
			owns("notes", "gil"), edits("notes", "fay"), owns("readme", "ana"), edits("readme", "eve"),
		}
		fga.Sort(want)
		assert.Equal(t, want, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A sync that fails halfway keeps every mark, and its retry finishes", func(t *testing.T) {
		w := givenDocs(t)
		w.changeDoc(t.Context(), t, productID, "notes", "gil")
		w.changeDoc(t.Context(), t, productID, "readme", "carol")
		w.docs.failDoc = "readme"

		require.Error(t, w.syncer.Sync(t.Context(), whole))

		assert.Equal(t, []fga.Tuple{owns("notes", "gil"), owns("readme", "ana")}, w.stored(t, productID))
		assert.Len(t, w.repo.Marks(), 2)
		w.docs.failDoc = ""
		require.NoError(t, w.syncer.Sync(t.Context(), whole))
		assert.Equal(t, []fga.Tuple{owns("notes", "gil"), owns("readme", "carol")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A key changed while a reconcile holds the Product keeps its mark", func(t *testing.T) {
		w := givenDocs(t)
		var duringErr error
		// The first bulk read is the sync's, the second the exclusive step's.
		w.docs.onBulkRead = func() {
			w.docs.onBulkRead = func() {
				w.changeDoc(t.Context(), t, productID, "readme", "carol")
				duringErr = w.syncer.Sync(t.Context(), readmeScope())
			}
		}

		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))

		require.ErrorIs(t, duringErr, fgasync.ErrLockBusy, "no key sync runs during the exclusive step")
		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		assert.Contains(t, w.stored(t, productID), owns("readme", "ana"))
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		assert.Equal(t, []fga.Tuple{owns("notes", "bob"), owns("readme", "carol")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A first rebuild clears the marks it covered and keeps the one of a later write", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "notes", "bob")
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.docs.onBulkRead = func() { w.changeDoc(t.Context(), t, productID, "readme", "carol") }

		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))

		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		assert.Equal(t, []fga.Tuple{owns("notes", "bob"), owns("readme", "carol")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A first rebuild that fails during its write is not recorded, and its retry finishes", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.writes.onNextWrite(w.locker.Lose)

		require.ErrorIs(t, w.syncer.Reconcile(t.Context(), productID), fgasynctest.ErrCommit)

		assert.Contains(t, w.repo.Marks(), whole)
		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))
		assert.Equal(t, []fga.Tuple{owns("readme", "ana")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})
}

// A sync whose lock goes, such as when its Postgres session dies, may be behind
// another sync of the same key that already wrote newer rows.
func TestLockLoss(t *testing.T) {
	t.Run("A sync whose lock went before its write writes nothing", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana", "bob")
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		w.changeDoc(t.Context(), t, productID, "readme", "ana", "bob", "carol")
		// The sync has read readme's rows when its lock goes; ana's grant is then
		// revoked, and another sync writes that.
		w.docs.onStored = func(ctx context.Context) {
			w.locker.Lose(ctx)
			w.changeDoc(t.Context(), t, productID, "readme", "bob", "carol")
			require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		}

		err := w.syncer.Sync(t.Context(), readmeScope())

		require.ErrorIs(t, err, fgasync.ErrLockLost)
		assert.Equal(t, []fga.Tuple{owns("readme", "bob"), owns("readme", "carol")}, w.stored(t, productID),
			"the revoked grant must not come back")
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A sync whose lock went during its write marks its key again", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "bob")
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		w.changeDoc(t.Context(), t, productID, "readme", "ana", "bob")
		// The lock goes after the last check and before the write reaches the
		// store; ana's grant is revoked meanwhile, and another sync clears the mark.
		w.writes.onNextWrite(func(ctx context.Context) {
			w.locker.Lose(ctx)
			w.changeDoc(t.Context(), t, productID, "readme", "bob")
			require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		})

		err := w.syncer.Sync(t.Context(), readmeScope())

		require.ErrorIs(t, err, fgasynctest.ErrCommit)
		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		assert.Equal(t, []fga.Tuple{owns("readme", "bob")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A reconcile whose lock went during its write marks the whole Product again", func(t *testing.T) {
		w := givenWorld(t)
		w.docs.set(productID, "readme", "ana")
		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))
		require.NoError(t, w.stores.Store(t, w.repo, productID).Apply(t.Context(), fga.Changes{
			Writes: []fga.Tuple{owns("ghost", "eve")},
		}))
		w.writes.onNextWrite(w.locker.Lose)

		err := w.syncer.Reconcile(t.Context(), productID)

		require.ErrorIs(t, err, fgasynctest.ErrCommit)
		assert.Equal(t, []fgasync.Scope{fgasync.WholeProduct(productID)}, w.repo.Marks())
	})
}

func TestModel(t *testing.T) {
	t.Run("A whole-Product sync writes each key under the model the store follows then", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "notes", "bob")
		w.docs.setEditors("notes", "fay")
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.docs.setEditors("readme", "eve")
		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))
		// notes differs from the store, so the sync takes its lock; readme does not.
		w.changeDoc(t.Context(), t, productID, "notes", "bob", "gil")
		// Once the sync has written the model, a release adds editor, and another
		// sync writes the new model and the editors.
		w.docs.onKeys = func() {
			w.models.dsl = ownersEditors
			require.NoError(t, w.marker.ObserveTx(t.Context(), events.Event{Type: modelChanged, ProductID: productID}))
			require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))
		}

		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))

		want := []fga.Tuple{
			owns("notes", "bob"), owns("notes", "gil"), edits("notes", "fay"),
			owns("readme", "ana"), edits("readme", "eve"),
		}
		fga.Sort(want)
		assert.Equal(t, want, w.stored(t, productID), "the older model must not drop the editors")
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A model change marks the whole Product, and its sync writes the new model", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		before, err := w.repo.RecordedModel(t.Context(), productID, "default")
		require.NoError(t, err)
		w.models.dsl = ownersEditors

		require.NoError(t, w.marker.ObserveTx(t.Context(), events.Event{Type: modelChanged, ProductID: productID}))

		assert.Equal(t, []fgasync.Scope{fgasync.WholeProduct(productID)}, w.repo.Marks())
		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))
		after, err := w.repo.RecordedModel(t.Context(), productID, "default")
		require.NoError(t, err)
		assert.NotEqual(t, before.ID, after.ID)
		assert.Equal(t, ownersEditors, after.Hash)
	})

	t.Run("An unchanged model is compiled once and never written again", func(t *testing.T) {
		w := givenWorld(t)
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		first, err := w.repo.RecordedModel(t.Context(), productID, "default")
		require.NoError(t, err)

		for range 3 {
			require.NoError(t, w.syncer.Sync(t.Context(), readmeScope()))
		}

		again, err := w.repo.RecordedModel(t.Context(), productID, "default")
		require.NoError(t, err)
		assert.Equal(t, first.ID, again.ID)
		assert.Equal(t, 1, w.models.compiles)
	})

	t.Run("A matching legacy authz_stores pointer is adopted without writing OpenFGA", func(t *testing.T) {
		w := givenWorld(t)
		w.models.version = "v3"
		storeID, err := w.stores.StoreID(t.Context(), productID)
		require.NoError(t, err)
		proto, err := transformer.TransformDSLToProto(ownersModel)
		require.NoError(t, err)
		legacyID, err := fga.WriteModel(t.Context(), w.engine, storeID, proto)
		require.NoError(t, err)
		w.repo.SetLegacyModel(productID, fgasync.RecordedModel{ID: legacyID, Hash: ownersModel})

		require.NoError(t, w.syncer.EnsureModel(t.Context(), productID))

		adopted, err := w.repo.RecordedModel(t.Context(), productID, "v3")
		require.NoError(t, err)
		assert.Equal(t, legacyID, adopted.ID)
		assert.Equal(t, ownersModel, adopted.Hash)
		modelsResp, err := w.engine.ReadAuthorizationModels(
			t.Context(),
			&openfgav1.ReadAuthorizationModelsRequest{StoreId: storeID},
		)
		require.NoError(t, err)
		assert.Len(t, modelsResp.GetAuthorizationModels(), 1, "adoption must not write a duplicate model")
	})

	t.Run(
		"Two release versions coexist without rewriting each other, and a catalog edit updates only its version",
		func(t *testing.T) {
			w := givenWorld(t)
			w.models.version = "v1"
			modelsV2 := &models{version: "v2", dsl: ownersEditors}
			syncerV2, err := fgasync.New(fgasync.Deps{
				Engines:    fgasynctest.Engines{Engine: w.engine},
				Stores:     w.stores,
				Repository: w.repo,
				Locker:     w.locker,
				Models:     modelsV2,
				Sources:    []fgasync.Source{docOwners{docs: w.docs}},
				Logger:     slog.New(slog.DiscardHandler),
			})
			require.NoError(t, err)

			require.NoError(t, w.syncer.EnsureModel(t.Context(), productID))
			require.NoError(t, syncerV2.EnsureModel(t.Context(), productID))
			v1Before, err := w.repo.RecordedModel(t.Context(), productID, "v1")
			require.NoError(t, err)
			v2Before, err := w.repo.RecordedModel(t.Context(), productID, "v2")
			require.NoError(t, err)
			assert.NotEqual(t, v1Before.ID, v2Before.ID)

			// Alternating EnsureModel calls between v1 and v2 write no new models.
			for range 3 {
				require.NoError(t, w.syncer.EnsureModel(t.Context(), productID))
				require.NoError(t, syncerV2.EnsureModel(t.Context(), productID))
			}
			v1After, err := w.repo.RecordedModel(t.Context(), productID, "v1")
			require.NoError(t, err)
			v2After, err := w.repo.RecordedModel(t.Context(), productID, "v2")
			require.NoError(t, err)
			assert.Equal(t, v1Before.ID, v1After.ID)
			assert.Equal(t, v2Before.ID, v2After.ID)

			// A catalog change on v2 updates only v2's row; v1 keeps its model.
			modelsV2.dsl = ownersModel
			require.NoError(t, syncerV2.EnsureModel(t.Context(), productID))
			v1Still, err := w.repo.RecordedModel(t.Context(), productID, "v1")
			require.NoError(t, err)
			v2Updated, err := w.repo.RecordedModel(t.Context(), productID, "v2")
			require.NoError(t, err)
			assert.Equal(t, v1Before.ID, v1Still.ID)
			assert.NotEqual(t, v2Before.ID, v2Updated.ID)
		},
	)

	t.Run("A tuple whose relation the model lacks is dropped, not written", func(t *testing.T) {
		w := givenWorld(t)
		w.models.dsl = ownersEditors
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))
		w.models.dsl = ownersModel
		w.docs.set(productID, "readme", "ana")
		require.NoError(t, w.marker.ObserveTx(t.Context(), events.Event{Type: modelChanged, ProductID: productID}))

		require.NoError(t, w.syncer.Sync(t.Context(), fgasync.WholeProduct(productID)))

		assert.Equal(t, []fga.Tuple{owns("readme", "ana")}, w.stored(t, productID))
	})
}

func TestMarks(t *testing.T) {
	t.Run("An event no source claims marks nothing", func(t *testing.T) {
		w := givenWorld(t)

		require.NoError(t, w.marker.ObserveTx(t.Context(), events.Event{Type: "invoice.paid", ProductID: productID}))

		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A source that marks an empty key fails the write", func(t *testing.T) {
		w := givenWorld(t)

		err := w.marker.ObserveTx(
			t.Context(),
			events.Event{Type: docChanged, ProductID: productID, Data: events.Data{}},
		)

		require.ErrorIs(t, err, fgasync.ErrInvalidScope)
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A request's marks are collected, and its replay syncs them", func(t *testing.T) {
		w := givenWorld(t)
		ctx, marked := fgasync.CollectMarks(t.Context())
		w.changeDoc(ctx, t, productID, "readme", "ana")
		w.changeDoc(ctx, t, productID, "readme", "ana", "bob")

		w.syncer.Replay(t.Context(), marked())

		assert.Equal(t, []fgasync.Scope{readmeScope()}, marked())
		assert.Equal(t, []fga.Tuple{owns("readme", "ana"), owns("readme", "bob")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})

	t.Run("A replay that cannot get the lock leaves the mark for the sweeper", func(t *testing.T) {
		w := givenWorld(t)
		w.syncer.ShortenLockWait(20 * time.Millisecond)
		ctx, marked := fgasync.CollectMarks(t.Context())
		w.changeDoc(ctx, t, productID, "readme", "ana")
		require.True(t, w.locker.Hold(productID))

		w.syncer.Replay(t.Context(), marked())

		w.locker.Release(productID)
		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		w.syncer.Sweep(t.Context())
		assert.Equal(t, []fga.Tuple{owns("readme", "ana")}, w.stored(t, productID))
		assert.Empty(t, w.repo.Marks())
	})
}

func TestSweep(t *testing.T) {
	t.Run("A Product whose sync fails waits behind the others", func(t *testing.T) {
		w := givenWorld(t)
		w.repo.AddProduct("prod_other")
		w.changeDoc(t.Context(), t, productID, "readme", "ana")
		w.changeDoc(t.Context(), t, "prod_other", "notes", "bob")
		w.docs.failOn = productID

		w.syncer.Sweep(t.Context())

		assert.Equal(t, []fgasync.Scope{readmeScope()}, w.repo.Marks())
		assert.Equal(t, []fga.Tuple{owns("notes", "bob")}, w.stored(t, "prod_other"))
		w.changeDoc(t.Context(), t, "prod_other", "notes", "carol")
		oldest, err := w.repo.Oldest(t.Context(), 10)
		require.NoError(t, err)
		require.Len(t, oldest, 2)
		assert.Equal(t, "prod_other", oldest[0].ProductID, "the failed product's mark comes last")
	})

	t.Run("A Product whose reconcile fails does not hold back the others' reconciles", func(t *testing.T) {
		w := givenWorld(t)
		w.repo.AddProduct("prod_other")
		w.docs.set(productID, "readme", "ana")
		w.docs.set("prod_other", "notes", "bob")
		require.NoError(t, w.repo.SetReconciled(t.Context(), "prod_other", time.Now().Add(-time.Hour)))
		w.docs.failOn = productID

		w.syncer.Sweep(t.Context())
		w.syncer.Sweep(t.Context())

		assert.Equal(t, []fga.Tuple{owns("notes", "bob")}, w.stored(t, "prod_other"))
	})

	t.Run("A Product never rebuilt is reconciled by the next sweep", func(t *testing.T) {
		w := givenWorld(t)
		w.docs.set(productID, "readme", "ana")

		w.syncer.Sweep(t.Context())

		assert.Equal(t, []fga.Tuple{owns("readme", "ana")}, w.stored(t, productID))
	})

	t.Run("A reconcile deletes every tuple no source claims", func(t *testing.T) {
		w := givenWorld(t)
		w.docs.set(productID, "readme", "ana")
		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))
		stray := owns("ghost", "eve")
		require.NoError(t, w.stores.Store(t, w.repo, productID).Apply(t.Context(), fga.Changes{
			Writes: []fga.Tuple{stray},
		}))

		require.NoError(t, w.syncer.Reconcile(t.Context(), productID))

		assert.Equal(t, []fga.Tuple{owns("readme", "ana")}, w.stored(t, productID))
	})

	t.Run("A store whose Product is gone is deleted after a reconcile", func(t *testing.T) {
		w := givenWorld(t)
		w.repo.AddProduct("prod_gone")
		w.docs.set("prod_gone", "readme", "ana")
		require.NoError(t, w.syncer.Reconcile(t.Context(), "prod_gone"))
		goneStore, err := w.stores.StoreID(t.Context(), "prod_gone")
		require.NoError(t, err)
		w.repo.RemoveProduct("prod_gone")

		w.syncer.Sweep(t.Context())

		_, err = w.engine.GetStore(t.Context(), &openfgav1.GetStoreRequest{StoreId: goneStore})
		assert.Error(t, err)
	})
}

func TestNew(t *testing.T) {
	t.Run("Two sources with one name are refused", func(t *testing.T) {
		source := docOwners{docs: &docs{}}

		_, err := fgasync.New(fgasync.Deps{Sources: []fgasync.Source{source, source}})

		require.Error(t, err)
	})
}

func TestSmallestCover(t *testing.T) {
	key := func(product, source, key string) fgasync.Scope {
		return fgasync.Scope{ProductID: product, Source: source, Key: key}
	}

	t.Run("A whole Product covers its sources, and every key covers each key", func(t *testing.T) {
		cover := fgasync.SmallestCover([]fgasync.Scope{
			key("p1", "docs", "a"),
			key("p1", "docs", "a"),
			key("p2", "docs", "a"),
			key("p2", "docs", fgasync.EveryKey),
			key("p2", "teams", "t"),
			key("p1", "teams", "t"),
			fgasync.WholeProduct("p1"),
		})

		assert.Equal(t, []fgasync.Scope{
			key("p2", "docs", fgasync.EveryKey),
			key("p2", "teams", "t"),
			fgasync.WholeProduct("p1"),
		}, cover)
	})
}
