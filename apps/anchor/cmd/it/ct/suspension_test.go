package ct_test

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	ct "github.com/nanostack-dev/anchor/clients/go"
	"github.com/nanostack-dev/nanostack-framework/pkg/ids"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	itshared "anchor/cmd/it/shared"
	itdsl "anchor/cmd/it/shared/dsl"
)

// suspensions calls the suspend and reactivate routes as the product owner's
// platform session, the only credential they accept.
type suspensions struct {
	t       *testing.T
	product *itdsl.ProductContext
	client  *ct.ClientWithResponses
}

func suspensionsOf(t *testing.T, product *itdsl.ProductContext) suspensions {
	t.Helper()
	return suspensions{t: t, product: product, client: product.OwnerAuthenticatedClient()}
}

func (s suspensions) ownerEmail() string {
	s.t.Helper()
	me, err := s.client.GetCurrentUserWithResponse(context.Background())
	require.NoError(s.t, err)
	require.Equal(s.t, http.StatusOK, me.StatusCode(), string(me.Body))
	return me.JSON200.Email
}

func (s suspensions) suspendUserRaw(userID, reason string) *ct.SuspendProductUserResponse {
	s.t.Helper()
	resp, err := s.client.SuspendProductUserWithResponse(context.Background(), s.product.ProductID, userID,
		ct.SuspendProductUserJSONRequestBody{Reason: reason})
	require.NoError(s.t, err)
	return resp
}

func (s suspensions) suspendUser(userID, reason string) ct.ProductUserResponse {
	s.t.Helper()
	resp := s.suspendUserRaw(userID, reason)
	require.Equal(s.t, http.StatusOK, resp.StatusCode(), string(resp.Body))
	return *resp.JSON200
}

func (s suspensions) reactivateUser(userID, reason string) ct.ProductUserResponse {
	s.t.Helper()
	resp, err := s.client.ReactivateProductUserWithResponse(context.Background(), s.product.ProductID, userID,
		ct.ReactivateProductUserJSONRequestBody{Reason: reason})
	require.NoError(s.t, err)
	require.Equal(s.t, http.StatusOK, resp.StatusCode(), string(resp.Body))
	return *resp.JSON200
}

func (s suspensions) suspendOrganizationRaw(organizationID, reason string) *ct.SuspendOrganizationResponse {
	s.t.Helper()
	resp, err := s.client.SuspendOrganizationWithResponse(context.Background(), s.product.ProductID, organizationID,
		ct.SuspendOrganizationJSONRequestBody{Reason: reason})
	require.NoError(s.t, err)
	return resp
}

func (s suspensions) suspendOrganization(organizationID, reason string) ct.ProductOrganizationResponse {
	s.t.Helper()
	resp := s.suspendOrganizationRaw(organizationID, reason)
	require.Equal(s.t, http.StatusOK, resp.StatusCode(), string(resp.Body))
	return *resp.JSON200
}

func (s suspensions) reactivateOrganization(organizationID, reason string) ct.ProductOrganizationResponse {
	s.t.Helper()
	resp, err := s.client.ReactivateOrganizationWithResponse(context.Background(), s.product.ProductID,
		organizationID, ct.ReactivateOrganizationJSONRequestBody{Reason: reason})
	require.NoError(s.t, err)
	require.Equal(s.t, http.StatusOK, resp.StatusCode(), string(resp.Body))
	return *resp.JSON200
}

func countSuspensionRecords(t *testing.T, productID, subjectID string) int {
	t.Helper()
	var count int
	require.NoError(t, testDB.QueryRowContext(t.Context(),
		`SELECT COUNT(*) FROM suspension_records WHERE product_id = $1 AND subject_id = $2`,
		productID, subjectID).Scan(&count))
	return count
}

func countClerkBanSyncJobs(t *testing.T, productID, productUserID string) int {
	t.Helper()
	var count int
	require.NoError(t, testDB.QueryRowContext(t.Context(), `
		SELECT COUNT(*) FROM pgqueue_jobs
		WHERE queue_name = 'clerk-ban-sync'
		  AND convert_from(payload, 'UTF8')::jsonb ->> 'product_id' = $1
		  AND convert_from(payload, 'UTF8')::jsonb ->> 'product_user_id' = $2`,
		productID, productUserID).Scan(&count))
	return count
}

func TestSuspendProductUser(t *testing.T) {
	t.Parallel()

	t.Run("A platform user suspends a product user, which access evaluation then denies", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		sink := w.product.CaptureEvents()
		s := suspensionsOf(t, w.product)

		suspended := s.suspendUser(w.userID, "Chargeback on the last invoice")

		assert.Equal(t, ct.Suspended, suspended.Status)
		require.NotNil(t, suspended.Suspension)
		assert.Equal(t, "Chargeback on the last invoice", suspended.Suspension.Reason)
		assert.Equal(t, s.ownerEmail(), suspended.Suspension.ActorEmail)
		assert.WithinDuration(t, time.Now(), suspended.Suspension.SuspendedAt, time.Minute)

		event := sink.WaitFor("product_user.suspended", map[string]string{
			"product_user_id": w.userID,
			"external_id":     w.externalID,
			"reason":          "Chargeback on the last invoice",
			"actor_email":     suspended.Suspension.ActorEmail,
		})
		assert.NotEmpty(t, event.Field("suspension_record_id"))
		assert.Equal(t, 1, countClerkBanSyncJobs(t, w.product.ProductID, w.userID),
			"the suspend queues the Clerk ban in its transaction")

		read, err := w.product.AllScopeAPIKeyClient().GetProductUserWithResponse(
			context.Background(), w.product.ProductID, w.userID)
		require.NoError(t, err)
		require.Equal(t, http.StatusOK, read.StatusCode(), string(read.Body))
		assert.Equal(t, suspended.Suspension, read.JSON200.Suspension, "a read carries the suspension in force")

		response := w.access.User(w.externalID).InOrganization(w.orgA.Id).Can(w.read).Decide()
		requireDenied(t, response, ct.SUBJECTSUSPENDED)
	})

	t.Run("Suspending a suspended product user changes nothing", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		sink := w.product.CaptureEvents()
		s := suspensionsOf(t, w.product)
		first := s.suspendUser(w.userID, "Fraud review")
		sink.WaitFor("product_user.suspended", map[string]string{"product_user_id": w.userID})

		again := s.suspendUser(w.userID, "A second reason")

		assert.Equal(t, ct.Suspended, again.Status)
		assert.Equal(t, first.Suspension, again.Suspension, "the first suspension stays in force")
		assert.Equal(t, 1, countSuspensionRecords(t, w.product.ProductID, w.userID))
		assert.Equal(t, 1, countClerkBanSyncJobs(t, w.product.ProductID, w.userID))
		assert.Equal(t, 1, sink.Count("product_user.suspended"))
	})

	t.Run("Reactivating restores access and clears the suspension", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		sink := w.product.CaptureEvents()
		s := suspensionsOf(t, w.product)
		s.suspendUser(w.userID, "Fraud review")

		reactivated := s.reactivateUser(w.userID, "Review cleared")

		assert.Equal(t, ct.Active, reactivated.Status)
		assert.Nil(t, reactivated.Suspension)
		sink.WaitFor("product_user.reactivated", map[string]string{
			"product_user_id": w.userID, "reason": "Review cleared",
		})
		assert.Equal(t, 2, countSuspensionRecords(t, w.product.ProductID, w.userID))
		response := w.access.User(w.externalID).InOrganization(w.orgA.Id).Can(w.read).Decide()
		assert.True(t, response.Decision, "a reactivated member reaches its access again")
	})

	t.Run("Reactivating an active product user changes nothing", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		s := suspensionsOf(t, w.product)

		reactivated := s.reactivateUser(w.userID, "Nothing to lift")

		assert.Equal(t, ct.Active, reactivated.Status)
		assert.Nil(t, reactivated.Suspension)
		assert.Zero(t, countSuspensionRecords(t, w.product.ProductID, w.userID))
		assert.Zero(t, countClerkBanSyncJobs(t, w.product.ProductID, w.userID))
	})

	t.Run("A Clerk update after a suspend keeps the product user suspended", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		createActiveClerkIntegrationInstance(t, w.product)
		suspensionsOf(t, w.product).suspendUser(w.userID, "Fraud review")

		updatedEmail := itshared.Faker.Internet().Email()
		resp := sendClerkWebhook(t, w.product.ProductID,
			clerkUserUpdatedPayload(t, w.externalID, updatedEmail, "Renamed", "In Clerk"), clerkTestWebhookSecret)
		require.Equal(t, http.StatusOK, resp.StatusCode(), string(resp.Body))

		var got ct.ProductUserResponse
		require.Eventually(t, func() bool {
			read, err := w.product.AllScopeAPIKeyClient().GetProductUserWithResponse(
				context.Background(), w.product.ProductID, w.userID)
			if err != nil || read.JSON200 == nil {
				return false
			}
			got = *read.JSON200
			return got.Email == updatedEmail
		}, 10*time.Second, 200*time.Millisecond, "Clerk's email reaches the user")
		assert.Equal(t, ct.Suspended, got.Status, "a Clerk sync does not lift a suspension")
		require.NotNil(t, got.Suspension)
		assert.Equal(t, "Fraud review", got.Suspension.Reason)
	})

	t.Run("Concurrent suspends write one record and one event", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		sink := w.product.CaptureEvents()
		s := suspensionsOf(t, w.product)

		const attempts = 6
		statuses := make([]int, attempts)
		var wg sync.WaitGroup
		for attempt := range attempts {
			wg.Go(func() {
				resp, err := s.client.SuspendProductUserWithResponse(t.Context(), w.product.ProductID, w.userID,
					ct.SuspendProductUserJSONRequestBody{Reason: "Concurrent suspend"})
				if err == nil {
					statuses[attempt] = resp.StatusCode()
				}
			})
		}
		wg.Wait()

		for _, status := range statuses {
			assert.Equal(t, http.StatusOK, status, "statuses: %v", statuses)
		}
		assert.Equal(t, 1, countSuspensionRecords(t, w.product.ProductID, w.userID))
		assert.Equal(t, 1, countClerkBanSyncJobs(t, w.product.ProductID, w.userID))
		sink.WaitFor("product_user.suspended", map[string]string{"product_user_id": w.userID})
		assert.Equal(t, 1, sink.Count("product_user.suspended"))
	})
}

func TestSuspensionRouteRefusals(t *testing.T) {
	t.Parallel()
	product := createTestProductContext(t)
	user := createDSLProductUser(t, product)
	organization := product.CreateOrganization(t, "Org-"+itshared.Faker.UUID().V4(), nil)
	s := suspensionsOf(t, product)

	t.Run("A product API key, even with every scope, cannot suspend or reactivate", func(t *testing.T) {
		t.Parallel()
		key := product.AllScopeAPIKeyClient()
		body := ct.SuspensionChangeRequest{Reason: "From a product backend"}
		ctx := context.Background()

		suspendUser, err := key.SuspendProductUserWithResponse(ctx, product.ProductID, user.ID, body)
		require.NoError(t, err)
		reactivateUser, err := key.ReactivateProductUserWithResponse(ctx, product.ProductID, user.ID, body)
		require.NoError(t, err)
		suspendOrg, err := key.SuspendOrganizationWithResponse(ctx, product.ProductID, organization.Id, body)
		require.NoError(t, err)
		reactivateOrg, err := key.ReactivateOrganizationWithResponse(ctx, product.ProductID, organization.Id, body)
		require.NoError(t, err)

		for _, status := range []int{
			suspendUser.StatusCode(), reactivateUser.StatusCode(),
			suspendOrg.StatusCode(), reactivateOrg.StatusCode(),
		} {
			assert.Equal(t, http.StatusUnauthorized, status)
		}
		assert.Zero(t, countSuspensionRecords(t, product.ProductID, user.ID))
	})

	t.Run("A blank or too long reason is refused", func(t *testing.T) {
		t.Parallel()
		for name, reason := range map[string]string{
			"empty":    "",
			"blank":    "   ",
			"too long": strings.Repeat("r", 501),
		} {
			userResp := s.suspendUserRaw(user.ID, reason)
			assert.Equal(t, http.StatusBadRequest, userResp.StatusCode(), "%s: %s", name, userResp.Body)
			orgResp := s.suspendOrganizationRaw(organization.Id, reason)
			assert.Equal(t, http.StatusBadRequest, orgResp.StatusCode(), "%s: %s", name, orgResp.Body)
		}
		assert.Equal(t, http.StatusOK, s.suspendUserRaw(createDSLProductUser(t, product).ID,
			strings.Repeat("r", 500)).StatusCode(), "a 500-character reason is accepted")
		assert.Zero(t, countSuspensionRecords(t, product.ProductID, user.ID))
	})

	t.Run("An unknown product user or organization is not found", func(t *testing.T) {
		t.Parallel()
		assert.Equal(t, http.StatusNotFound, s.suspendUserRaw(ids.MustNew("pusr"), "Unknown").StatusCode())
		assert.Equal(t, http.StatusNotFound,
			s.suspendOrganizationRaw(missingOrganizationID(), "Unknown").StatusCode())
	})
}

func TestSuspendedProductUserCannotJoin(t *testing.T) {
	t.Parallel()

	t.Run("Adding a suspended product user as a member is refused", func(t *testing.T) {
		t.Parallel()
		w := newWorld(t)
		userID := w.newProductUser(uniqueEmail())
		suspensionsOf(t, w.product).suspendUser(userID, "Fraud review")

		resp, err := w.product.AllScopeAPIKeyClient().AddOrganizationMemberWithResponse(
			context.Background(), w.product.ProductID, w.organizationID,
			ct.AddOrganizationMemberJSONRequestBody{ProductUserId: userID, RoleId: new(w.roleID)},
		)
		require.NoError(t, err)
		require.Equal(t, http.StatusConflict, resp.StatusCode(), string(resp.Body))
		assert.Equal(t, "PRODUCT_USER_SUSPENDED", resp.JSON409.Errors[0].Code)
		assert.Equal(t, http.StatusNotFound, w.memberRaw(w.organizationID, userID).StatusCode())
	})

	t.Run("Accepting an invitation as a suspended product user is refused", func(t *testing.T) {
		t.Parallel()
		w := newWorld(t)
		userID := w.newProductUser(uniqueEmail())
		invitation := w.invitations.Create(w.organizationID, ct.CreateOrganizationInvitationJSONRequestBody{
			Email: openapi_types.Email(uniqueEmail()), RoleId: new(w.roleID),
		})
		suspensionsOf(t, w.product).suspendUser(userID, "Fraud review")

		resp := w.acceptRaw(invitation.Id, userID)

		require.Equal(t, http.StatusConflict, resp.StatusCode(), string(resp.Body))
		assert.Equal(t, "PRODUCT_USER_SUSPENDED", resp.JSON409.Errors[0].Code)
		assert.Equal(t, http.StatusNotFound, w.memberRaw(w.organizationID, userID).StatusCode())
	})
}

func TestSuspendOrganization(t *testing.T) {
	t.Parallel()

	t.Run("A suspended organization denies its members and API keys every action", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		sink := w.product.CaptureEvents()
		s := suspensionsOf(t, w.product)

		suspended := s.suspendOrganization(w.orgA.Id, "Unpaid invoices")

		assert.Equal(t, ct.OrganizationStatusSuspended, suspended.Status)
		require.NotNil(t, suspended.Suspension)
		assert.Equal(t, "Unpaid invoices", suspended.Suspension.Reason)
		assert.Equal(t, s.ownerEmail(), suspended.Suspension.ActorEmail)
		sink.WaitFor("organization.suspended", map[string]string{
			"organization_id": w.orgA.Id, "reason": "Unpaid invoices",
		})

		member := w.access.User(w.externalID).InOrganization(w.orgA.Id).Can(w.read, w.update, w.remove).Decide()
		requireDenied(t, member, ct.ORGANIZATIONSUSPENDED)
		require.Len(t, member.Evaluations, 3)
		for _, evaluation := range member.Evaluations {
			assert.False(t, evaluation.Decision)
		}
		key := w.access.APIKey(w.apiKey).InOrganization(w.orgA.Id).Can(w.read).Decide()
		requireDenied(t, key, ct.ORGANIZATIONSUSPENDED)

		read, err := w.product.AllScopeAPIKeyClient().GetProductOrganizationWithResponse(
			context.Background(), w.product.ProductID, w.orgA.Id, nil)
		require.NoError(t, err)
		require.Equal(t, http.StatusOK, read.StatusCode(), string(read.Body))
		assert.Equal(t, ct.OrganizationStatusSuspended, read.JSON200.Status)
		assert.Equal(t, suspended.Suspension, read.JSON200.Suspension)
	})

	t.Run("The owner's session lists a user's organizations with their status", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		createDSLMembership(t, w.product, w.userID, w.orgB.Id, w.role.ID)
		s := suspensionsOf(t, w.product)
		s.suspendOrganization(w.orgB.Id, "Unpaid invoices")

		resp, err := s.client.SearchUserOrganizationsWithResponse(context.Background(), w.product.ProductID,
			w.userID, nil, ct.SearchUserOrganizationsJSONRequestBody{})

		require.NoError(t, err)
		require.Equal(t, http.StatusOK, resp.StatusCode(), string(resp.Body))
		statuses := map[string]ct.OrganizationStatus{}
		for _, item := range resp.JSON200.Items {
			statuses[item.Organization.Id] = item.Organization.Status
		}
		assert.Equal(t, map[string]ct.OrganizationStatus{
			w.orgA.Id: ct.OrganizationStatusActive,
			w.orgB.Id: ct.OrganizationStatusSuspended,
		}, statuses)
	})

	t.Run("Another organization's members are not affected", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		w.member(t, w.orgB.Id, w.role.ID)
		suspensionsOf(t, w.product).suspendOrganization(w.orgB.Id, "Unpaid invoices")

		response := w.access.User(w.externalID).InOrganization(w.orgA.Id).Can(w.read).Decide()

		assert.True(t, response.Decision)
	})

	t.Run("A non-member of a suspended organization still learns only that it is not a member", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		suspensionsOf(t, w.product).suspendOrganization(w.orgB.Id, "Unpaid invoices")

		response := w.access.User(w.externalID).InOrganization(w.orgB.Id).Can(w.read).Decide()

		requireDenied(t, response, ct.NOTAMEMBER)
	})

	t.Run("Reactivating restores access, and repeating either change writes nothing", func(t *testing.T) {
		t.Parallel()
		w := newAccessWorld(t)
		sink := w.product.CaptureEvents()
		s := suspensionsOf(t, w.product)
		s.suspendOrganization(w.orgA.Id, "Unpaid invoices")
		s.suspendOrganization(w.orgA.Id, "Again")

		reactivated := s.reactivateOrganization(w.orgA.Id, "Paid")
		s.reactivateOrganization(w.orgA.Id, "Paid again")

		assert.Equal(t, ct.OrganizationStatusActive, reactivated.Status)
		assert.Nil(t, reactivated.Suspension)
		sink.WaitFor("organization.reactivated", map[string]string{"organization_id": w.orgA.Id})
		assert.Equal(t, 1, sink.Count("organization.suspended"))
		assert.Equal(t, 1, sink.Count("organization.reactivated"))
		assert.Equal(t, 2, countSuspensionRecords(t, w.product.ProductID, w.orgA.Id))
		assert.True(t, w.access.User(w.externalID).InOrganization(w.orgA.Id).Can(w.read).Decide().Decision)
		assert.True(t, w.access.APIKey(w.apiKey).InOrganization(w.orgA.Id).Can(w.read).Decide().Decision)
	})

	t.Run("The license read reports the organization's current status", func(t *testing.T) {
		t.Parallel()
		w := newLicensedWorld(t)
		s := suspensionsOf(t, w.product)
		assert.Equal(t, ct.OrganizationStatusActive, w.License().Get().OrganizationStatus)

		s.suspendOrganization(w.OrganizationID(), "Unpaid invoices")
		assert.Equal(t, ct.OrganizationStatusSuspended, w.License().Get().OrganizationStatus,
			"a cached license never hides a suspend")

		s.reactivateOrganization(w.OrganizationID(), "Paid")
		assert.Equal(t, ct.OrganizationStatusActive, w.License().Get().OrganizationStatus)
	})
}
