package events_test

import (
	"testing"
	"time"

	svix "github.com/svix/svix-webhooks/go"

	"anchor/internal/events"
)

func TestSignAndVerify(t *testing.T) {
	t.Parallel()

	secret, err := events.NewSigningSecret()
	if err != nil {
		t.Fatal(err)
	}
	body := []byte(
		`{"type":"organization.created","timestamp":"2026-09-01T00:00:00Z","data":{"organization_id":"org_1"}}`,
	)
	msgID := "pevt_test"
	now := time.Now()

	headers, err := events.Sign(secret, msgID, now, body)
	if err != nil {
		t.Fatal(err)
	}
	webhook, err := svix.NewWebhook(secret)
	if err != nil {
		t.Fatal(err)
	}
	if verifyErr := webhook.Verify(body, headers); verifyErr != nil {
		t.Fatalf("verify: %v", verifyErr)
	}
	if verifyErr := webhook.Verify([]byte(`{"tampered":true}`), headers); verifyErr == nil {
		t.Fatal("tampered body must fail verification")
	}
}
