package fgasync

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"

	"anchor/internal/authz/fga"
)

const (
	// A sync waits this long, at most, for another sync of its Product.
	lockWait     = 3 * time.Second
	minLockRetry = 10 * time.Millisecond
	maxLockRetry = 200 * time.Millisecond
	// lockRetryGrowth multiplies the wait after each busy attempt.
	lockRetryGrowth = 2
	maxNameLength   = 64
	// markAgainTimeout bounds marking a scope again after a sync that wrote
	// the store failed; its own context may be cancelled already.
	markAgainTimeout = 5 * time.Second
)

var (
	// ErrLockBusy reports that another sync of the Product held the lock for the
	// whole wait. The marks stay, and the sweeper replays them.
	ErrLockBusy = errors.New("authz sync lock busy")
	// ErrInvalidScope is returned for a stale key that is empty.
	ErrInvalidScope = errors.New("invalid authz sync scope")
	// ErrLockLost reports a sync whose lock went while it ran, such as when its
	// Postgres session died. It writes nothing more to the store: another sync
	// may already have written newer rows.
	ErrLockLost = errors.New("authz sync lock lost")
	// errModelStale reports a catalog that changed since the store's model; a
	// key sync then writes the model under the exclusive lock first.
	errModelStale = errors.New("authz model stale")
)

// Deps is what a Syncer needs. Every field is required except Now.
type Deps struct {
	Engines    Engines
	Stores     Stores
	Repository Repository
	Locker     Locker
	Models     ModelSource
	Sources    []Source
	Logger     *slog.Logger
	// Now defaults to time.Now.
	Now func() time.Time
}

// Syncer keeps every Product's store in step with its sources.
type Syncer struct {
	engines  Engines
	stores   Stores
	repo     Repository
	locker   Locker
	models   ModelSource
	sources  []Source
	byName   map[string]Source
	compiled *modelCache
	logger   *slog.Logger
	now      func() time.Time
	timing   timing
	// storesToken continues the walk over OpenFGA's stores between sweeps.
	storesToken string
}

// New checks the sources: each needs a name of at most 64 characters,
// distinct from every other.
func New(deps Deps) (*Syncer, error) {
	byName, err := sourcesByName(deps.Sources)
	if err != nil {
		return nil, err
	}
	now := deps.Now
	if now == nil {
		now = time.Now
	}
	return &Syncer{
		engines: deps.Engines, stores: deps.Stores, repo: deps.Repository, locker: deps.Locker,
		models: deps.Models, sources: deps.Sources, byName: byName,
		compiled: newModelCache(),
		logger:   deps.Logger.With(slog.String("component", "authz_syncer")),
		now:      now,
		timing:   defaultTiming(),
	}, nil
}

func sourcesByName(sources []Source) (map[string]Source, error) {
	byName := map[string]Source{}
	for _, p := range sources {
		name := p.Name()
		if name == "" || len(name) > maxNameLength {
			return nil, fmt.Errorf("authz source name %q must hold 1 to %d characters", name, maxNameLength)
		}
		if _, taken := byName[name]; taken {
			return nil, fmt.Errorf("two authz sources are named %q", name)
		}
		byName[name] = p
	}
	return byName, nil
}

// Sync brings the scope's tuples, and the Product's model, in step with the
// tables, and clears the marks it covered. A scope naming a source the
// syncer does not know, such as one renamed since its mark was left, syncs
// the whole Product.
func (s *Syncer) Sync(ctx context.Context, scope Scope) error {
	if scope.IsWholeProduct() {
		return s.syncAll(ctx, scope.ProductID, s.sources, scope)
	}
	p, known := s.byName[scope.Source]
	switch {
	case !known:
		return s.syncAll(ctx, scope.ProductID, s.sources, WholeProduct(scope.ProductID))
	case scope.IsEveryKey():
		return s.syncAll(ctx, scope.ProductID, []Source{p}, scope)
	default:
		return s.syncKey(ctx, p, scope)
	}
}

// EnsureModel writes the Product's model when it changed since the model its
// store follows, such as after a release that compiles the same catalog into
// a different model. The tuples stay: a new model version only adds relations
// computed from them.
func (s *Syncer) EnsureModel(ctx context.Context, productID string) error {
	source, _, recorded, err := s.modelState(ctx, productID)
	if err != nil {
		return err
	}
	if recorded.Hash == source.Hash && recorded.ID != "" {
		return nil
	}
	engine, storeID, err := s.open(ctx, productID)
	if err != nil {
		return err
	}
	_, err = s.writeModel(ctx, engine, storeID, productID)
	return err
}

// Reconcile syncs the whole Product, then deletes every tuple no source
// claims, such as the grants of a role deleted without an event.
//
// The first rebuild of a store skips the sync, whose every key would differ and
// take its lock in turn: the second step alone writes everything the tables
// imply, in batches. It gives the same store, since it holds the Product's lock
// exclusively: it reads the marks, then the tables, once every earlier sync has
// ended, and no other sync writes before it commits. It then clears those
// marks, as the sync would. Key syncs wait longer behind it, which delays no
// decision: none reads the store before this first rebuild ends.
func (s *Syncer) Reconcile(ctx context.Context, productID string) error {
	exists, err := s.repo.ProductExists(ctx, productID)
	if err != nil || !exists {
		return err
	}
	reconciled, err := s.repo.Reconciled(ctx, productID)
	if err != nil {
		return err
	}
	if reconciled {
		if err = s.Sync(ctx, WholeProduct(productID)); err != nil {
			return err
		}
	}
	engine, storeID, err := s.open(ctx, productID)
	if err != nil {
		return err
	}
	return s.exclusive(ctx, productID, func(txCtx context.Context, writes *lockedWrites) error {
		marks, lockedErr := s.repo.Pending(txCtx, productID)
		if lockedErr != nil {
			return lockedErr
		}
		current, lockedErr := s.ensureModel(txCtx, engine, storeID, productID)
		if lockedErr != nil {
			return lockedErr
		}
		var desired []fga.Tuple
		for _, p := range s.sources {
			byKey, desiredErr := desiredByKey(txCtx, p, productID)
			if desiredErr != nil {
				return desiredErr
			}
			for _, implied := range byKey {
				desired = append(desired, current.accepted(implied)...)
			}
		}
		stored, lockedErr := current.store.Read(txCtx, fga.Filter{})
		if lockedErr != nil {
			return lockedErr
		}
		changes := fga.Diff(stored, desired)
		if lockedErr = writes.apply(txCtx, current.store, changes); lockedErr != nil {
			return lockedErr
		}
		if !changes.IsEmpty() {
			s.logger.InfoContext(txCtx, "reconcile repaired the relationship store",
				slog.String("product_id", productID),
				slog.Int("writes", len(changes.Writes)),
				slog.Int("deletes", len(changes.Deletes)),
			)
		}
		if !reconciled {
			if lockedErr = s.clearCovered(txCtx, marks, WholeProduct(productID)); lockedErr != nil {
				return lockedErr
			}
		}
		return s.repo.SetReconciled(txCtx, productID, s.now())
	})
}

// target is a Product's store at its current model, and what that model defines.
type target struct {
	store     fga.Store
	relations fga.Relations
	// version is the release's model version the model is recorded under.
	version string
}

func newTarget(engine fga.Engine, storeID, modelID string, compiled compiledModel, source Model) target {
	return target{
		store:     fga.NewStore(engine, storeID, modelID),
		relations: compiled.relations,
		version:   source.version(),
	}
}

// accepted keeps the tuples the model accepts: a permission deleted from the
// catalog leaves no relation to hold it, and a parent type removed from a
// resource type no longer takes its parent tuple.
func (t target) accepted(tuples []fga.Tuple) []fga.Tuple {
	return functional.Slice(tuples).Filter(t.relations.Accepts)
}

// syncKey syncs one key beside the syncs of the Product's other keys. It reads
// the marks before it reads the key, so a write landing meanwhile bumps the
// revision and ClearIfUnchanged keeps its mark. A model to write first gets
// its own exclusive step.
func (s *Syncer) syncKey(ctx context.Context, p Source, scope Scope) error {
	engine, storeID, err := s.open(ctx, scope.ProductID)
	if err != nil {
		return err
	}
	sync := func(txCtx context.Context, writes *lockedWrites) error {
		marks, lockedErr := s.repo.Pending(txCtx, scope.ProductID)
		if lockedErr != nil {
			return lockedErr
		}
		current, lockedErr := s.currentModel(txCtx, engine, storeID, scope.ProductID)
		if lockedErr != nil {
			return lockedErr
		}
		if lockedErr = s.syncOne(txCtx, current, writes, p, scope.ProductID, scope.Key); lockedErr != nil {
			return lockedErr
		}
		return s.clearCovered(txCtx, marks, scope)
	}
	err = s.keyLocked(ctx, scope, sync)
	if !errors.Is(err, errModelStale) {
		return err
	}
	if _, err = s.writeModel(ctx, engine, storeID, scope.ProductID); err != nil {
		return err
	}
	return s.keyLocked(ctx, scope, sync)
}

// syncAll syncs every key of the sources that differs from the store, each
// under its own key lock so no write waits behind a whole Product, then clears
// the marks the covering scope covers among those it read first. Keys come from
// the tables and from the marks, since a deleted key is gone from the tables.
// Each key checks the model it writes under, since another sync may write a
// newer one meanwhile.
func (s *Syncer) syncAll(ctx context.Context, productID string, sources []Source, covering Scope) error {
	engine, storeID, err := s.open(ctx, productID)
	if err != nil {
		return err
	}
	var marks []Mark
	var current target
	if err = s.exclusive(ctx, productID, func(txCtx context.Context, _ *lockedWrites) error {
		var lockedErr error
		if marks, lockedErr = s.repo.Pending(txCtx, productID); lockedErr != nil {
			return lockedErr
		}
		current, lockedErr = s.ensureModel(txCtx, engine, storeID, productID)
		return lockedErr
	}); err != nil {
		return err
	}
	stored, err := current.store.Read(ctx, fga.Filter{})
	if err != nil {
		return err
	}
	snapshot := fga.NewSnapshot(stored)
	for _, p := range sources {
		keys, keysErr := keysToSync(ctx, current, snapshot, p, productID, marks)
		if keysErr != nil {
			return keysErr
		}
		for _, key := range keys {
			keyScope := Scope{ProductID: productID, Source: p.Name(), Key: key}
			if current, err = s.syncKeyAt(ctx, engine, storeID, current, p, keyScope); err != nil {
				return err
			}
		}
	}
	return s.exclusive(ctx, productID, func(txCtx context.Context, _ *lockedWrites) error {
		return s.clearCovered(txCtx, marks, covering)
	})
}

// syncKeyAt syncs one key of a whole sync at the model the sync follows, and
// returns the model the next key follows. When another sync recorded a newer
// model meanwhile, the key takes that model first: under the older one, it
// would delete the tuples only the newer model accepts, after the newer sync
// wrote them and cleared its mark.
func (s *Syncer) syncKeyAt(
	ctx context.Context,
	engine fga.Engine,
	storeID string,
	current target,
	p Source,
	scope Scope,
) (target, error) {
	sync := func(txCtx context.Context, writes *lockedWrites) error {
		recorded, err := s.repo.RecordedModel(txCtx, scope.ProductID, current.version)
		if err != nil {
			return err
		}
		if recorded.ID != current.store.ModelID() {
			return errModelStale
		}
		return s.syncOne(txCtx, current, writes, p, scope.ProductID, scope.Key)
	}
	err := s.keyLocked(ctx, scope, sync)
	if !errors.Is(err, errModelStale) {
		return current, err
	}
	if current, err = s.writeModel(ctx, engine, storeID, scope.ProductID); err != nil {
		return current, err
	}
	return current, s.keyLocked(ctx, scope, sync)
}

// keysToSync lists the source's keys that a whole sync syncs under their lock:
// those whose tables imply other tuples than the snapshot holds, and those only
// a mark still names.
//
// A key left out was in step without its lock, and its marks may be cleared.
// The marks were read under the Product's exclusive lock, so every sync that
// ran before it has ended, and one that started since read every write those
// marks stand for. A write that commits later leaves a mark, or a newer
// revision of one, that this sync does not clear. The snapshot must be older
// than the tables read here.
func keysToSync(
	ctx context.Context,
	current target,
	snapshot fga.Snapshot,
	p Source,
	productID string,
	marks []Mark,
) ([]string, error) {
	existing, err := p.Keys(ctx, productID)
	if err != nil {
		return nil, fmt.Errorf("authz source %s: keys: %w", p.Name(), err)
	}
	byKey, err := desiredByKey(ctx, p, productID)
	if err != nil {
		return nil, err
	}
	var keys []string
	exists := make(map[string]bool, len(existing))
	for _, key := range existing {
		exists[key] = true
		stored, storedErr := storedTuples(ctx, snapshot, p, key)
		if storedErr != nil {
			return nil, storedErr
		}
		if !fga.Diff(stored, current.accepted(byKey[key])).IsEmpty() {
			keys = append(keys, key)
		}
	}
	for _, mark := range marks {
		if mark.Source == p.Name() && !mark.IsEveryKey() && !exists[mark.Key] {
			keys = append(keys, mark.Key)
		}
	}
	return keys, nil
}

// syncOne makes the store hold exactly what the key implies, among the tuples
// the key owns.
func (s *Syncer) syncOne(
	ctx context.Context,
	current target,
	writes *lockedWrites,
	p Source,
	productID, key string,
) error {
	desired, err := p.Desired(ctx, productID, key)
	if err != nil {
		return fmt.Errorf("authz source %s: desired tuples of %q: %w", p.Name(), key, err)
	}
	stored, err := storedTuples(ctx, current.store, p, key)
	if err != nil {
		return err
	}
	return writes.apply(ctx, current.store, fga.Diff(stored, current.accepted(desired)))
}

func desiredByKey(ctx context.Context, p Source, productID string) (map[string][]fga.Tuple, error) {
	byKey, err := p.DesiredByKey(ctx, productID)
	if err != nil {
		return nil, fmt.Errorf("authz source %s: desired tuples: %w", p.Name(), err)
	}
	return byKey, nil
}

func storedTuples(ctx context.Context, store fga.Reader, p Source, key string) ([]fga.Tuple, error) {
	stored, err := p.Stored(ctx, store, key)
	if err != nil {
		return nil, fmt.Errorf("authz source %s: stored tuples of %q: %w", p.Name(), key, err)
	}
	return stored, nil
}

func (s *Syncer) clearCovered(ctx context.Context, marks []Mark, covering Scope) error {
	for _, mark := range marks {
		if !covering.covers(mark.Scope) {
			continue
		}
		if err := s.repo.ClearIfUnchanged(ctx, mark); err != nil {
			return err
		}
	}
	return nil
}

// lockedWrites writes to the store for a sync that holds a lock, and records
// whether a write may have reached the store.
type lockedWrites struct {
	locker Locker
	wrote  bool
}

// apply writes the changes, checking right before each batch that the sync
// still holds its lock. A sync whose lock went, such as when its Postgres
// session died, may be behind another sync that already wrote newer rows and
// cleared their mark: its older rows would bring back a revoked grant.
func (w *lockedWrites) apply(ctx context.Context, store fga.Store, changes fga.Changes) error {
	return store.ApplyChecked(ctx, changes, func(batchCtx context.Context) error {
		if err := w.locker.Held(batchCtx); err != nil {
			return err
		}
		w.wrote = true
		return nil
	})
}

// exclusive runs fn holding the Product's sync lock exclusively.
func (s *Syncer) exclusive(
	ctx context.Context,
	productID string,
	fn func(context.Context, *lockedWrites) error,
) error {
	writes := &lockedWrites{locker: s.locker}
	err := s.retryLock(ctx, func() (bool, error) {
		return s.locker.TryLocked(ctx, productID, func(txCtx context.Context) error { return fn(txCtx, writes) })
	})
	return s.markAgainAfterWrite(ctx, WholeProduct(productID), writes, err)
}

// keyLocked runs fn holding the key's lock, beside the Product's other keys.
func (s *Syncer) keyLocked(ctx context.Context, scope Scope, fn func(context.Context, *lockedWrites) error) error {
	writes := &lockedWrites{locker: s.locker}
	err := s.retryLock(ctx, func() (bool, error) {
		return s.locker.TryKeyLocked(ctx, scope.ProductID, scope.Source+":"+scope.Key,
			func(txCtx context.Context) error { return fn(txCtx, writes) })
	})
	return s.markAgainAfterWrite(ctx, scope, writes, err)
}

// markAgainAfterWrite marks the scope again when its sync failed after a write
// may have reached the store, such as when the lock went between the last
// check and the write: the write may have undone a newer sync's, whose mark is
// gone. It marks outside the lock's transaction, which is over.
func (s *Syncer) markAgainAfterWrite(ctx context.Context, scope Scope, writes *lockedWrites, err error) error {
	if err == nil || !writes.wrote {
		return err
	}
	attrs := []any{
		log.Err(err),
		slog.String("product_id", scope.ProductID),
		slog.String("source", scope.Source),
		slog.String("key", scope.Key),
	}
	markCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), markAgainTimeout)
	defer cancel()
	if markErr := s.repo.Mark(markCtx, scope); markErr != nil {
		s.logger.ErrorContext(ctx,
			"authz sync failed after writing the store and could not mark it again; the next reconcile repairs it",
			append(attrs, slog.String("mark_error", markErr.Error()))...,
		)
		return errors.Join(err, markErr)
	}
	s.logger.WarnContext(ctx, "authz sync failed after writing the store; its scope is marked again", attrs...)
	return err
}

// writeModel writes the Product's model under the exclusive lock, when
// missing or stale, and returns the target it gives.
func (s *Syncer) writeModel(ctx context.Context, engine fga.Engine, storeID, productID string) (target, error) {
	var current target
	err := s.exclusive(ctx, productID, func(txCtx context.Context, _ *lockedWrites) error {
		var modelErr error
		current, modelErr = s.ensureModel(txCtx, engine, storeID, productID)
		return modelErr
	})
	return current, err
}

// retryLock retries a busy lock with a growing backoff, outside any
// transaction, until the wait runs out.
func (s *Syncer) retryLock(ctx context.Context, try func() (bool, error)) error {
	deadline := time.Now().Add(s.timing.lockWait)
	backoff := s.timing.minLockRetry
	for {
		acquired, err := try()
		if err != nil || acquired {
			return err
		}
		if time.Now().After(deadline) {
			return ErrLockBusy
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(backoff):
		}
		backoff = min(lockRetryGrowth*backoff, s.timing.maxLockRetry)
	}
}

// open returns the engine and the Product's store, outside any transaction: a
// store created here commits on its own.
func (s *Syncer) open(ctx context.Context, productID string) (fga.Engine, string, error) {
	engine, err := s.engines.Get()
	if err != nil {
		return nil, "", err
	}
	storeID, err := s.stores.StoreID(ctx, productID)
	return engine, storeID, err
}

// currentModel returns the target a key sync writes under, or errModelStale
// when the model changed since the one the store follows.
func (s *Syncer) currentModel(ctx context.Context, engine fga.Engine, storeID, productID string) (target, error) {
	source, compiled, recorded, err := s.modelState(ctx, productID)
	if err != nil {
		return target{}, err
	}
	if recorded.Hash != source.Hash || recorded.ID == "" {
		return target{}, errModelStale
	}
	return newTarget(engine, storeID, recorded.ID, compiled, source), nil
}

func (s *Syncer) modelState(ctx context.Context, productID string) (Model, compiledModel, RecordedModel, error) {
	source, err := s.models.Model(ctx, productID)
	if err != nil {
		return Model{}, compiledModel{}, RecordedModel{}, fmt.Errorf("authz model of %s: %w", productID, err)
	}
	compiled, err := s.compiled.get(source)
	if err != nil {
		return Model{}, compiledModel{}, RecordedModel{}, err
	}
	recorded, err := s.repo.RecordedModel(ctx, productID, source.version())
	return source, compiled, recorded, err
}

// ensureModel writes the Product's model for this release's model version when
// missing or stale. If the legacy authz_stores pointer already matches the
// hash, it adopts that model ID without an OpenFGA write. Runs under the
// exclusive lock.
func (s *Syncer) ensureModel(ctx context.Context, engine fga.Engine, storeID, productID string) (target, error) {
	source, compiled, recorded, err := s.modelState(ctx, productID)
	if err != nil {
		return target{}, err
	}
	if recorded.Hash == source.Hash && recorded.ID != "" {
		return newTarget(engine, storeID, recorded.ID, compiled, source), nil
	}
	legacy, legacyErr := s.repo.LegacyModel(ctx, productID)
	if legacyErr != nil {
		return target{}, legacyErr
	}
	if legacy.Hash == source.Hash && legacy.ID != "" {
		if err = s.repo.SetModel(ctx, productID, source.version(), legacy); err != nil {
			return target{}, err
		}
		return newTarget(engine, storeID, legacy.ID, compiled, source), nil
	}
	modelID, writeErr := fga.WriteModel(ctx, engine, storeID, compiled.proto)
	if writeErr != nil {
		return target{}, writeErr
	}
	recorded = RecordedModel{ID: modelID, Hash: source.Hash}
	if err = s.repo.SetModel(ctx, productID, source.version(), recorded); err != nil {
		return target{}, err
	}
	return newTarget(engine, storeID, recorded.ID, compiled, source), nil
}
