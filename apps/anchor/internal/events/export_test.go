package events

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/nanostack-dev/pgkit/queue"

	serviceconfig "anchor/internal/service/config"
)

func ValidateEndpointURLForTest(raw string, rules EndpointURLRules) error {
	return validateEndpointURL(raw, rules)
}

// DeliveryClientForTest is the worker's HTTP client.
func DeliveryClientForTest(allowPrivate bool) *http.Client {
	return newDeliveryClient(allowPrivate)
}

var ErrNonPublicAddressForTest = errNonPublicAddress

func DeliveredDataForTest(data Data) Data {
	return deliveredData(data)
}

// DeliveryRetryWindowForTest reports the attempts a delivery gets and the
// shortest and longest time from its first attempt to its last.
func DeliveryRetryWindowForTest(core *serviceconfig.CoreConfig) (int, time.Duration, time.Duration) {
	policy := deliveryRetryPolicyFor(core)
	shortest, longest := policy.retryWindow()
	return policy.maxAttempts, shortest, longest
}

// DeliveryRetryDelayForTest is the worker's delay after the given attempt of a job.
func DeliveryRetryDelayForTest(core *serviceconfig.CoreConfig, jobID int64, attempt int) time.Duration {
	return deliveryRetryPolicyFor(core).retryDelay(queue.Job{ID: jobID, Attempts: attempt}, nil)
}

// DeliveryRulesForTest are the worker's rules for a failing endpoint. The zero
// value is the test suites' rules: no age rule for a 410 and no breaker.
type DeliveryRulesForTest struct {
	GoneMinFailingFor     time.Duration
	BreakerMinFailedCalls int32
	// Now is the worker's clock; nil is time.Now.
	Now func() time.Time
}

// DeployedDeliveryRulesForTest are a deployment's rules, on the given clock.
func DeployedDeliveryRulesForTest(now func() time.Time) DeliveryRulesForTest {
	policy := deliveryRetryPolicyFor(&serviceconfig.CoreConfig{Environment: "production"})
	return DeliveryRulesForTest{
		GoneMinFailingFor:     policy.goneMinFailingFor,
		BreakerMinFailedCalls: policy.breakerMinFailedCalls,
		Now:                   now,
	}
}

// DeliverForTest runs one attempt of the delivery job for the event, with the
// given endpoint lookup, repository and HTTP client, under the test suites'
// rules.
func DeliverForTest(
	ctx context.Context, endpoints EndpointService, repo EndpointRepository, client *http.Client, productID string,
) error {
	return DeliverWithRulesForTest(ctx, endpoints, repo, client, productID, DeliveryRulesForTest{})
}

// DeliverWithRulesForTest is DeliverForTest under the given rules, with a
// deployment's retry schedule.
func DeliverWithRulesForTest(
	ctx context.Context, endpoints EndpointService, repo EndpointRepository, client *http.Client, productID string,
	rules DeliveryRulesForTest,
) error {
	return DeliverLoggedForTest(ctx, slog.New(slog.DiscardHandler), endpoints, repo, client, productID, rules)
}

// DeliverLoggedForTest is DeliverWithRulesForTest logging to the given logger.
func DeliverLoggedForTest(
	ctx context.Context, logger *slog.Logger, endpoints EndpointService, repo EndpointRepository,
	client *http.Client, productID string, rules DeliveryRulesForTest,
) error {
	policy := deliveryRetryPolicyFor(nil)
	policy.goneMinFailingFor = rules.GoneMinFailingFor
	policy.breakerMinFailedCalls = rules.BreakerMinFailedCalls
	now := rules.Now
	if now == nil {
		now = time.Now
	}
	d := &deliverer{
		endpoints: endpoints,
		repo:      repo,
		http:      client,
		policy:    policy,
		now:       now,
		logger:    logger,
	}
	payload, err := json.Marshal(queuePayload{
		EventID:   "pevt_test",
		ProductID: productID,
		Type:      OrganizationCreated,
		Body:      json.RawMessage(`{"type":"organization.created","timestamp":"2026-11-19T00:00:00Z","data":{}}`),
	})
	if err != nil {
		return err
	}
	return d.handleJob(ctx, queue.Job{ID: 1, Attempts: 1, Payload: payload})
}

var ErrEndpointCoolingDownForTest = errEndpointCoolingDown

// LogPermanentFailureForTest is the worker's log line for a job that failed
// for good.
func LogPermanentFailureForTest(ctx context.Context, logger *slog.Logger, job queue.Job) {
	logPermanentFailure(ctx, logger, job)
}

// WorkerPickupForTest is when the worker looks for events to deliver.
func WorkerPickupForTest(core *serviceconfig.CoreConfig) queue.Pickup {
	return workerPickup(core)
}
