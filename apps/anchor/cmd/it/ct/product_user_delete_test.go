package ct_test

import (
	"context"
	"net/http"
	"testing"

	ct "github.com/nanostack-dev/anchor/clients/go"
	"github.com/nanostack-dev/nanostack-framework/pkg/ids"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDeleteProductUser(t *testing.T) {
	t.Parallel()
	ctx := context.Background()

	t.Run(
		"Deleting a product user succeeds", func(t *testing.T) {
			productContext := createTestProductContext(t)

			testUser := createDSLProductUser(t, productContext)
			assert.NotEmpty(t, testUser.ID, "test product user should have ID")

			// Use API key client with product_user:delete scope
			apiKeyDeleteClient, _ := productContext.CreateAPIKeyClientWithScopes([]string{"product_user:delete"})

			resp, err := apiKeyDeleteClient.DeleteProductUserWithResponse(
				ctx, productContext.ProductID, testUser.ID,
			)
			require.NoError(t, err, "delete product productuserservice request should not error")
			assert.Equal(
				t, 204, resp.StatusCode(),
				"delete product productuserservice should return 204 No Content",
			)

			// Use API key client with product_user:read scope to verify deletion
			apiKeyReadClient, _ := productContext.CreateAPIKeyClientWithScopes([]string{"product_user:read"})

			getResp, err := apiKeyReadClient.GetProductUserWithResponse(
				ctx, productContext.ProductID, testUser.ID,
			)
			require.NoError(
				t, err, "get deleted product productuserservice request should not error",
			)
			assert.Equal(
				t, 404, getResp.StatusCode(),
				"get deleted product productuserservice should return 404 Not Found",
			)
		},
	)

	t.Run("The API emits only when a row is deleted", func(t *testing.T) {
		productContext := createTestProductContext(t)
		sink := productContext.CaptureEvents()
		testUser := createDSLProductUser(t, productContext)
		apiKeyDeleteClient, _ := productContext.CreateAPIKeyClientWithScopes([]string{"product_user:delete"})

		for _, productUserID := range []string{testUser.ID, testUser.ID, ids.MustNew("puser")} {
			resp, err := apiKeyDeleteClient.DeleteProductUserWithResponse(
				ctx, productContext.ProductID, productUserID,
			)
			require.NoError(t, err)
			require.Equal(t, 204, resp.StatusCode())
		}

		sink.WaitFor("product_user.deleted", map[string]string{"product_user_id": testUser.ID})
		// The event is enqueued in the delete's transaction, so the job count is final once the 204 returns.
		assert.Equal(t, 1, countQueuedEvents(t, productContext.ProductID, "product_user.deleted"))
	})

	t.Run(
		"Deleting a user from another product emits no role assignment events and leaves the victim intact",
		func(t *testing.T) {
			productA := createTestProductContext(t)
			productA.CaptureEvents()
			attackerClient, _ := productA.CreateAPIKeyClientWithScopes([]string{"product_user:delete"})

			productB := createTestProductContext(t)
			productB.ResourceTypes().Create(ct.CreateProductResourceTypeJSONRequestBody{
				Slug:        "project",
				Name:        "Project",
				ParentTypes: []string{"organization"},
			})
			orgB := productB.CreateOrganization(t, "VictimOrg-"+ids.MustNew("ct"), nil)
			victimResourceExtID := "proj-confidential-" + ids.MustNew("ct")
			resourcesB := productB.Resources(orgB.Id)
			resourcesB.Put("project", victimResourceExtID, "Confidential Project", resourcesB.Top())

			roleResp, err := productB.AllScopeAPIKeyClient().CreateProductRoleWithResponse(
				ctx, productB.ProductID,
				ct.CreateProductRoleJSONRequestBody{
					Name:         "ProjectAdmin-" + ids.MustNew("ct"),
					ResourceType: ct.ResourceTypeSlug("project"),
				},
			)
			require.NoError(t, err)
			require.Equal(t, http.StatusCreated, roleResp.StatusCode(), string(roleResp.Body))
			roleB := roleResp.JSON201

			victimUser := productB.ProductUsers().Create(ct.CreateProductUserJSONRequestBody{
				ExternalId: new("ext-victim-" + ids.MustNew("ct")),
				Email:      "victim-" + ids.MustNew("ct") + "@example.test",
			})
			productB.Members(orgB.Id).Add(victimUser.Id, nil)
			productB.ResourceMembers(orgB.Id, "project", victimResourceExtID).Put(victimUser.Id, roleB.Id)

			delResp, err := attackerClient.DeleteProductUserWithResponse(ctx, productA.ProductID, victimUser.Id)
			require.NoError(t, err)
			require.Equal(t, http.StatusNoContent, delResp.StatusCode(), string(delResp.Body))

			// Events are enqueued in the delete transaction, so the queue count is final once 204 returns.
			assert.Equal(t, 0, countQueuedEvents(t, productA.ProductID, "resource.role_assignment.deleted"))
			assert.Equal(t, 0, countQueuedEvents(t, productA.ProductID, "product_user.deleted"))

			// Victim user and role assignment in Product B remain intact.
			getVictim, err := productB.AllScopeAPIKeyClient().
				GetProductUserWithResponse(ctx, productB.ProductID, victimUser.Id)
			require.NoError(t, err)
			assert.Equal(t, http.StatusOK, getVictim.StatusCode(), string(getVictim.Body))
		},
	)
}
