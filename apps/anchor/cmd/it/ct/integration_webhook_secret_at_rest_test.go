package ct_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	ct "github.com/nanostack-dev/anchor/clients/go"
	"github.com/stretchr/testify/require"
)

// storedWebhookSecret reads the column as it is at rest.
func storedWebhookSecret(t *testing.T, instanceID string) string {
	t.Helper()
	var stored string
	require.NoError(t, testDB.QueryRowContext(t.Context(),
		"SELECT webhook_secret FROM integration_instances WHERE id = $1", instanceID).Scan(&stored))
	return stored
}

func TestWebhookSecretThatCannotBeDecrypted(t *testing.T) {
	t.Parallel()

	t.Run("An update of another field keeps the stored secret", func(t *testing.T) {
		t.Parallel()
		productContext := createTestProductContext(t)
		instance := createActiveClerkIntegrationInstance(t, productContext)
		// A key version this deployment does not hold.
		unreadable := strings.Replace(storedWebhookSecret(t, instance.Id), "v1", "v9", 1)
		_, err := testDB.ExecContext(t.Context(),
			"UPDATE integration_instances SET webhook_secret = $1, status = 'INACTIVE' WHERE id = $2",
			unreadable, instance.Id)
		require.NoError(t, err)

		updateClerkIntegrationInstance(t, productContext, instance.Id,
			ct.UpdateIntegrationInstanceJSONRequestBody{IsEnabled: new(false)})

		require.Equal(t, unreadable, storedWebhookSecret(t, instance.Id))
	})
}

func TestWebhookSecretPastedWithSpaces(t *testing.T) {
	t.Parallel()

	t.Run("A secret with spaces around it verifies webhooks", func(t *testing.T) {
		t.Parallel()
		productContext := createTestProductContext(t)
		instance := createClerkIntegrationInstance(t, productContext)

		updated := updateClerkIntegrationInstance(t, productContext, instance.Id,
			ct.UpdateIntegrationInstanceJSONRequestBody{WebhookSecret: new(" " + clerkTestWebhookSecret + "\n")})

		require.Equal(t, "ACTIVE", string(updated.Status))
		payload := clerkUserCreatedPayload(t, "user_"+uniqueSlug(), uniqueSlug()+"@example.com", "Ada", "L")
		received := sendClerkWebhook(t, productContext.ProductID, payload, clerkTestWebhookSecret)
		require.Equal(t, http.StatusOK, received.StatusCode())
	})
}

func TestWebhookSecretIsEncryptedAtRest(t *testing.T) {
	t.Parallel()
	productContext := createTestProductContext(t)
	instance := createClerkIntegrationInstance(t, productContext)
	updateClerkIntegrationInstance(
		t,
		productContext,
		instance.Id,
		ct.UpdateIntegrationInstanceJSONRequestBody{WebhookSecret: new(clerkTestWebhookSecret)},
	)

	var storedSecret *string
	err := testDB.QueryRowContext(
		context.Background(),
		"SELECT webhook_secret FROM integration_instances WHERE id = $1",
		instance.Id,
	).Scan(&storedSecret)
	require.NoError(t, err)
	require.NotNil(t, storedSecret, "webhook_secret column is NULL after update")

	require.NotEqual(t, clerkTestWebhookSecret, *storedSecret,
		"webhook_secret stored in plaintext at rest: %q", *storedSecret)
	require.NotContains(t, *storedSecret, strings.TrimPrefix(clerkTestWebhookSecret, "whsec_"),
		"webhook_secret key material stored in plaintext at rest: %q", *storedSecret)
}
