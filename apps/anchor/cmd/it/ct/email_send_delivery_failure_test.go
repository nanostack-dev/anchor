package ct_test

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"testing"

	ct "github.com/nanostack-dev/anchor/clients/go"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestEmailSendDeliveryFailure verifies that when the configured SMTP
// integration cannot deliver (here: the relay refuses the connection), the API
// returns a modelled EMAIL_DELIVERY_FAILED error rather than a generic
// "unhandled error" 500. Delivery failure is a known operational outcome, so it
// must carry a stable, machine-readable code for callers and dashboards.
func TestEmailSendDeliveryFailure(t *testing.T) {
	t.Parallel()

	t.Run("A failed SMTP delivery records the failure without reporting the email as sent", func(t *testing.T) {
		t.Parallel()

		tc := newEmailTestCtx(t)
		unreachableSMTPInstance(t, tc)
		client := tc.product.OwnerAuthenticatedClient()

		tplID := publishTemplate(t, client, tc, "Hello {{ .name }}", "<p>Hi {{ .name }}</p>")

		vars := map[string]any{"name": "Bob"}
		resp, sendErr := client.SendEmailWithResponse(
			context.Background(),
			tc.product.ProductID,
			ct.SendEmailJSONRequestBody{
				TemplateId: &tplID,
				ToAddress:  openapi_types.Email("bob@example.com"),
				Variables:  &vars,
			},
		)
		require.NoError(t, sendErr)
		assert.Equal(t, http.StatusInternalServerError, resp.StatusCode())

		// The generated client does not model a 500 body, so decode the standard
		// error envelope directly.
		var env ct.ApiErrorResponse
		require.NoError(t, json.Unmarshal(resp.Body, &env))
		require.Len(t, env.Errors, 1)
		assert.Equal(t, "EMAIL_DELIVERY_FAILED", env.Errors[0].Code)
		// The underlying transport cause must never leak to the client.
		assert.NotContains(t, env.Errors[0].Message, "connection refused")
		assert.NotContains(t, env.Errors[0].Message, "dial")

		// The persisted send record's last_error must also be sanitized (never
		// leaking internal IPs, ports, or raw dial errors).
		list, listErr := client.SearchEmailSendsWithResponse(
			context.Background(),
			tc.product.ProductID,
			ct.SearchEmailSendsJSONRequestBody{},
		)
		require.NoError(t, listErr)
		require.Equal(t, http.StatusOK, list.StatusCode())
		require.Len(t, list.JSON200.Items, 1)
		assert.Equal(t, "FAILED", string(list.JSON200.Items[0].Status))
		require.NotNil(t, list.JSON200.Items[0].LastError)
		assert.NotContains(t, *list.JSON200.Items[0].LastError, "127.0.0.1")
		assert.NotContains(t, *list.JSON200.Items[0].LastError, "connection refused")
		assert.NotContains(t, *list.JSON200.Items[0].LastError, "dial")
	})

	t.Run("A failed SMTP delivery does not persist raw peer banners into last_error", func(t *testing.T) {
		t.Parallel()

		ln, listenErr := net.Listen("tcp", "127.0.0.1:0")
		require.NoError(t, listenErr)
		t.Cleanup(func() { _ = ln.Close() })
		go func() {
			for {
				conn, acceptErr := ln.Accept()
				if acceptErr != nil {
					return
				}
				_, _ = conn.Write([]byte("554 internal-redis-host SECRET_BANNER_LEAK\r\n"))
				_ = conn.Close()
			}
		}()

		tc := newEmailTestCtx(t)
		addr := ln.Addr().(*net.TCPAddr)
		seedSMTPInstanceAt(t, tc, addr.IP.String(), addr.Port)
		client := tc.product.OwnerAuthenticatedClient()

		tplID := publishTemplate(t, client, tc, "Hello", "<p>Hello</p>")

		vars := map[string]any{}
		resp, sendErr := client.SendEmailWithResponse(
			context.Background(),
			tc.product.ProductID,
			ct.SendEmailJSONRequestBody{
				TemplateId: &tplID,
				ToAddress:  openapi_types.Email("alice@example.com"),
				Variables:  &vars,
			},
		)
		require.NoError(t, sendErr)
		assert.Equal(t, http.StatusInternalServerError, resp.StatusCode())

		list, listErr := client.SearchEmailSendsWithResponse(
			context.Background(),
			tc.product.ProductID,
			ct.SearchEmailSendsJSONRequestBody{},
		)
		require.NoError(t, listErr)
		require.Equal(t, http.StatusOK, list.StatusCode())
		require.Len(t, list.JSON200.Items, 1)
		assert.Equal(t, "FAILED", string(list.JSON200.Items[0].Status))
		require.NotNil(t, list.JSON200.Items[0].LastError)
		assert.NotContains(t, *list.JSON200.Items[0].LastError, "SECRET_BANNER_LEAK")
		assert.NotContains(t, *list.JSON200.Items[0].LastError, "internal-redis-host")
		assert.NotContains(t, *list.JSON200.Items[0].LastError, "127.0.0.1")
	})
}
