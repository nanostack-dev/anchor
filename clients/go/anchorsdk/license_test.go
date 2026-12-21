package anchorsdk_test

import (
	"context"
	"errors"
	"math"
	"net/http"
	"slices"
	"testing"
	"time"

	nanoclient "github.com/nanostack-dev/anchor/clients/go"
	"github.com/nanostack-dev/anchor/clients/go/anchorsdk"
	"github.com/nanostack-dev/anchor/clients/go/anchorsdk/licensecachetest"
)

const (
	// licenseBodyV1 and licenseBodyV2 are two states of the same organization's
	// license, distinguished by max_flows, so a test can tell a cached read
	// from a re-fetched one by which value comes back.
	licenseBodyV1 = `{"id":"olic_1","organization_id":"org_1","product_id":"prd_test","template_id":"tpl_1",` +
		`"instantiated_at":"2026-01-01T00:00:00Z","created_at":"2026-01-01T00:00:00Z",` +
		`"updated_at":"2026-01-01T00:00:00Z","values":{"max_flows":100,"premium_support":true}}`
	licenseBodyV2 = `{"id":"olic_1","organization_id":"org_1","product_id":"prd_test","template_id":"tpl_1",` +
		`"instantiated_at":"2026-01-01T00:00:00Z","created_at":"2026-01-01T00:00:00Z",` +
		`"updated_at":"2026-02-01T00:00:00Z","values":{"max_flows":500,"premium_support":true}}`

	licenseDiffBody = `{"organization_id":"org_1","template_id":"tpl_1","count":1,"differences":[` +
		`{"field":"max_flows","kind":"changed","license_value":500,"template_value":100}]}`

	usageObservationBody = `{"id":"uob_1","organization_id":"org_1","product_id":"prd_test","key":"max_flows",` +
		`"value":37,"observed_at":"2026-01-01T00:00:00Z"}`

	// licenseBodyWithUsage is a license read carrying the usage map Anchor
	// derives per limit field, one entry per status LimitUsage has to read:
	// reported and under the ceiling, reported and past it, never reported,
	// and a zero ceiling that no fraction can describe.
	licenseBodyWithUsage = `{"id":"olic_1","organization_id":"org_1","product_id":"prd_test","template_id":"tpl_1",` +
		`"instantiated_at":"2026-01-01T00:00:00Z","created_at":"2026-01-01T00:00:00Z",` +
		`"updated_at":"2026-01-01T00:00:00Z","values":{"max_flows":100,"monthly_runs":500,` +
		`"stored_bytes":50,"free_seats":0,"premium_support":true},"usage":{` +
		`"max_flows":{"limit":100,"usage":80,"status":"within_limit","last_reported_at":"2026-03-01T00:00:00Z"},` +
		`"monthly_runs":{"limit":500,"usage":640,"status":"exceeded","last_reported_at":"2026-03-02T00:00:00Z"},` +
		`"stored_bytes":{"limit":50,"usage":null,"status":"stale","last_reported_at":null},` +
		`"free_seats":{"limit":0,"usage":0,"status":"at_limit","last_reported_at":"2026-03-03T00:00:00Z"}}}`
)

// newLicenseTestClient is [newTestClient] with retries fixed at a single
// attempt — retry behaviour itself is already covered by TestRetry, and every
// test below asserts an exact request count, which a retried attempt would
// throw off.
func newLicenseTestClient(t *testing.T, baseURL string) *anchorsdk.Client {
	t.Helper()

	c, err := anchorsdk.New(anchorsdk.Config{
		BaseURL:       baseURL,
		ProductID:     testProductID,
		ProductAPIKey: testAPIKey,
		Retry: anchorsdk.RetryPolicy{
			MaxAttempts: 1,
			BaseDelay:   time.Millisecond,
			MaxDelay:    time.Millisecond,
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	return c
}

func TestLicenseRoutesAndRequests(t *testing.T) {
	from := time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC)
	to := time.Date(2026, time.February, 1, 0, 0, 0, 0, time.UTC)

	tests := []struct {
		name       string
		reply      stubResponse
		call       func(context.Context, *anchorsdk.Client) error
		wantMethod string
		wantPath   string
		wantBody   string // empty means no request body to check (a GET)
	}{
		{
			name:  "get",
			reply: stubResponse{status: http.StatusOK, body: licenseBodyV1},
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().Get(ctx)
				return err
			},
			wantMethod: http.MethodGet,
			wantPath:   "/v1/products/prd_test/organizations/org_1/license",
		},
		{
			name:  "diff",
			reply: stubResponse{status: http.StatusOK, body: licenseDiffBody},
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().Diff(ctx)
				return err
			},
			wantMethod: http.MethodGet,
			wantPath:   "/v1/products/prd_test/organizations/org_1/license/diff",
		},
		{
			name:  "instantiate",
			reply: stubResponse{status: http.StatusCreated, body: licenseBodyV1},
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().Instantiate(ctx, "tpl_1")
				return err
			},
			wantMethod: http.MethodPost,
			wantPath:   "/v1/products/prd_test/organizations/org_1/license",
			wantBody:   `{"template_id":"tpl_1"}`,
		},
		{
			name:  "adjust merges Set and Values into one request",
			reply: stubResponse{status: http.StatusOK, body: licenseBodyV2},
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().Adjust().
					Set("max_flows", 500).
					Values(map[string]any{"region": "us-east-1"}).
					Do(ctx)
				return err
			},
			wantMethod: http.MethodPatch,
			wantPath:   "/v1/products/prd_test/organizations/org_1/license",
			wantBody:   `{"values":{"max_flows":500,"region":"us-east-1"}}`,
		},
		{
			name:  "report usage as a gauge sends no window",
			reply: stubResponse{status: http.StatusCreated, body: usageObservationBody},
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().ReportUsage("max_flows", 37).Do(ctx)
				return err
			},
			wantMethod: http.MethodPost,
			wantPath:   "/v1/products/prd_test/organizations/org_1/license/usage",
			wantBody:   `{"key":"max_flows","value":37}`,
		},
		{
			name:  "report usage as a closed windowed counter",
			reply: stubResponse{status: http.StatusCreated, body: usageObservationBody},
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().ReportUsage("monthly_runs", 412).
					From(from).
					To(to).
					Do(ctx)
				return err
			},
			wantMethod: http.MethodPost,
			wantPath:   "/v1/products/prd_test/organizations/org_1/license/usage",
			wantBody:   `{"key":"monthly_runs","value":412,"from":"2026-01-01T00:00:00Z","to":"2026-02-01T00:00:00Z"}`,
		},
		{
			name:  "report usage with an open window sends from without to",
			reply: stubResponse{status: http.StatusCreated, body: usageObservationBody},
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().ReportUsage("monthly_runs", 412).
					From(from).
					Do(ctx)
				return err
			},
			wantMethod: http.MethodPost,
			wantPath:   "/v1/products/prd_test/organizations/org_1/license/usage",
			wantBody:   `{"key":"monthly_runs","value":412,"from":"2026-01-01T00:00:00Z"}`,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			stub, baseURL := newStubServer(t, tt.reply)
			c := newTestClient(t, baseURL, 1)

			if err := tt.call(t.Context(), c); err != nil {
				t.Fatalf("call: %v", err)
			}

			calls := stub.calls()
			if len(calls) != 1 {
				t.Fatalf("server saw %d requests, want exactly one", len(calls))
			}
			if calls[0].method != tt.wantMethod {
				t.Errorf("method = %s, want %s", calls[0].method, tt.wantMethod)
			}
			if calls[0].path != tt.wantPath {
				t.Errorf("path = %s, want %s", calls[0].path, tt.wantPath)
			}
			if tt.wantBody != "" {
				assertJSONEqual(t, calls[0].body, tt.wantBody)
			}
		})
	}
}

func TestLicenseGetDecodesEveryFieldValue(t *testing.T) {
	_, baseURL := newStubServer(t, stubResponse{status: http.StatusOK, body: licenseBodyV1})
	c := newTestClient(t, baseURL, 1)

	snap, err := c.Organization(testOrgID).License().Get(t.Context())
	if err != nil {
		t.Fatalf("Get: %v", err)
	}

	if snap.Id != "olic_1" || snap.OrganizationId != testOrgID || snap.TemplateId != "tpl_1" {
		t.Errorf("identity fields = %+v, want olic_1/org_1/tpl_1", snap.OrganizationLicenseResponse)
	}
	if got := snap.Values["max_flows"]; got != float64(100) {
		t.Errorf("Values[max_flows] = %v (%T), want 100", got, got)
	}
	if got := snap.Values["premium_support"]; got != true {
		t.Errorf("Values[premium_support] = %v, want true", got)
	}
	if snap.Stale {
		t.Error("a live read must not be marked Stale")
	}
}

// TestLicenseErrorClassification exercises License.Get, whose only declared
// JSON status is 200 (see DESIGN.md: "Not every operation declares the same
// error statuses"), so every status below is undeclared for this route and
// must still classify correctly from the raw body the SDK re-parses itself.
func TestLicenseErrorClassification(t *testing.T) {
	tests := []struct {
		name      string
		status    int
		wantIs    []error
		wantIsNot []error
	}{
		{
			name:      "bad request is invalid and permanent",
			status:    http.StatusBadRequest,
			wantIs:    []error{anchorsdk.ErrInvalid, anchorsdk.ErrPermanent},
			wantIsNot: []error{anchorsdk.ErrNotFound},
		},
		{
			name:   "unauthorized",
			status: http.StatusUnauthorized,
			wantIs: []error{anchorsdk.ErrUnauthorized, anchorsdk.ErrPermanent},
		},
		{
			name:   "forbidden",
			status: http.StatusForbidden,
			wantIs: []error{anchorsdk.ErrForbidden, anchorsdk.ErrPermanent},
		},
		{
			name:   "not found",
			status: http.StatusNotFound,
			wantIs: []error{anchorsdk.ErrNotFound, anchorsdk.ErrPermanent},
		},
		{
			name:   "conflict",
			status: http.StatusConflict,
			wantIs: []error{anchorsdk.ErrConflict, anchorsdk.ErrPermanent},
		},
		{
			name:      "server error is not permanent",
			status:    http.StatusInternalServerError,
			wantIsNot: []error{anchorsdk.ErrPermanent, anchorsdk.ErrInvalid},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, baseURL := newStubServer(t, stubResponse{status: tt.status, body: apiErrBody})
			c := newTestClient(t, baseURL, 1)

			_, err := c.Organization(testOrgID).License().Get(t.Context())
			if err == nil {
				t.Fatal("want an error, got nil")
			}

			for _, sentinel := range tt.wantIs {
				if !errors.Is(err, sentinel) {
					t.Errorf("errors.Is(err, %v) = false, want true (err: %v)", sentinel, err)
				}
			}
			for _, sentinel := range tt.wantIsNot {
				if errors.Is(err, sentinel) {
					t.Errorf("errors.Is(err, %v) = true, want false (err: %v)", sentinel, err)
				}
			}

			var apiErr *anchorsdk.Error
			if !errors.As(err, &apiErr) {
				t.Fatalf("errors.As did not yield *anchorsdk.Error, got %T", err)
			}
			if apiErr.StatusCode != tt.status {
				t.Errorf("StatusCode = %d, want %d", apiErr.StatusCode, tt.status)
			}
			if len(apiErr.Details) != 1 || apiErr.Details[0].Code != "VALIDATION_ERROR" {
				t.Errorf("Details = %#v, want the one VALIDATION_ERROR detail carried by apiErrBody", apiErr.Details)
			}
		})
	}
}

// TestLicenseDeclaredStatusUnparseableBodyLosesStatusCode pins the trap
// documented in DESIGN.md and nanostack-dev/anchor#72: Adjust, Instantiate,
// and ReportUsage all declare a JSON body (BadRequest, an alias of
// ApiErrorResponse) for 400. The generated parser unmarshals that body before
// AdjustOrganizationLicenseWithResponse (etc.) ever returns, and when the
// body does not parse as JSON, the parser discards the response entirely —
// the SDK sees only a transport-shaped error, with the real 400 lost. Nothing
// on this side of the generated client can fix that; the point of this test
// is to prove the SDK's own test suite is not accidentally hiding it by
// always stubbing well-formed bodies.
func TestLicenseDeclaredStatusUnparseableBodyLosesStatusCode(t *testing.T) {
	_, baseURL := newStubServer(t, stubResponse{status: http.StatusBadRequest, body: "not valid json"})
	c := newTestClient(t, baseURL, 1)

	_, err := c.Organization(testOrgID).License().Adjust().Set("max_flows", 500).Do(t.Context())
	if err == nil {
		t.Fatal("want an error, got nil")
	}

	var apiErr *anchorsdk.Error
	if !errors.As(err, &apiErr) {
		t.Fatalf("errors.As did not yield *anchorsdk.Error, got %T", err)
	}
	if apiErr.StatusCode != 0 {
		t.Errorf("StatusCode = %d, want 0 — the generated parser discarded it on this path", apiErr.StatusCode)
	}
	if errors.Is(err, anchorsdk.ErrPermanent) {
		t.Error("a lost status code must not be misreported as permanent — " +
			"that is exactly what makes this trap dangerous: a real 400 would be retried")
	}
}

// TestLicenseDeclaredStatusRealPayloadClassifiesCorrectly is the contrasting
// case for the trap above: the same declared-400 routes, given the real
// ApiErrorResponse-shaped body Anchor actually sends, classify the same as
// every other facade's error handling.
func TestLicenseDeclaredStatusRealPayloadClassifiesCorrectly(t *testing.T) {
	tests := []struct {
		name string
		call func(context.Context, *anchorsdk.Client) error
	}{
		{
			name: "adjust",
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().Adjust().Set("max_flows", 500).Do(ctx)
				return err
			},
		},
		{
			name: "instantiate",
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().Instantiate(ctx, "tpl_1")
				return err
			},
		},
		{
			name: "report usage",
			call: func(ctx context.Context, c *anchorsdk.Client) error {
				_, err := c.Organization(testOrgID).License().ReportUsage("max_flows", 37).Do(ctx)
				return err
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, baseURL := newStubServer(t, stubResponse{status: http.StatusBadRequest, body: apiErrBody})
			c := newTestClient(t, baseURL, 1)

			err := tt.call(t.Context(), c)
			if err == nil {
				t.Fatal("want an error, got nil")
			}
			if !errors.Is(err, anchorsdk.ErrInvalid) || !errors.Is(err, anchorsdk.ErrPermanent) {
				t.Errorf("want ErrInvalid and ErrPermanent with a real payload, got %v", err)
			}

			var apiErr *anchorsdk.Error
			if !errors.As(err, &apiErr) {
				t.Fatalf("errors.As did not yield *anchorsdk.Error, got %T", err)
			}
			if apiErr.StatusCode != http.StatusBadRequest {
				t.Errorf("StatusCode = %d, want %d", apiErr.StatusCode, http.StatusBadRequest)
			}
			if len(apiErr.Details) != 1 || apiErr.Details[0].Code != "VALIDATION_ERROR" {
				t.Errorf("Details = %#v, want the one VALIDATION_ERROR detail carried by apiErrBody", apiErr.Details)
			}
		})
	}
}

func newTestLicenseCache(t *testing.T, baseURL string, policy anchorsdk.LicenseCachePolicy) *anchorsdk.LicenseCache {
	t.Helper()

	return anchorsdk.NewLicenseCache(newLicenseTestClient(t, baseURL), nil, policy)
}

func TestLicenseGetIsUncached(t *testing.T) {
	stub, baseURL := newStubServer(t,
		stubResponse{status: http.StatusOK, body: licenseBodyV1},
		stubResponse{status: http.StatusOK, body: licenseBodyV2},
	)
	org := newLicenseTestClient(t, baseURL).Organization(testOrgID)

	first, err := org.License().Get(t.Context())
	if err != nil {
		t.Fatalf("first Get: %v", err)
	}
	second, err := org.License().Get(t.Context())
	if err != nil {
		t.Fatalf("second Get: %v", err)
	}

	if got := len(stub.calls()); got != 2 {
		t.Errorf("server saw %d requests, want 2 (License.Get must read from Anchor every time)", got)
	}
	if second.Values["max_flows"] != float64(500) {
		t.Errorf("second Values[max_flows] = %v, want 500 from the second body", second.Values["max_flows"])
	}
	if first.Stale || second.Stale {
		t.Error("a live read must never be marked Stale")
	}
	if first.FetchedAt.IsZero() {
		t.Error("FetchedAt is zero, want the time of the read")
	}
}

func TestLicenseCacheColdCacheReturnsError(t *testing.T) {
	_, baseURL := newStubServer(t, stubResponse{status: http.StatusInternalServerError, body: apiErrBody})
	cache := newTestLicenseCache(t, baseURL, anchorsdk.LicenseCachePolicy{})

	if _, err := cache.Get(t.Context(), testOrgID); err == nil {
		t.Fatal("want an error on a cold cache with no prior value to fall back to, got nil")
	}
}

func TestLicenseCacheFailsOpenOnTransientRefreshFailure(t *testing.T) {
	stub, baseURL := newStubServer(t,
		stubResponse{status: http.StatusOK, body: licenseBodyV1},
		stubResponse{status: http.StatusInternalServerError, body: apiErrBody},
	)
	cache := newTestLicenseCache(t, baseURL, anchorsdk.LicenseCachePolicy{TTL: 10 * time.Millisecond})

	first, err := cache.Get(t.Context(), testOrgID)
	if err != nil {
		t.Fatalf("first Get: %v", err)
	}
	if first.Stale {
		t.Error("the first, live read must not be marked Stale")
	}

	time.Sleep(50 * time.Millisecond) // outlive the 10ms TTL

	second, err := cache.Get(t.Context(), testOrgID)
	if err != nil {
		t.Fatalf("Get after a transient refresh failure: want the stale cache, got error %v", err)
	}
	if !second.Stale {
		t.Error("Stale = false, want true — the live refresh failed and this must be the cached value")
	}
	if second.Values["max_flows"] != first.Values["max_flows"] {
		t.Errorf("stale Values[max_flows] = %v, want the first read's %v",
			second.Values["max_flows"], first.Values["max_flows"])
	}
	if !second.FetchedAt.Equal(first.FetchedAt) {
		t.Errorf("stale FetchedAt = %v, want the first read's %v", second.FetchedAt, first.FetchedAt)
	}
	if got := len(stub.calls()); got != 2 {
		t.Errorf("server saw %d requests, want 2 (the live read, then the failed refresh attempt)", got)
	}
}

func TestLicenseCacheStrictModeFailsClosed(t *testing.T) {
	_, baseURL := newStubServer(t,
		stubResponse{status: http.StatusOK, body: licenseBodyV1},
		stubResponse{status: http.StatusInternalServerError, body: apiErrBody},
	)
	cache := newTestLicenseCache(t, baseURL, anchorsdk.LicenseCachePolicy{
		TTL:    10 * time.Millisecond,
		Strict: true,
	})

	if _, err := cache.Get(t.Context(), testOrgID); err != nil {
		t.Fatalf("first Get: %v", err)
	}

	time.Sleep(50 * time.Millisecond)

	_, err := cache.Get(t.Context(), testOrgID)
	if err == nil {
		t.Fatal("want the refresh error under Strict, got nil (silently served stale data)")
	}
	if errors.Is(err, anchorsdk.ErrPermanent) {
		t.Error("the underlying failure is a 500, not permanent — Strict must not relabel it")
	}
}

func TestLicenseCachePermanentFailureNeverFailsOpen(t *testing.T) {
	_, baseURL := newStubServer(t,
		stubResponse{status: http.StatusOK, body: licenseBodyV1},
		stubResponse{status: http.StatusForbidden, body: apiErrBody},
	)
	// Strict is left false (the default) on purpose: even fail-open must not
	// paper over a permanent failure, so this must behave the same as Strict.
	cache := newTestLicenseCache(t, baseURL, anchorsdk.LicenseCachePolicy{TTL: 10 * time.Millisecond})

	if _, err := cache.Get(t.Context(), testOrgID); err != nil {
		t.Fatalf("first Get: %v", err)
	}

	time.Sleep(50 * time.Millisecond)

	_, err := cache.Get(t.Context(), testOrgID)
	if err == nil {
		t.Fatal("want the 403 surfaced, got nil — a permanent failure must never fail open")
	}
	if !errors.Is(err, anchorsdk.ErrForbidden) {
		t.Errorf("want ErrForbidden, got %v", err)
	}
}

func TestLicenseCacheFreshEntryAvoidsNetworkCall(t *testing.T) {
	stub, baseURL := newStubServer(t, stubResponse{status: http.StatusOK, body: licenseBodyV1})
	cache := newTestLicenseCache(t, baseURL, anchorsdk.LicenseCachePolicy{TTL: time.Minute})

	if _, err := cache.Get(t.Context(), testOrgID); err != nil {
		t.Fatalf("first Get: %v", err)
	}
	second, err := cache.Get(t.Context(), testOrgID)
	if err != nil {
		t.Fatalf("second Get: %v", err)
	}
	if second.Stale {
		t.Error("a fresh cache hit must not be marked Stale")
	}
	if got := len(stub.calls()); got != 1 {
		t.Errorf("server saw %d requests, want exactly 1 (the second Get should be served from cache)", got)
	}
}

func TestLicenseCacheInvalidateForcesRefetch(t *testing.T) {
	stub, baseURL := newStubServer(t,
		stubResponse{status: http.StatusOK, body: licenseBodyV1},
		stubResponse{status: http.StatusOK, body: licenseBodyV2},
	)
	cache := newTestLicenseCache(t, baseURL, anchorsdk.LicenseCachePolicy{TTL: time.Minute})

	if _, err := cache.Get(t.Context(), testOrgID); err != nil {
		t.Fatalf("first Get: %v", err)
	}

	if err := cache.Invalidate(t.Context(), testOrgID); err != nil {
		t.Fatalf("Invalidate: %v", err)
	}

	snap, err := cache.Get(t.Context(), testOrgID)
	if err != nil {
		t.Fatalf("second Get: %v", err)
	}
	if got := snap.Values["max_flows"]; got != float64(500) {
		t.Errorf("Values[max_flows] = %v, want 500 from the re-fetched second body", got)
	}
	if got := len(stub.calls()); got != 2 {
		t.Errorf("server saw %d requests, want 2 (Invalidate must force a live refetch)", got)
	}
}

// invalidateAfterLoadStore invalidates the organization right after every
// Load, which is what another process's Invalidate does while this process's
// live read is in flight.
type invalidateAfterLoadStore struct{ anchorsdk.LicenseCacheStore }

func (s invalidateAfterLoadStore) Load(ctx context.Context, id string) (anchorsdk.LicenseCacheRead, error) {
	read, err := s.LicenseCacheStore.Load(ctx, id)
	if err != nil {
		return read, err
	}
	return read, s.LicenseCacheStore.Invalidate(ctx, id)
}

func TestLicenseCacheDoesNotStoreAfterConcurrentInvalidate(t *testing.T) {
	stub, baseURL := newStubServer(t, stubResponse{status: http.StatusOK, body: licenseBodyV1})
	inner := anchorsdk.NewMemoryLicenseCacheStore()
	cache := anchorsdk.NewLicenseCache(
		newLicenseTestClient(t, baseURL),
		invalidateAfterLoadStore{inner},
		anchorsdk.LicenseCachePolicy{TTL: time.Minute},
	)

	snap, err := cache.Get(t.Context(), testOrgID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if got := snap.Values["max_flows"]; got != float64(100) {
		t.Errorf("Values[max_flows] = %v, want the live read's 100", got)
	}

	read, err := inner.Load(t.Context(), testOrgID)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if read.Entry != nil {
		t.Errorf("store holds %+v, want nothing: the read began before an Invalidate", read.Entry)
	}
	if got := len(stub.calls()); got != 1 {
		t.Errorf("server saw %d requests, want 1", got)
	}
}

type failingLoadStore struct{ anchorsdk.LicenseCacheStore }

func (failingLoadStore) Load(context.Context, string) (anchorsdk.LicenseCacheRead, error) {
	return anchorsdk.LicenseCacheRead{}, errors.New("store down")
}

func TestLicenseCacheLoadErrorCountsAsMiss(t *testing.T) {
	stub, baseURL := newStubServer(t, stubResponse{status: http.StatusOK, body: licenseBodyV1})
	inner := anchorsdk.NewMemoryLicenseCacheStore()
	cache := anchorsdk.NewLicenseCache(
		newLicenseTestClient(t, baseURL), failingLoadStore{inner}, anchorsdk.LicenseCachePolicy{},
	)

	if _, err := cache.Get(t.Context(), testOrgID); err != nil {
		t.Fatalf("Get: a Load error must not reach the caller, got %v", err)
	}

	read, err := inner.Load(t.Context(), testOrgID)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if read.Entry != nil {
		t.Error("store holds an entry, want none: the generation was unknown, so the write must be skipped")
	}
	if got := len(stub.calls()); got != 1 {
		t.Errorf("server saw %d requests, want 1", got)
	}
}

func TestMemoryLicenseCacheStoreConformance(t *testing.T) {
	licensecachetest.RunStoreTests(t, func(*testing.T) anchorsdk.LicenseCacheStore {
		return anchorsdk.NewMemoryLicenseCacheStore()
	})
}

func getLicenseWithUsage(t *testing.T) *anchorsdk.LicenseSnapshot {
	t.Helper()

	_, baseURL := newStubServer(t, stubResponse{status: http.StatusOK, body: licenseBodyWithUsage})
	c := newTestClient(t, baseURL, 1)

	snapshot, err := c.Organization(testOrgID).License().Get(t.Context())
	if err != nil {
		t.Fatalf("Get: %v", err)
	}

	return snapshot
}

func TestLicenseSnapshotLimit(t *testing.T) {
	snapshot := getLicenseWithUsage(t)

	tests := []struct {
		name              string
		key               string
		wantFound         bool
		wantStatus        nanoclient.LicenseUsageStatus
		wantLimit         float64
		wantUsage         float64
		wantReported      bool
		wantRemaining     float64
		wantRemainingOK   bool
		wantFraction      float64
		wantFractionOK    bool
		wantOverEightyPct bool
	}{
		{
			name:            "reported under the ceiling",
			key:             "max_flows",
			wantFound:       true,
			wantStatus:      nanoclient.WithinLimit,
			wantLimit:       100,
			wantUsage:       80,
			wantReported:    true,
			wantRemaining:   20,
			wantRemainingOK: true,
			wantFraction:    0.8,
			wantFractionOK:  true,
			// 80 of 100 has reached 0.8, so Over(0.8) fires: a warning at the
			// threshold, not one step past it.
			wantOverEightyPct: true,
		},
		{
			name:              "reported past the ceiling",
			key:               "monthly_runs",
			wantFound:         true,
			wantStatus:        nanoclient.Exceeded,
			wantLimit:         500,
			wantUsage:         640,
			wantReported:      true,
			wantRemaining:     -140,
			wantRemainingOK:   true,
			wantFraction:      1.28,
			wantFractionOK:    true,
			wantOverEightyPct: true,
		},
		{
			name:       "never reported",
			key:        "stored_bytes",
			wantFound:  true,
			wantStatus: nanoclient.Stale,
			wantLimit:  50,
			// Remaining and Fraction give nothing, and Over stays false: an
			// unreported field must not warn about a number nobody sent.
			wantReported: false,
		},
		{
			name:            "zero ceiling",
			key:             "free_seats",
			wantFound:       true,
			wantStatus:      nanoclient.AtLimit,
			wantLimit:       0,
			wantUsage:       0,
			wantReported:    true,
			wantRemaining:   0,
			wantRemainingOK: true,
			// A share of nothing has no value, so Fraction and Over decline
			// rather than dividing by zero.
			wantFractionOK: false,
		},
		{
			name:      "declared but not a limit",
			key:       "premium_support",
			wantFound: false,
		},
		{
			name:      "not in the schema",
			key:       "no_such_field",
			wantFound: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			limit, found := snapshot.Limit(tt.key)
			if found != tt.wantFound {
				t.Fatalf("Limit(%q) found = %v, want %v", tt.key, found, tt.wantFound)
			}
			if !tt.wantFound {
				return
			}

			if limit.Key != tt.key {
				t.Errorf("Key = %q, want %q", limit.Key, tt.key)
			}
			if limit.Status != tt.wantStatus {
				t.Errorf("Status = %q, want %q", limit.Status, tt.wantStatus)
			}
			if limit.Limit != tt.wantLimit {
				t.Errorf("Limit = %v, want %v", limit.Limit, tt.wantLimit)
			}
			if limit.Usage != tt.wantUsage {
				t.Errorf("Usage = %v, want %v", limit.Usage, tt.wantUsage)
			}
			if limit.Reported != tt.wantReported {
				t.Errorf("Reported = %v, want %v", limit.Reported, tt.wantReported)
			}
			if limit.LastReportedAt.IsZero() == tt.wantReported {
				t.Errorf("LastReportedAt = %v, want zero exactly when Reported is false", limit.LastReportedAt)
			}

			remaining, remainingOK := limit.Remaining()
			if remainingOK != tt.wantRemainingOK || remaining != tt.wantRemaining {
				t.Errorf("Remaining() = (%v, %v), want (%v, %v)",
					remaining, remainingOK, tt.wantRemaining, tt.wantRemainingOK)
			}

			fraction, fractionOK := limit.Fraction()
			if fractionOK != tt.wantFractionOK {
				t.Errorf("Fraction() ok = %v, want %v", fractionOK, tt.wantFractionOK)
			}
			if fractionOK && math.Abs(fraction-tt.wantFraction) > 1e-9 {
				t.Errorf("Fraction() = %v, want %v", fraction, tt.wantFraction)
			}

			if got := limit.Over(0.8); got != tt.wantOverEightyPct {
				t.Errorf("Over(0.8) = %v, want %v", got, tt.wantOverEightyPct)
			}
		})
	}
}

func TestLicenseSnapshotLimits(t *testing.T) {
	snapshot := getLicenseWithUsage(t)

	var keys []string
	for _, limit := range snapshot.Limits() {
		keys = append(keys, limit.Key)
	}

	want := []string{"free_seats", "max_flows", "monthly_runs", "stored_bytes"}
	if !slices.Equal(keys, want) {
		t.Errorf("Limits() keys = %v, want %v (every limit field, sorted by key)", keys, want)
	}
}

// TestLicenseSnapshotLimitWithoutUsage covers the response Anchor returns from
// a write: it computes usage on the license read only, so a snapshot built
// from one carries none and every limit lookup must decline rather than
// report a zero ceiling nobody set.
func TestLicenseSnapshotLimitWithoutUsage(t *testing.T) {
	_, baseURL := newStubServer(t, stubResponse{status: http.StatusOK, body: licenseBodyV1})
	c := newTestClient(t, baseURL, 1)

	snapshot, err := c.Organization(testOrgID).License().Get(t.Context())
	if err != nil {
		t.Fatalf("Get: %v", err)
	}

	if limit, found := snapshot.Limit("max_flows"); found {
		t.Errorf("Limit(max_flows) = %+v, found, want not found on a response carrying no usage", limit)
	}
	if got := snapshot.Limits(); got != nil {
		t.Errorf("Limits() = %v, want nil on a response carrying no usage", got)
	}
}

func TestLicenseCacheInvalidateOnEventsRefetchesAfterSuspendAndLicenseEvents(t *testing.T) {
	for _, eventType := range []string{
		"organization.license.updated", "organization.suspended", "organization.reactivated",
	} {
		t.Run(eventType, func(t *testing.T) {
			stub, baseURL := newStubServer(t,
				stubResponse{status: http.StatusOK, body: licenseBodyV1},
				stubResponse{status: http.StatusOK, body: licenseBodyV2},
			)
			cache := newTestLicenseCache(t, baseURL, anchorsdk.LicenseCachePolicy{TTL: time.Hour})
			secret := mustSigningSecret(t)
			handler, err := anchorsdk.Events(secret)
			if err != nil {
				t.Fatal(err)
			}
			cache.InvalidateOnEvents(handler)

			if _, err = cache.Get(t.Context(), testOrgID); err != nil {
				t.Fatalf("first Get: %v", err)
			}
			deliver(t, handler, secret, []byte(`{"type":"`+eventType+
				`","timestamp":"2026-12-20T10:00:00.000000000Z","data":{"organization_id":"`+testOrgID+`"}}`))
			if _, err = cache.Get(t.Context(), testOrgID); err != nil {
				t.Fatalf("second Get: %v", err)
			}
			if got := len(stub.calls()); got != 2 {
				t.Errorf("server saw %d requests, want 2: the event must drop the cached entry", got)
			}
		})
	}
}
