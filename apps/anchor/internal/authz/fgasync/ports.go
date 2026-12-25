package fgasync

import (
	"context"
	"time"

	"github.com/nanostack-dev/nanostack-framework/pkg/functional"

	"anchor/internal/authz/fga"
)

// Repository keeps the syncer's bookkeeping: the marks, and the model and last
// rebuild of each Product's store. NewPostgresRepository is the production
// adapter; fgasynctest has an in-memory one.
type Repository interface {
	// Mark records the scope as stale in the caller's transaction, giving it a
	// new revision.
	Mark(ctx context.Context, scope Scope) error
	// Pending lists the Product's marks.
	Pending(ctx context.Context, productID string) ([]Mark, error)
	// ClearIfUnchanged deletes a mark only if no write bumped it since it was read.
	ClearIfUnchanged(ctx context.Context, mark Mark) error
	// Oldest lists the oldest marks across every Product.
	Oldest(ctx context.Context, limit int) ([]Mark, error)
	// Postpone moves a Product's marks behind every other's.
	Postpone(ctx context.Context, productID string, until time.Time) error

	// RecordedModel returns the model the Product's store follows for version,
	// if any (authz_models).
	RecordedModel(ctx context.Context, productID, version string) (RecordedModel, error)
	// LegacyModel returns the pre-#401 model pointer kept on authz_stores, if
	// any, so a release with the same hash adopts it without writing OpenFGA.
	LegacyModel(ctx context.Context, productID string) (RecordedModel, error)
	// SetModel records the model for (productID, version) in authz_models and
	// mirrors it to authz_stores for rollbacks to pre-#401 releases.
	SetModel(ctx context.Context, productID, version string, model RecordedModel) error
	// Reconciled reports whether a rebuild ever filled the Product's store:
	// until then, no decision reads it.
	Reconciled(ctx context.Context, productID string) (bool, error)
	SetReconciled(ctx context.Context, productID string, at time.Time) error
	// RecordReconcileAttempt records that a rebuild of the Product's store
	// started, whatever its outcome.
	RecordReconcileAttempt(ctx context.Context, productID string, at time.Time) error
	// DueForReconcile names the next Product to rebuild among those rebuilt
	// before before, or never, and not attempted since retryAfter: the one
	// attempted longest ago, a Product never attempted first, so one whose
	// rebuild keeps failing waits behind the others.
	DueForReconcile(ctx context.Context, before, retryAfter time.Time) (functional.Option[string], error)
	ProductExists(ctx context.Context, productID string) (bool, error)
}

// RecordedModel is the model a store follows and the hash it came from.
type RecordedModel struct {
	ID   string
	Hash string
}

// Locker orders the syncs of one Product, across replicas. Each call runs fn
// in a transaction the Repository's calls in fn join, and reports false at
// once, without running fn, when a lock it needs is taken.
type Locker interface {
	// TryLocked holds the Product's sync lock exclusively: a model write, a
	// whole-Product step and a rebuild wait for every key sync of the Product,
	// and hold them off.
	TryLocked(ctx context.Context, productID string, fn func(context.Context) error) (bool, error)
	// TryKeyLocked holds the Product's sync lock in share mode and the key's
	// exclusively, so syncs of different keys run side by side and two syncs
	// of one key never do.
	TryKeyLocked(ctx context.Context, productID, key string, fn func(context.Context) error) (bool, error)
	// Held reports ErrLockLost once the lock that fn's ctx runs under is gone,
	// such as when the Postgres session holding it died: another sync may hold
	// it already. A sync calls it right before each write to the store.
	Held(ctx context.Context) error
	// TrySweep runs fn unless another replica is sweeping.
	TrySweep(ctx context.Context, fn func(context.Context) error) (bool, error)
}

// Stores gives each Product its store, creating it on first use. It runs
// outside any transaction.
type Stores interface {
	StoreID(ctx context.Context, productID string) (string, error)
}

// Engines hands out the OpenFGA engine once it is ready.
type Engines interface {
	Get() (fga.Engine, error)
}
