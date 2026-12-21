package service_test

import (
	"context"
	"log/slog"
	"testing"

	"github.com/nanostack-dev/nanostack-framework/pkg/functional"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	accesssvc "anchor/internal/access/service"
	"anchor/internal/applog"
	"anchor/internal/domain/organization"
	"anchor/internal/domain/product/role"
	"anchor/internal/domain/product/user"
	"anchor/internal/repository"
)

// productUsers finds every external ID as one product user of the given status.
type productUsers struct {
	repository.ProductUserRepository
	status user.ProductUserStatus
}

func (p productUsers) FindByExternalID(
	_ context.Context, productID, externalID string,
) (functional.Option[user.ProductUser], error) {
	return functional.Some(user.ProductUser{
		ID: "pusr_1", ProductID: productID, ExternalID: &externalID, Email: "ada@example.com", Status: p.status,
	}), nil
}

// memberships finds every product user a member of testOrganization, of the
// given status, holding a role that lists document:view.
type memberships struct {
	repository.OrganizationMembershipRepository
	organizationStatus organization.Status
}

func (m memberships) FindByProductUserIDAndOrgID(
	_ context.Context, _, _, organizationID string, _ bool,
) (functional.Option[user.OrganizationMembership], error) {
	return functional.Some(user.OrganizationMembership{
		OrganizationID:     organizationID,
		OrganizationName:   "Acme",
		OrganizationStatus: string(m.organizationStatus),
		Role:               &role.Ref{ID: "prole_1", Name: "Reader"},
		RolePermissions:    []string{"document:view"},
	}), nil
}

// organizations finds every organization, of the given status.
type organizations struct {
	repository.OrganizationRepository
	status organization.Status
}

func (o organizations) FindByProductAndID(
	_ context.Context, productID, id string,
) (functional.Option[organization.Organization], error) {
	return functional.Some(organization.Organization{ID: id, ProductID: productID, Status: o.status}), nil
}

func userEvaluator(status user.ProductUserStatus) accesssvc.Evaluator {
	return evaluatorOf(status, organization.StatusActive)
}

func evaluatorOf(userStatus user.ProductUserStatus, organizationStatus organization.Status) accesssvc.Evaluator {
	discard := slog.New(slog.DiscardHandler)
	return accesssvc.NewEvaluator(productUsers{status: userStatus}, memberships{organizationStatus: organizationStatus},
		organizations{status: organizationStatus}, keyService{}, holdsAll{},
		documentTypes{}, registry{}, nil, discard, applog.Scoped{Logger: discard})
}

func TestEvaluateUserStatus(t *testing.T) {
	ask := accesssvc.Ask("prd").User("user_ext_1").InOrganization(testOrganization).Can("document:view")

	t.Run("a suspended member holding the permission is denied as suspended", func(t *testing.T) {
		decision, err := userEvaluator(user.ProductUserStatusSuspended).Evaluate(t.Context(), ask)

		require.NoError(t, err)
		assert.False(t, decision.Allowed)
		assert.Equal(t, accesssvc.ReasonSubjectSuspended, decision.Reason)
		require.Len(t, decision.Items, 1)
		assert.Equal(t, accesssvc.ReasonSubjectSuspended, decision.Items[0].Reason)
		assert.Nil(t, decision.Identity)
	})

	for _, status := range []user.ProductUserStatus{user.ProductUserStatusActive, user.ProductUserStatusInvited} {
		t.Run("an "+string(status)+" member holding the permission is allowed", func(t *testing.T) {
			decision, err := userEvaluator(status).Evaluate(t.Context(), ask)

			require.NoError(t, err)
			assert.True(t, decision.Allowed)
		})
	}
}

func TestEvaluateOrganizationStatus(t *testing.T) {
	member := accesssvc.Ask("prd").
		User("user_ext_1").
		InOrganization(testOrganization).
		Can("document:view", "document:edit")
	key := accesssvc.Ask("prd").APIKey("key").InOrganization(testOrganization).Can("document:view")

	t.Run("a member of a suspended organization is denied every action as organization suspended", func(t *testing.T) {
		decision, err := evaluatorOf(
			user.ProductUserStatusActive,
			organization.StatusSuspended,
		).Evaluate(t.Context(), member)

		require.NoError(t, err)
		assert.False(t, decision.Allowed)
		assert.Equal(t, accesssvc.ReasonOrganizationSuspended, decision.Reason)
		require.Len(t, decision.Items, 2)
		for _, item := range decision.Items {
			assert.Equal(t, accesssvc.ReasonOrganizationSuspended, item.Reason)
		}
		assert.Nil(t, decision.Identity)
	})

	t.Run("a suspended member of a suspended organization is denied as suspended first", func(t *testing.T) {
		decision, err := evaluatorOf(
			user.ProductUserStatusSuspended,
			organization.StatusSuspended,
		).Evaluate(t.Context(), member)

		require.NoError(t, err)
		assert.Equal(t, accesssvc.ReasonSubjectSuspended, decision.Reason)
	})

	t.Run("an API key of a suspended organization is denied as organization suspended", func(t *testing.T) {
		decision, err := evaluatorOf(
			user.ProductUserStatusActive,
			organization.StatusSuspended,
		).Evaluate(t.Context(), key)

		require.NoError(t, err)
		assert.False(t, decision.Allowed)
		assert.Equal(t, accesssvc.ReasonOrganizationSuspended, decision.Reason)
	})

	t.Run("an API key naming another organization learns nothing of its own organization's status", func(t *testing.T) {
		other := accesssvc.Ask("prd").APIKey("key").InOrganization("org_other").Can("document:view")

		decision, err := evaluatorOf(
			user.ProductUserStatusActive,
			organization.StatusSuspended,
		).Evaluate(t.Context(), other)

		require.NoError(t, err)
		assert.Equal(t, accesssvc.ReasonNotAMember, decision.Reason)
	})

	t.Run("a member and a key of an active organization are allowed", func(t *testing.T) {
		evaluator := evaluatorOf(user.ProductUserStatusActive, organization.StatusActive)
		for _, request := range []accesssvc.Request{member, key} {
			decision, err := evaluator.Evaluate(t.Context(), request)

			require.NoError(t, err)
			assert.True(t, decision.Allowed)
		}
	})
}
