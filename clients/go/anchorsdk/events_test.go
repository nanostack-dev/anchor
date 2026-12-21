package anchorsdk_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/nanostack-dev/anchor/clients/go/anchorsdk"
)

func TestWebhookHandlerOrganizationCreated(t *testing.T) {
	t.Parallel()

	secret := mustSigningSecret(t)
	var got anchorsdk.OrganizationCreated
	handler, err := anchorsdk.Events(secret)
	if err != nil {
		t.Fatal(err)
	}
	handler.OrganizationCreated(func(_ context.Context, event anchorsdk.OrganizationCreated) error {
		got = event
		return nil
	})

	body := []byte(
		`{"type":"organization.created","timestamp":"2026-09-01T00:00:00.000000000Z","data":{"organization_id":"org_1"}}`,
	)
	now := time.Now()
	req := httptest.NewRequest(http.MethodPost, "/webhooks/anchor", bytes.NewReader(body))
	req.Header.Set("Webhook-Id", "pevt_test")
	req.Header.Set("Webhook-Timestamp", strconv.FormatInt(now.Unix(), 10))
	req.Header.Set("Webhook-Signature", signForTest(t, secret, "pevt_test", now, body))

	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status %d", recorder.Code)
	}
	if got.OrganizationID != "org_1" {
		t.Fatalf("organization id: %q", got.OrganizationID)
	}
}

func TestWebhookHandlerRejectsTamperedBody(t *testing.T) {
	t.Parallel()

	secret := mustSigningSecret(t)
	handler, err := anchorsdk.Events(secret)
	if err != nil {
		t.Fatal(err)
	}
	body := []byte(
		`{"type":"organization.created","timestamp":"2026-09-01T00:00:00Z","data":{"organization_id":"org_1"}}`,
	)
	now := time.Now()
	req := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader([]byte(`{"tampered":true}`)))
	req.Header.Set("Webhook-Id", "pevt_test")
	req.Header.Set("Webhook-Timestamp", strconv.FormatInt(now.Unix(), 10))
	req.Header.Set("Webhook-Signature", signForTest(t, secret, "pevt_test", now, body))

	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status %d", recorder.Code)
	}
}

func TestWebhookHandlerProductRoleCreated(t *testing.T) {
	t.Parallel()

	secret := mustSigningSecret(t)
	var got anchorsdk.ProductRoleCreated
	handler, err := anchorsdk.Events(secret)
	if err != nil {
		t.Fatal(err)
	}
	handler.ProductRoleCreated(func(_ context.Context, event anchorsdk.ProductRoleCreated) error {
		got = event
		return nil
	})

	body := []byte(
		`{"type":"product.role.created","timestamp":"2026-09-01T00:00:00.000000000Z","data":{"role_id":"product_role_1"}}`,
	)
	now := time.Now()
	req := httptest.NewRequest(http.MethodPost, "/webhooks/anchor", bytes.NewReader(body))
	req.Header.Set("Webhook-Id", "pevt_test")
	req.Header.Set("Webhook-Timestamp", strconv.FormatInt(now.Unix(), 10))
	req.Header.Set("Webhook-Signature", signForTest(t, secret, "pevt_test", now, body))

	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status %d", recorder.Code)
	}
	if got.RoleID != "product_role_1" {
		t.Fatalf("role id: %q", got.RoleID)
	}
}

func TestWebhookHandlerOrganizationInvitationAccepted(t *testing.T) {
	t.Parallel()

	secret := mustSigningSecret(t)
	var got anchorsdk.OrganizationInvitationAccepted
	handler, err := anchorsdk.Events(secret)
	if err != nil {
		t.Fatal(err)
	}
	handler.OrganizationInvitationAccepted(
		func(_ context.Context, event anchorsdk.OrganizationInvitationAccepted) error {
			got = event
			return nil
		},
	)

	body := []byte(
		`{"type":"organization.invitation.accepted","timestamp":"2026-09-01T00:00:00Z",` +
			`"data":{"organization_id":"org_1","invitation_id":"oinv_1","product_user_id":"pusr_1"}}`,
	)
	now := time.Now()
	req := httptest.NewRequest(http.MethodPost, "/webhooks/anchor", bytes.NewReader(body))
	req.Header.Set("Webhook-Id", "pevt_test")
	req.Header.Set("Webhook-Timestamp", strconv.FormatInt(now.Unix(), 10))
	req.Header.Set("Webhook-Signature", signForTest(t, secret, "pevt_test", now, body))

	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status %d", recorder.Code)
	}
	if got.InvitationID != "oinv_1" || got.OrganizationID != "org_1" || got.ProductUserID != "pusr_1" {
		t.Fatalf("payload: %+v", got)
	}
}

func TestEventTypesCatalog(t *testing.T) {
	t.Parallel()
	catalog := anchorsdk.EventTypes()
	if len(catalog) == 0 {
		t.Fatal("catalog must not be empty")
	}
	for _, want := range []string{
		"organization.suspended", "organization.reactivated",
		"product_user.suspended", "product_user.reactivated",
	} {
		if !slices.Contains(catalog, want) {
			t.Errorf("catalog lacks %q", want)
		}
	}
}

// deliver signs body and serves it to handler, failing on any status but 200.
func deliver(t *testing.T, handler http.Handler, secret string, body []byte) {
	t.Helper()
	now := time.Now()
	req := httptest.NewRequest(http.MethodPost, "/webhooks/anchor", bytes.NewReader(body))
	req.Header.Set("Webhook-Id", "pevt_test")
	req.Header.Set("Webhook-Timestamp", strconv.FormatInt(now.Unix(), 10))
	req.Header.Set("Webhook-Signature", signForTest(t, secret, "pevt_test", now, body))
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status %d", recorder.Code)
	}
}

const suspensionData = `"suspension_record_id":"susp_1","action":"%s","reason":"Chargeback",` +
	`"actor_email":"ops@example.test","created_at":"2026-12-20T10:00:00.123456Z"`

func TestWebhookHandlerSuspensionEvents(t *testing.T) {
	t.Parallel()

	secret := mustSigningSecret(t)
	handler, err := anchorsdk.Events(secret)
	if err != nil {
		t.Fatal(err)
	}
	var (
		orgSuspended    anchorsdk.OrganizationSuspended
		orgReactivated  anchorsdk.OrganizationReactivated
		userSuspended   anchorsdk.ProductUserSuspended
		userReactivated anchorsdk.ProductUserReactivated
	)
	handler.
		OrganizationSuspended(func(_ context.Context, e anchorsdk.OrganizationSuspended) error {
			orgSuspended = e
			return nil
		}).
		OrganizationReactivated(func(_ context.Context, e anchorsdk.OrganizationReactivated) error {
			orgReactivated = e
			return nil
		}).
		ProductUserSuspended(func(_ context.Context, e anchorsdk.ProductUserSuspended) error {
			userSuspended = e
			return nil
		}).
		ProductUserReactivated(func(_ context.Context, e anchorsdk.ProductUserReactivated) error {
			userReactivated = e
			return nil
		})

	envelope := func(eventType, data string) []byte {
		return []byte(`{"type":"` + eventType + `","timestamp":"2026-12-20T10:00:00.000000000Z","data":{` + data + `}}`)
	}
	deliver(t, handler, secret, envelope("organization.suspended",
		`"organization_id":"org_1",`+fmt.Sprintf(suspensionData, "suspend")))
	deliver(t, handler, secret, envelope("organization.reactivated",
		`"organization_id":"org_2",`+fmt.Sprintf(suspensionData, "reactivate")))
	deliver(t, handler, secret, envelope("product_user.suspended",
		`"product_user_id":"pu_1","external_id":"user_ext",`+fmt.Sprintf(suspensionData, "suspend")))
	deliver(t, handler, secret, envelope("product_user.reactivated",
		`"product_user_id":"pu_2",`+fmt.Sprintf(suspensionData, "reactivate")))

	wantAt := time.Date(2026, time.December, 20, 10, 0, 0, 123456000, time.UTC)
	change := anchorsdk.SuspensionChange{
		SuspensionRecordID: "susp_1", Reason: "Chargeback", ActorEmail: "ops@example.test", CreatedAt: wantAt,
	}
	if orgSuspended.OrganizationID != "org_1" || orgSuspended.SuspensionChange != change {
		t.Errorf("organization.suspended: %+v", orgSuspended)
	}
	if orgReactivated.OrganizationID != "org_2" || orgReactivated.Reason != "Chargeback" {
		t.Errorf("organization.reactivated: %+v", orgReactivated)
	}
	if userSuspended.ProductUserID != "pu_1" || userSuspended.ExternalID != "user_ext" ||
		userSuspended.SuspensionChange != change {
		t.Errorf("product_user.suspended: %+v", userSuspended)
	}
	if userReactivated.ProductUserID != "pu_2" || userReactivated.ExternalID != "" ||
		userReactivated.ActorEmail != "ops@example.test" {
		t.Errorf("product_user.reactivated: %+v", userReactivated)
	}
}

func mustSigningSecret(t *testing.T) string {
	t.Helper()
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatal(err)
	}
	return "whsec_" + base64.StdEncoding.EncodeToString(key)
}

func signForTest(t *testing.T, secret, msgID string, timestamp time.Time, body []byte) string {
	t.Helper()
	signature, err := anchorsdk.SignWebhookForTest(secret, msgID, timestamp, body)
	if err != nil {
		t.Fatal(err)
	}
	return signature
}
