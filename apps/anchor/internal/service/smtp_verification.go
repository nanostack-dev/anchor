package service

import (
	"context"
	"database/sql"
	"log/slog"
	"time"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/nanostack-dev/pgkit/pgcron"

	"anchor/internal/domain/integration"
	"anchor/internal/integration/provider"
	"anchor/internal/repository"
	serviceconfig "anchor/internal/service/config"
)

const (
	// smtpVerificationJobName names the pgcron schedule that every replica
	// shares, so one replica probes per interval.
	smtpVerificationJobName = "anchor.smtp_integration_verification"
	// smtpVerificationScheduleRetry is how long a replica waits before it
	// checks the schedule again after a busy or failed pass.
	smtpVerificationScheduleRetry = time.Minute
	// smtpVerificationRetryDelay separates the two probes of one instance, so
	// a relay's transient refusal (Proton's 454 at AUTH) does not page.
	smtpVerificationRetryDelay = 30 * time.Second

	defaultSMTPVerificationInterval = time.Hour
)

// SMTPVerification re-verifies, on a schedule shared by every replica, each
// SMTP integration that sends use (enabled and ACTIVE): a credential that the
// relay stopped accepting logs an error before a customer send fails. It only
// logs: the instance status, the API answers and the send path stay as they are.
type SMTPVerification struct {
	db        *sql.DB
	instances repository.IntegrationInstanceRepository
	registry  *provider.Registry
	interval  time.Duration
	logger    *slog.Logger
}

// NewSMTPVerification builds the scheduled SMTP integration verification.
func NewSMTPVerification(
	db *sql.DB,
	instanceRepo repository.IntegrationInstanceRepository,
	registry *provider.Registry,
	logger *slog.Logger,
	coreConfig *serviceconfig.CoreConfig,
) *SMTPVerification {
	logger = logger.With(slog.String("component", "smtp_integration_verification"))
	return &SMTPVerification{
		db:        db,
		instances: instanceRepo,
		registry:  registry,
		interval:  smtpVerificationInterval(logger, coreConfig),
		logger:    logger,
	}
}

// Run verifies the SMTP integrations once per interval, on one replica at a
// time, until the App stops. The schedule's transaction only advances the due
// time; the probes run after it commits, so no SMTP dial holds a database
// connection. A crash during the probes skips that pass until the next one.
func (v *SMTPVerification) Run(ctx context.Context) error {
	job, err := pgcron.Named(v.db, smtpVerificationJobName).
		Every(v.interval).
		RetryEvery(smtpVerificationScheduleRetry).
		AfterRun(func(runCtx context.Context) error {
			verifySMTPIntegrations(runCtx, v.instances, v.registry, v.logger, smtpVerificationRetryDelay)
			return nil
		}).
		DoTx(func(context.Context, *sql.Tx) error { return nil })
	if err != nil {
		return err
	}
	_ = job.Run(ctx, func(_ pgcron.Result, passErr error) {
		if passErr != nil && ctx.Err() == nil {
			v.logger.ErrorContext(ctx, "smtp integration verification schedule failed", log.Err(passErr))
		}
	})
	return nil
}

// verifySMTPIntegrations probes every enabled ACTIVE SMTP instance once, and
// once more after retryDelay when the first probe fails. A failure of both
// logs `smtp integration verification failed` at error; a success logs at debug.
func verifySMTPIntegrations(
	ctx context.Context,
	instances repository.IntegrationInstanceRepository,
	registry *provider.Registry,
	logger *slog.Logger,
	retryDelay time.Duration,
) {
	prov, err := registry.GetProvider(string(integration.ProviderTypeSMTP))
	if err != nil {
		logger.DebugContext(ctx, "smtp provider is not registered; skipping smtp integration verification")
		return
	}
	verifier, ok := prov.(provider.ConnectionVerifier)
	if !ok {
		return
	}

	listed, err := instances.ListByProviderInternal(ctx, string(integration.ProviderTypeSMTP))
	if err != nil {
		if ctx.Err() == nil {
			logger.ErrorContext(ctx, "smtp integration verification could not list instances", log.Err(err))
		}
		return
	}

	for _, inst := range listed {
		if ctx.Err() != nil {
			return
		}
		if !inst.IsEnabled || inst.Status != integration.StatusActive {
			continue
		}
		verifySMTPInstance(ctx, verifier, inst, logger, retryDelay)
	}
}

func verifySMTPInstance(
	ctx context.Context,
	verifier provider.ConnectionVerifier,
	inst integration.Instance,
	logger *slog.Logger,
	retryDelay time.Duration,
) {
	attrs := []any{
		slog.String(fieldProductIDKey, inst.ProductID),
		slog.String(fieldInstanceIDKey, inst.ID),
	}
	err := probeSMTPInstance(ctx, verifier, inst)
	if err != nil {
		timer := time.NewTimer(retryDelay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
		err = probeSMTPInstance(ctx, verifier, inst)
	}
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		// VerifyConnection returns a sanitized step name, never the config
		// or the relay's reply, so the error is safe to log.
		logger.ErrorContext(ctx, "smtp integration verification failed", append(attrs, log.Err(err))...)
		return
	}
	logger.DebugContext(ctx, "smtp integration verified", attrs...)
}

// probeSMTPInstance runs one VerifyConnection, capped at the same timeout as
// the verification that follows a create or update.
func probeSMTPInstance(ctx context.Context, verifier provider.ConnectionVerifier, inst integration.Instance) error {
	probeCtx, cancel := context.WithTimeout(ctx, integrationVerificationTimeout)
	defer cancel()
	return verifier.VerifyConnection(probeCtx, &inst)
}

// smtpVerificationInterval returns the configured interval, or the default
// when it is not positive.
func smtpVerificationInterval(logger *slog.Logger, cfg *serviceconfig.CoreConfig) time.Duration {
	if cfg == nil {
		return defaultSMTPVerificationInterval
	}
	d := cfg.Integration.SMTPVerificationInterval
	if d <= 0 {
		logger.Warn("invalid smtp integration verification interval, using default",
			slog.Duration("interval", d),
			slog.Duration("fallback_interval", defaultSMTPVerificationInterval),
		)
		return defaultSMTPVerificationInterval
	}
	return d
}
