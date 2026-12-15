package service_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"testing"
	"time"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"anchor/internal/applog"
	"anchor/internal/domain/integration"
	"anchor/internal/integration/provider"
	"anchor/internal/repository"
	"anchor/internal/service"
)

const probePassword = "smtp-password-never-logged"

var errCredentialsRefused = errors.New("smtp: the server refused the credentials")

// smtpInstances lists the given instances. Any write panics on the nil
// embedded repository, so a probe that touched the row fails the test.
type smtpInstances struct {
	repository.IntegrationInstanceRepository

	instances []integration.Instance
	listed    []string
}

func (r *smtpInstances) ListByProviderInternal(
	_ context.Context, providerType string,
) ([]integration.Instance, error) {
	r.listed = append(r.listed, providerType)
	return r.instances, nil
}

// fakeSMTP answers VerifyConnection with the next scripted result.
type fakeSMTP struct {
	provider.Provider

	mu        sync.Mutex
	results   []error
	probed    []string
	deadlines []bool
}

func (*fakeSMTP) Type() string { return string(integration.ProviderTypeSMTP) }

func (p *fakeSMTP) VerifyConnection(ctx context.Context, inst *integration.Instance) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	_, hasDeadline := ctx.Deadline()
	p.deadlines = append(p.deadlines, hasDeadline)
	p.probed = append(p.probed, inst.ID)
	if len(p.results) == 0 {
		return nil
	}
	result := p.results[0]
	p.results = p.results[1:]
	return result
}

func smtpInstance(id string, enabled bool, status integration.Status) integration.Instance {
	return integration.Instance{
		ID:               id,
		PlatformTenantID: "tenant",
		ProductID:        "prd_" + id,
		ProviderType:     integration.ProviderTypeSMTP,
		ConfigJSON:       json.RawMessage(`{"host":"smtp.example.com","password":"` + probePassword + `"}`),
		IsEnabled:        enabled,
		Status:           status,
	}
}

func verifySMTP(
	t *testing.T, instances []integration.Instance, results ...error,
) (*fakeSMTP, *smtpInstances, []map[string]any, string) {
	t.Helper()
	var buf bytes.Buffer
	logger := applog.New(log.Config{Wire: log.WireLegacy, Output: &buf, Level: slog.LevelDebug}).Component
	smtp := &fakeSMTP{results: results}
	repo := &smtpInstances{instances: instances}

	service.VerifySMTPIntegrations(
		context.Background(), repo, provider.NewRegistry([]provider.Provider{smtp}), logger, time.Millisecond,
	)

	var records []map[string]any
	scanner := bufio.NewScanner(bytes.NewReader(buf.Bytes()))
	for scanner.Scan() {
		var record map[string]any
		require.NoError(t, json.Unmarshal(scanner.Bytes(), &record), scanner.Text())
		records = append(records, record)
	}
	return smtp, repo, records, buf.String()
}

func recordsAtOrAbove(records []map[string]any, levels ...string) []map[string]any {
	var found []map[string]any
	for _, record := range records {
		for _, level := range levels {
			if record["level"] == level {
				found = append(found, record)
			}
		}
	}
	return found
}

// A refused credential is the 2026-12-15 incident: it must log one error that
// names the product and the instance, without the credential.
func TestVerifySMTPIntegrationsLogsARefusedCredentialAtError(t *testing.T) {
	smtp, repo, records, raw := verifySMTP(t,
		[]integration.Instance{smtpInstance("int_1", true, integration.StatusActive)},
		errCredentialsRefused, errCredentialsRefused,
	)

	assert.Equal(t, []string{string(integration.ProviderTypeSMTP)}, repo.listed)
	assert.Equal(t, []string{"int_1", "int_1"}, smtp.probed, "a failed probe is retried once")
	assert.Equal(t, []bool{true, true}, smtp.deadlines, "every probe has a timeout")

	errorsLogged := recordsAtOrAbove(records, "error")
	require.Len(t, errorsLogged, 1, raw)
	assert.Equal(t, "smtp integration verification failed", errorsLogged[0]["message"])
	assert.Equal(t, "prd_int_1", errorsLogged[0]["product_id"])
	assert.Equal(t, "int_1", errorsLogged[0]["instance_id"])
	assert.Contains(t, raw, errCredentialsRefused.Error())
	assert.NotContains(t, raw, probePassword)
}

func TestVerifySMTPIntegrationsLogsNothingAboveDebugOnSuccess(t *testing.T) {
	smtp, _, records, raw := verifySMTP(t,
		[]integration.Instance{smtpInstance("int_1", true, integration.StatusActive)},
	)

	assert.Equal(t, []string{"int_1"}, smtp.probed)
	assert.Empty(t, recordsAtOrAbove(records, "info", "warn", "error"), raw)
}

// A relay's transient refusal (Proton's 454 at AUTH) must not page.
func TestVerifySMTPIntegrationsDoesNotLogAFailureThatTheRetryClears(t *testing.T) {
	smtp, _, records, raw := verifySMTP(t,
		[]integration.Instance{smtpInstance("int_1", true, integration.StatusActive)},
		errCredentialsRefused,
	)

	assert.Equal(t, []string{"int_1", "int_1"}, smtp.probed)
	assert.Empty(t, recordsAtOrAbove(records, "warn", "error"), raw)
}

// Only the instances a send uses are probed: enabled and ACTIVE. The others
// already show their state, and a probe never writes the row.
func TestVerifySMTPIntegrationsProbesOnlyEnabledActiveInstances(t *testing.T) {
	smtp, _, records, raw := verifySMTP(t,
		[]integration.Instance{
			smtpInstance("disabled", false, integration.StatusInactive),
			smtpInstance("disabled_active", false, integration.StatusActive),
			smtpInstance("errored", true, integration.StatusError),
			smtpInstance("configuring", true, integration.StatusConfiguring),
			smtpInstance("active", true, integration.StatusActive),
		},
		errCredentialsRefused, errCredentialsRefused,
	)

	assert.Equal(t, []string{"active", "active"}, smtp.probed)
	errorsLogged := recordsAtOrAbove(records, "error")
	require.Len(t, errorsLogged, 1, raw)
	assert.Equal(t, "active", errorsLogged[0]["instance_id"])
}

func TestVerifySMTPIntegrationsSkipsWhenSMTPIsNotRegistered(t *testing.T) {
	var buf bytes.Buffer
	logger := applog.New(log.Config{Wire: log.WireLegacy, Output: &buf, Level: slog.LevelDebug}).Component
	repo := &smtpInstances{instances: []integration.Instance{smtpInstance("int_1", true, integration.StatusActive)}}

	service.VerifySMTPIntegrations(context.Background(), repo, provider.NewRegistry(nil), logger, time.Millisecond)

	assert.Empty(t, repo.listed)
	assert.NotContains(t, buf.String(), `"level":"error"`)
}
