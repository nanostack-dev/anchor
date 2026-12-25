package anchorsdk_test

import (
	"net/http"
	"testing"
)

func TestOrganizationCreateRetry(t *testing.T) {
	t.Run("A create without a founding member is sent once", func(t *testing.T) {
		stub, baseURL := newStubServer(t,
			stubResponse{status: http.StatusBadGateway, body: apiErrBody},
			stubResponse{status: http.StatusCreated, body: orgBody})
		c := newTestClient(t, baseURL, 3)

		if _, err := c.Organizations().Create("Acme").Do(t.Context()); err == nil {
			t.Error("want the server error, got nil")
		}
		if got := len(stub.calls()); got != 1 {
			t.Errorf("server saw %d creates, want 1", got)
		}
	})

	t.Run("A create with a founding member is retried", func(t *testing.T) {
		stub, baseURL := newStubServer(t,
			stubResponse{status: http.StatusBadGateway, body: apiErrBody},
			stubResponse{status: http.StatusCreated, body: orgBody})
		c := newTestClient(t, baseURL, 3)

		if _, err := c.Organizations().Create("Acme").FoundingMember("pusr_1", "role_1").Do(t.Context()); err != nil {
			t.Fatalf("Do: %v", err)
		}
		if got := len(stub.calls()); got != 2 {
			t.Errorf("server saw %d creates, want 2", got)
		}
	})
}
