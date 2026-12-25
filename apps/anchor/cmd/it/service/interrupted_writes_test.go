package service_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"anchor/internal/domain/email"
	"anchor/internal/domain/integration"
	"anchor/internal/domain/organization"
	"anchor/internal/domain/product/user"
	emailrepo "anchor/internal/email/repository"
	emailservice "anchor/internal/email/service"
	"anchor/internal/repository"
	"anchor/internal/service"
)

// competingMemberships runs a competing request right after the first
// membership read, which is where another replica can commit.
type competingMemberships struct {
	repository.OrganizationMembershipRepository

	once    sync.Once
	compete func()
}

func (r *competingMemberships) FindByProductUserID(
	ctx context.Context, productID, productUserID string, includePermissions bool,
) ([]user.OrganizationMembership, error) {
	found, err := r.OrganizationMembershipRepository.FindByProductUserID(
		ctx, productID, productUserID, includePermissions,
	)
	r.once.Do(r.compete)
	return found, err
}

func TestCreateWithMemberAfterACompetingCreate(t *testing.T) {
	t.Run("A create that a competing create overtook returns its organization", func(t *testing.T) {
		fixture := GivenATenantAndProduct(t)
		input := organization.CreateOrganizationWithMemberInput{
			TenantID: fixture.Tenant.ID, ProductID: fixture.Product.ID, Name: "Acme",
			ProductUserID: givenProductUser(t, fixture.Product.ID),
		}
		var winner organization.OrganizationWithMemberResult
		memberships := &competingMemberships{
			OrganizationMembershipRepository: MembershipRepo,
			compete: func() {
				var err error
				winner, err = OrganizationService.CreateWithMember(t.Context(), input)
				require.NoError(t, err)
			},
		}
		overtaken := service.NewOrganizationService(
			OrganizationRepo, memberships, ProductUserRepo, ProductRoleRepo, ResourceTypeService,
			RoleAssignmentService, Components.OrganizationLicenseService, Components.LicenseTemplateService,
			Transactor, Components.PglockClient, Components.Emitter, slog.New(slog.DiscardHandler),
		)

		result, err := overtaken.CreateWithMember(t.Context(), input)

		require.NoError(t, err)
		assert.Equal(t, winner.Organization.ID, result.Organization.ID)
		assert.True(t, result.WasExisting)
	})
}

// failingVersions refuses the first version write.
type failingVersions struct {
	emailrepo.TemplateVersionRepository

	err error
}

func (r failingVersions) Create(context.Context, email.TemplateVersion) (email.TemplateVersion, error) {
	return email.TemplateVersion{}, r.err
}

func TestCreateEmailTemplateAfterAFailedCreate(t *testing.T) {
	t.Run("A create that failed on the draft leaves the slug free", func(t *testing.T) {
		fixture := GivenATenantAndProduct(t)
		input := email.CreateTemplateInput{
			TenantID: fixture.Tenant.ID, ProductID: fixture.Product.ID, Slug: "welcome-" + uuid.NewString(),
			Name: "Welcome", Subject: "Hello", BodyHTML: "<p>Hi</p>",
		}
		outage := errors.New("connection lost")
		interrupted := emailservice.NewEmailService(
			Transactor, Components.EmailRepositoryTemplateRepository,
			failingVersions{TemplateVersionRepository: Components.TemplateVersionRepository, err: outage},
			Components.SendRecordRepository, IntegrationInstanceRepo, Components.Registry, Components.Renderer,
			slog.New(slog.DiscardHandler),
		)
		_, err := interrupted.CreateTemplate(t.Context(), input)
		require.ErrorIs(t, err, outage)

		created, err := Components.EmailService.CreateTemplate(t.Context(), input)

		require.NoError(t, err)
		assert.NotNil(t, created.DraftVersionID)
	})
}

func TestReconcileSchedulerStartLog(t *testing.T) {
	t.Run("A second Clerk key does not log a scheduler start", func(t *testing.T) {
		withKey := func(svc service.IntegrationService) {
			fixture := GivenATenantAndProduct(t)
			_, err := svc.CreateInstance(t.Context(), integration.CreateInstanceInput{
				TenantID: fixture.Tenant.ID, ProductID: fixture.Product.ID,
				ProviderType: integration.ProviderTypeClerk,
				ConfigJSON:   json.RawMessage(`{"api_key":"sk_test_scheduler_log"}`),
			})
			require.NoError(t, err)
		}
		withKey(IntegrationService)
		var logs bytes.Buffer
		logged := service.NewIntegrationService(
			IntegrationInstanceRepo, IntegrationEventRepo, IntegrationAuditLogRepo, Components.Registry, Queue,
			Components.PglockClient, TestDB, Transactor, slog.New(slog.NewJSONHandler(&logs, nil)),
			Components.CoreConfig,
		)

		withKey(logged)

		assert.Contains(t, logs.String(), "integration instance created")
		assert.NotContains(t, logs.String(), "reconcile scheduler started")
	})
}
