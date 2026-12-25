package service_test

import (
	"context"
	"maps"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"anchor/internal/authz/fga"
	"anchor/internal/authz/fgasync"
	"anchor/internal/authz/model"
	authzsource "anchor/internal/authz/source"
	"anchor/internal/domain/resource"
)

// givenEverySourceWorld is a Product in which every source has keys that imply
// tuples and rows that imply none.
func givenEverySourceWorld(t *testing.T) assignmentWorld {
	t.Helper()
	w := givenAssignmentWorld(t)
	permission := givenPermission(t, w.productID)
	sw := syncWorld{
		productID: w.productID, permission: permission, organizationID: w.organizationID,
		managedID: givenManagedRole(t, w.productID, "Reader", permission),
	}
	givenRolePermission(t, w.productID, sw.managedID, givenPermission(t, w.productID))
	givenMember(t, sw, w.organizationID, sw.managedID)
	other := givenOrganization(t, w.productID)
	givenMember(t, sw, other, sw.managedID)
	givenMember(t, sw, other, givenSyncCustomRole(t, sw, other, permission))
	_, err := TestDB.ExecContext(t.Context(), `INSERT INTO organization_memberships
		(organization_id, product_user_id) VALUES ($1, $2)`, other, givenProductUser(t, w.productID))
	require.NoError(t, err)

	givenSyncAPIKey(t, sw, permission)
	for _, change := range []string{`status = 'INACTIVE'`, `expires_at = NOW() - INTERVAL '1 hour'`} {
		_, err = TestDB.ExecContext(t.Context(),
			`UPDATE organization_api_keys SET `+change+` WHERE id = $1`, givenSyncAPIKey(t, sw, permission))
		require.NoError(t, err)
	}

	nested, _ := w.putCollected(t, "folder", uuid.NewString(), w.folder.Ref())
	w.putCollected(t, "project", uuid.NewString(), resource.OrganizationRef(w.organizationID))
	w.assign(t, w.folder, w.member, w.editor)
	w.assign(t, nested, w.member, w.viewer)
	return w
}

// A whole-Product sync trusts DesiredByKey to say what each key's own sync
// would write, so the two must agree for every source.
func TestAuthzSourcesReadAlikeByKeyAndInBulk(t *testing.T) {
	world := givenEverySourceWorld(t)
	noise := givenEverySourceWorld(t)
	require.NotEmpty(t, AuthzSources)

	for _, source := range AuthzSources {
		t.Run(source.Name(), func(t *testing.T) {
			keys, err := source.Keys(t.Context(), world.productID)
			require.NoError(t, err)
			require.NotEmpty(t, keys)
			perKey := map[string][]fga.Tuple{}
			for _, key := range keys {
				desired, desiredErr := source.Desired(t.Context(), world.productID, key)
				require.NoError(t, desiredErr)
				if len(desired) > 0 {
					perKey[key] = desired
				}
			}
			require.NotEmpty(t, perKey, "the world must give this source tuples")

			inBulk, err := source.DesiredByKey(t.Context(), world.productID)
			require.NoError(t, err)
			maps.DeleteFunc(inBulk, func(_ string, tuples []fga.Tuple) bool { return len(tuples) == 0 })

			require.Len(t, inBulk, len(perKey))
			for key, desired := range perKey {
				assert.ElementsMatch(t, desired, inBulk[key], key)
			}
			otherKeys, err := source.Keys(t.Context(), noise.productID)
			require.NoError(t, err)
			for _, key := range otherKeys {
				assert.NotContains(t, inBulk, key, "a key of another Product")
			}
		})
	}
}

// afterBulkRead runs a hook once, right after its source read the whole
// Product.
type afterBulkRead struct {
	fgasync.Source
	hook func(ctx context.Context)
}

func (s *afterBulkRead) DesiredByKey(ctx context.Context, productID string) (map[string][]fga.Tuple, error) {
	byKey, err := s.Source.DesiredByKey(ctx, productID)
	if hook := s.hook; hook != nil {
		s.hook = nil
		hook(ctx)
	}
	return byKey, err
}

// givenHookedSyncer is a syncer of Anchor's sources whose memberships source
// runs the hook its caller sets.
func givenHookedSyncer(t *testing.T) (*fgasync.Syncer, *afterBulkRead) {
	t.Helper()
	hooked := &afterBulkRead{}
	sources := make([]fgasync.Source, 0, len(AuthzSources))
	for _, source := range AuthzSources {
		if source.Name() == assignments {
			hooked.Source = source
			source = hooked
		}
		sources = append(sources, source)
	}
	require.NotNil(t, hooked.Source)
	syncer, err := fgasync.New(fgasync.Deps{
		Engines: AuthzEngines, Stores: AuthzStores, Repository: AuthzMarks,
		Locker:  fgasync.NewPostgresLocker(Transactor, nil),
		Models:  authzsource.NewCatalog(authzsource.NewTables(TestDB), ResourceTypeService),
		Sources: sources, Logger: TestLogger,
	})
	require.NoError(t, err)
	return syncer, hooked
}

func membershipsOf(w syncWorld) fgasync.Scope {
	return fgasync.Scope{ProductID: w.productID, Source: assignments, Key: w.organizationID}
}

// Writes that land between the read of the whole Product and the end of the
// sync, on Postgres's locks and marks.
func TestAuthzWholeSyncRaces(t *testing.T) {
	openFGA(t)
	setRole := func(t *testing.T, w syncWorld, userID, roleID string) {
		t.Helper()
		_, err := TestDB.ExecContext(t.Context(),
			`UPDATE organization_memberships SET product_role_id = $1 WHERE product_user_id = $2`, roleID, userID)
		require.NoError(t, err)
		require.NoError(t, AuthzMarks.Mark(t.Context(), membershipsOf(w)))
	}
	allowed := func(t *testing.T, w syncWorld, userID string) bool {
		t.Helper()
		return can(t, w.productID, model.User(userID), w.permission, w.organizationID)
	}
	given := func(t *testing.T) (syncWorld, string, string) {
		t.Helper()
		w := givenSyncWorld(t)
		member := givenMember(t, w, w.organizationID, w.managedID)
		powerless := givenManagedRole(t, w.productID, "Other", givenPermission(t, w.productID))
		rebuild(t, w.productID)
		require.True(t, allowed(t, w, member))
		return w, member, powerless
	}

	t.Run("A membership changed and synced after the bulk read keeps its newer role", func(t *testing.T) {
		w, member, powerless := given(t)
		syncer, memberships := givenHookedSyncer(t)
		// The Organization differs from the store, so the sync takes its key.
		givenMember(t, w, w.organizationID, w.managedID)
		memberships.hook = func(context.Context) {
			setRole(t, w, member, powerless)
			syncKey(t, w.productID, assignments, w.organizationID)
		}

		require.NoError(t, syncer.Sync(t.Context(), fgasync.WholeProduct(w.productID)))

		assert.False(t, allowed(t, w, member), "the revoked role must not come back")
	})

	t.Run("A membership changed after the bulk read is not lost", func(t *testing.T) {
		w, member, powerless := given(t)
		syncer, memberships := givenHookedSyncer(t)
		memberships.hook = func(context.Context) { setRole(t, w, member, powerless) }

		require.NoError(t, syncer.Sync(t.Context(), fgasync.WholeProduct(w.productID)))

		// The mark outlives the sync, so the sweeper brings the change.
		require.Eventually(t, func() bool {
			AuthzSyncer.Sweep(t.Context())
			return !allowed(t, w, member)
		}, 60*time.Second, 10*time.Millisecond)
	})

	t.Run("A membership changed while a reconcile holds the Product waits for it", func(t *testing.T) {
		w, member, powerless := given(t)
		syncer, memberships := givenHookedSyncer(t)
		var duringErr error
		// The first bulk read is the sync's, the second the exclusive step's.
		memberships.hook = func(context.Context) {
			memberships.hook = func(context.Context) {
				setRole(t, w, member, powerless)
				duringErr = AuthzSyncer.Sync(t.Context(), membershipsOf(w))
			}
		}

		require.NoError(t, syncer.Reconcile(t.Context(), w.productID))

		require.ErrorIs(t, duringErr, fgasync.ErrLockBusy)
		require.Eventually(t, func() bool {
			AuthzSyncer.Sweep(t.Context())
			return !allowed(t, w, member)
		}, 60*time.Second, 10*time.Millisecond)
	})
}
