// Package fgasynctest has in-memory adapters for the syncer's seams, so a
// source or the syncer itself is tested against a real in-memory OpenFGA
// (fgatest) without Postgres.
package fgasynctest

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/functional"
	openfgav1 "github.com/openfga/api/proto/openfga/v1"
	"github.com/stretchr/testify/require"

	"anchor/internal/authz/fga"
	"anchor/internal/authz/fgasync"
)

// Repository keeps marks and store records in memory. Postgres runs a sync's
// reads and writes in the lock's transaction; this one applies them at once,
// which is what the syncer's correctness rests on anyway.
type modelKey struct {
	productID string
	version   string
}

type Repository struct {
	mu         sync.Mutex
	revision   int64
	clock      func() time.Time
	marks      map[fgasync.Scope]markRow
	models     map[modelKey]fgasync.RecordedModel
	legacy     map[string]fgasync.RecordedModel
	reconciled map[string]time.Time
	attempted  map[string]time.Time
	products   map[string]bool
}

type markRow struct {
	revision int64
	markedAt time.Time
}

func NewRepository(clock func() time.Time) *Repository {
	return &Repository{
		clock:      clock,
		marks:      map[fgasync.Scope]markRow{},
		models:     map[modelKey]fgasync.RecordedModel{},
		legacy:     map[string]fgasync.RecordedModel{},
		reconciled: map[string]time.Time{},
		attempted:  map[string]time.Time{},
		products:   map[string]bool{},
	}
}

// AddProduct makes the Product exist, for ProductExists and DueForReconcile.
func (r *Repository) AddProduct(productID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.products[productID] = true
}

func (r *Repository) RemoveProduct(productID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.products, productID)
}

func (r *Repository) Mark(_ context.Context, scope fgasync.Scope) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.revision++
	r.marks[scope] = markRow{revision: r.revision, markedAt: r.clock()}
	return nil
}

func (r *Repository) Pending(_ context.Context, productID string) ([]fgasync.Mark, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var pending []fgasync.Mark
	for scope, row := range r.marks {
		if scope.ProductID == productID {
			pending = append(pending, fgasync.Mark{Scope: scope, Revision: row.revision, MarkedAt: row.markedAt})
		}
	}
	slices.SortFunc(pending, func(a, b fgasync.Mark) int { return int(a.Revision - b.Revision) })
	return pending, nil
}

func (r *Repository) ClearIfUnchanged(_ context.Context, mark fgasync.Mark) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if row, found := r.marks[mark.Scope]; found && row.revision == mark.Revision {
		delete(r.marks, mark.Scope)
	}
	return nil
}

func (r *Repository) Oldest(_ context.Context, limit int) ([]fgasync.Mark, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	type aged struct {
		mark fgasync.Mark
		at   time.Time
	}
	var all []aged
	for scope, row := range r.marks {
		all = append(all, aged{
			mark: fgasync.Mark{Scope: scope, Revision: row.revision, MarkedAt: row.markedAt}, at: row.markedAt,
		})
	}
	slices.SortFunc(all, func(a, b aged) int {
		if c := a.at.Compare(b.at); c != 0 {
			return c
		}
		return int(a.mark.Revision - b.mark.Revision)
	})
	all = all[:min(limit, len(all))]
	return functional.Slice(all).Map(func(a aged) fgasync.Mark { return a.mark }), nil
}

func (r *Repository) Postpone(_ context.Context, productID string, until time.Time) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for scope, row := range r.marks {
		if scope.ProductID == productID {
			r.marks[scope] = markRow{revision: row.revision, markedAt: until}
		}
	}
	return nil
}

func (r *Repository) RecordedModel(_ context.Context, productID, version string) (fgasync.RecordedModel, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.models[modelKey{productID: productID, version: version}], nil
}

func (r *Repository) LegacyModel(_ context.Context, productID string) (fgasync.RecordedModel, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.legacy[productID], nil
}

// SetLegacyModel seeds the pre-#401 authz_stores pointer without writing
// authz_models, for testing lazy adoption.
func (r *Repository) SetLegacyModel(productID string, model fgasync.RecordedModel) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.legacy[productID] = model
}

func (r *Repository) SetModel(_ context.Context, productID, version string, model fgasync.RecordedModel) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.models[modelKey{productID: productID, version: version}] = model
	r.legacy[productID] = model
	return nil
}

func (r *Repository) Reconciled(_ context.Context, productID string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	_, reconciled := r.reconciled[productID]
	return reconciled, nil
}

func (r *Repository) SetReconciled(_ context.Context, productID string, at time.Time) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.reconciled[productID] = at
	return nil
}

func (r *Repository) RecordReconcileAttempt(_ context.Context, productID string, at time.Time) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.attempted[productID] = at
	return nil
}

// DueForReconcile orders like the Postgres adapter: among the Products rebuilt
// before before, or never, and not attempted since retryAfter, the one
// attempted longest ago (never first), then the one rebuilt longest ago.
func (r *Repository) DueForReconcile(
	_ context.Context,
	before, retryAfter time.Time,
) (functional.Option[string], error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var due []string
	for productID := range r.products {
		at, done := r.reconciled[productID]
		tried, attempted := r.attempted[productID]
		if (!done || at.Before(before)) && (!attempted || tried.Before(retryAfter)) {
			due = append(due, productID)
		}
	}
	if len(due) == 0 {
		return functional.None[string](), nil
	}
	slices.SortFunc(due, func(a, b string) int {
		if c := r.attempted[a].Compare(r.attempted[b]); c != 0 {
			return c
		}
		if c := r.reconciled[a].Compare(r.reconciled[b]); c != 0 {
			return c
		}
		return strings.Compare(a, b)
	})
	return functional.Some(due[0]), nil
}

func (r *Repository) ProductExists(_ context.Context, productID string) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.products[productID], nil
}

// Marks lists the scopes that wait, for assertions.
func (r *Repository) Marks() []fgasync.Scope {
	r.mu.Lock()
	defer r.mu.Unlock()
	scopes := make([]fgasync.Scope, 0, len(r.marks))
	for scope := range r.marks {
		scopes = append(scopes, scope)
	}
	return scopes
}

// Locker is a per-Product read-write lock with a mutex per key. Hold and
// HoldKey make a lock busy from the test. Lose makes a running sync lose its
// locks, as a sync whose Postgres session dies does: another sync can take
// them at once, Held reports the loss, and the lost sync's commit fails.
type Locker struct {
	mu     sync.Mutex
	held   map[string]bool
	shared map[string]int
	keys   map[string]bool
	// keyLocks counts the key locks syncs took.
	keyLocks int
	sweep    sync.Mutex
}

// holder is one sync's hold on a lock, carried in the context fn runs with.
type holder struct {
	productID string
	// keyID is empty for the Product's lock held exclusively.
	keyID    string
	released bool
	lost     bool
}

type holderKey struct{}

// ErrCommit is the commit of a sync whose lock went: like a Postgres session
// that died, its transaction cannot commit.
var ErrCommit = errors.New("commit failed: the lock's transaction is gone")

func NewLocker() *Locker {
	return &Locker{held: map[string]bool{}, shared: map[string]int{}, keys: map[string]bool{}}
}

func (l *Locker) TryLocked(ctx context.Context, productID string, fn func(context.Context) error) (bool, error) {
	if !l.Hold(productID) {
		return false, nil
	}
	return true, l.run(ctx, &holder{productID: productID}, fn)
}

func (l *Locker) TryKeyLocked(
	ctx context.Context,
	productID, key string,
	fn func(context.Context) error,
) (bool, error) {
	l.mu.Lock()
	keyID := productID + ":" + key
	if l.held[productID] || l.keys[keyID] {
		l.mu.Unlock()
		return false, nil
	}
	l.shared[productID]++
	l.keys[keyID] = true
	l.keyLocks++
	l.mu.Unlock()
	return true, l.run(ctx, &holder{productID: productID, keyID: keyID}, fn)
}

// KeyLocks is how many key locks syncs took so far.
func (l *Locker) KeyLocks() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.keyLocks
}

// run runs fn as h, then releases h's locks unless they were lost already. A
// lost hold fails like the commit of a transaction whose session died.
func (l *Locker) run(ctx context.Context, h *holder, fn func(context.Context) error) error {
	defer l.release(h)
	err := fn(context.WithValue(ctx, holderKey{}, h))
	l.mu.Lock()
	lost := h.lost
	l.mu.Unlock()
	if lost {
		return errors.Join(err, ErrCommit)
	}
	return err
}

func (l *Locker) release(h *holder) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.releaseLocked(h)
}

func (l *Locker) releaseLocked(h *holder) {
	if h.released {
		return
	}
	h.released = true
	if h.keyID == "" {
		delete(l.held, h.productID)
		return
	}
	l.shared[h.productID]--
	delete(l.keys, h.keyID)
}

// Held reports fgasync.ErrLockLost once the hold ctx carries was lost.
func (l *Locker) Held(ctx context.Context) error {
	h, ok := ctx.Value(holderKey{}).(*holder)
	if !ok {
		return fmt.Errorf("%w: no lock in this context", fgasync.ErrLockLost)
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if h.lost {
		return fmt.Errorf("%w: the session holding it ended", fgasync.ErrLockLost)
	}
	return nil
}

// Lose frees the locks of the sync whose context ctx is, as if its Postgres
// session died: another sync may take them while the lost one runs on.
func (l *Locker) Lose(ctx context.Context) {
	h, ok := ctx.Value(holderKey{}).(*holder)
	if !ok {
		panic("fgasynctest: Lose needs the context a locked sync runs with")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	l.releaseLocked(h)
	h.lost = true
}

func (l *Locker) TrySweep(ctx context.Context, fn func(context.Context) error) (bool, error) {
	if !l.sweep.TryLock() {
		return false, nil
	}
	defer l.sweep.Unlock()
	return true, fn(ctx)
}

// Hold takes the Product's lock exclusively, as a model write would; Release
// frees it. It fails while any sync holds the Product's lock.
func (l *Locker) Hold(productID string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.held[productID] || l.shared[productID] > 0 {
		return false
	}
	l.held[productID] = true
	return true
}

func (l *Locker) Release(productID string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.held, productID)
}

// HoldKey takes one key's lock, as a sync of that key would; ReleaseKey frees it.
func (l *Locker) HoldKey(productID, key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	keyID := productID + ":" + key
	if l.keys[keyID] {
		return false
	}
	l.keys[keyID] = true
	return true
}

func (l *Locker) ReleaseKey(productID, key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.keys, productID+":"+key)
}

// Stores creates one store per Product on the engine, named after it.
type Stores struct {
	engine fga.Engine
	mu     sync.Mutex
	ids    map[string]string
}

func NewStores(engine fga.Engine) *Stores {
	return &Stores{engine: engine, ids: map[string]string{}}
}

func (s *Stores) StoreID(ctx context.Context, productID string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id, found := s.ids[productID]; found {
		return id, nil
	}
	created, err := s.engine.CreateStore(ctx, &openfgav1.CreateStoreRequest{Name: productID})
	if err != nil {
		return "", err
	}
	s.ids[productID] = created.GetId()
	return created.GetId(), nil
}

// Store returns the Product's store at the model the syncer recorded for the
// default test version (or legacy mirror).
func (s *Stores) Store(t testing.TB, repo *Repository, productID string) fga.Store {
	t.Helper()
	storeID, err := s.StoreID(t.Context(), productID)
	require.NoError(t, err)
	recorded, err := repo.LegacyModel(t.Context(), productID)
	require.NoError(t, err)
	return fga.NewStore(s.engine, storeID, recorded.ID)
}

// Engines always hands out the engine.
type Engines struct{ Engine fga.Engine }

func (e Engines) Get() (fga.Engine, error) { return e.Engine, nil }
