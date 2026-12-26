package clerk

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	clerkapi "github.com/clerk/clerk-sdk-go/v2"
)

var (
	// ErrBanNotConfigured reports an integration without an API key: Anchor
	// cannot call Clerk for it, so there is nothing to keep in step.
	ErrBanNotConfigured = errors.New("clerk api key not configured")
	// ErrBanUserNotFound reports a Clerk answer of 404: the Clerk instance has
	// no user with that ID.
	ErrBanUserNotFound = errors.New("clerk user not found")
	// ErrBanNotInPlan reports a Clerk answer of 402: the plan of the product's
	// Clerk instance has no user bans, so no call can change one.
	ErrBanNotInPlan = errors.New("the clerk plan does not include user bans")
)

// BanRejectedError is a Clerk refusal that a retry cannot change: a 4xx other
// than 402, 404 and 429, such as a revoked API key.
type BanRejectedError struct {
	StatusCode int
	Err        error
}

func (e *BanRejectedError) Error() string {
	return fmt.Sprintf("clerk refused the ban change with %d: %v", e.StatusCode, e.Err)
}

func (e *BanRejectedError) Unwrap() error { return e.Err }

// SetBanned bans the Clerk user (POST /users/{id}/ban) or lifts its ban
// (POST /users/{id}/unban) with the API key of the integration config. It
// returns ErrBanNotConfigured without an API key, ErrBanUserNotFound on a 404,
// ErrBanNotInPlan on a 402 and a *BanRejectedError on any other refusal a retry
// cannot change. Every other error (429, 5xx, transport) is transient: the
// caller retries.
func (p *Provider) SetBanned(ctx context.Context, configJSON []byte, externalID string, banned bool) error {
	cfg, err := p.resolveConfig(configJSON)
	if err != nil {
		return &BanRejectedError{Err: err}
	}
	apiKey := strings.TrimSpace(cfg.APIKey)
	if apiKey == "" {
		return ErrBanNotConfigured
	}
	users := p.newClerkUsersClient(apiKey)
	if banned {
		_, err = users.Ban(ctx, externalID)
	} else {
		_, err = users.Unban(ctx, externalID)
	}
	return classifyBanError(err)
}

func classifyBanError(err error) error {
	if err == nil {
		return nil
	}
	apiErr, ok := errors.AsType[*clerkapi.APIErrorResponse](err)
	if !ok {
		return err
	}
	switch status := apiErr.HTTPStatusCode; {
	case status == http.StatusNotFound:
		return fmt.Errorf("%w: %w", ErrBanUserNotFound, err)
	case status == http.StatusPaymentRequired:
		return fmt.Errorf("%w: %w", ErrBanNotInPlan, err)
	case status == http.StatusTooManyRequests, status >= http.StatusInternalServerError:
		return err
	case status >= http.StatusBadRequest:
		return &BanRejectedError{StatusCode: status, Err: err}
	default:
		return err
	}
}
