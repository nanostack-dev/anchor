package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"anchor/internal/domain/email"
	domainintegration "anchor/internal/domain/integration"
	"anchor/internal/email/renderer"
	emailrepo "anchor/internal/email/repository"
	"anchor/internal/integration/provider"
	"anchor/internal/netguard"
	intrepo "anchor/internal/repository"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/nanostack-dev/nanostack-framework/db/search"
	"github.com/nanostack-dev/nanostack-framework/pkg/db/pgerr"
	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/nanostack-framework/pkg/fault"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"
	"github.com/nanostack-dev/nanostack-framework/pkg/ids"
	"github.com/nanostack-dev/nanostack-framework/pkg/validate"
)

const emailSendDedupeConstraint = "idx_email_send_records_dedupe"

// emailStatusPersistTimeout bounds the terminal send-status write that runs on
// a context detached from the caller's request, so the write cannot hang.
const emailStatusPersistTimeout = 5 * time.Second

// emailDispatchTimeout bounds the provider dispatch, which runs detached from
// the caller's request once the send record exists. It covers a slow relay
// (an 11 s AUTH reply was seen) plus the provider's one transient-reply retry.
const emailDispatchTimeout = 60 * time.Second

var (
	ErrEmailIntegrationNotConfigured = fault.Conflict(
		"EMAIL_INTEGRATION_NOT_CONFIGURED",
		"No email integration is configured for this product",
	)
	ErrEmailIntegrationInactive = fault.Conflict(
		"EMAIL_INTEGRATION_INACTIVE",
		"The email integration is not in an ACTIVE state",
	)
	ErrEmailTemplateNotFound = fault.NotFound(
		"EMAIL_TEMPLATE_NOT_FOUND",
		"Email template not found",
	)
	ErrEmailTemplateNotPublished = fault.Conflict(
		"EMAIL_TEMPLATE_NOT_PUBLISHED",
		"This template has no published version. Publish the template before you send with it.",
	)
	ErrEmailTemplateNoDraft = fault.Conflict(
		"EMAIL_TEMPLATE_NO_DRAFT",
		"This template has no draft version available",
	)
	ErrEmailTemplateSlugTaken = fault.Conflict(
		"EMAIL_TEMPLATE_SLUG_TAKEN",
		"An email template with this slug already exists for the product",
	)
	ErrEmailRateLimitExceeded = fault.TooManyRequests(
		"EMAIL_RATE_LIMIT_EXCEEDED",
		"Sends for this product exceeded the configured rate limit",
	)
	ErrEmailMailerCapabilityMissing = fault.Conflict(
		"EMAIL_MAILER_CAPABILITY_MISSING",
		"The configured integration does not support outbound email",
	)
	ErrEmailTemplateSelectorMissing = fault.BadRequest(
		"EMAIL_TEMPLATE_SELECTOR_MISSING",
		"Either template_id or template_slug must be supplied",
	)
	// ErrEmailDeliveryFailed models a failure to hand a message off to the
	// configured email integration (SMTP relay rejection, auth failure, dial
	// error, or an undeliverable recipient/sender). Delivery failure is a known
	// operational outcome, not a "truly unexpected" bug, so it is a modelled 500:
	// the boundary handler logs it as an intentional internal error with a stable
	// code instead of the generic "unhandled error" safety net, and the client
	// gets EMAIL_DELIVERY_FAILED rather than an opaque UNEXPECTED. The transport
	// cause is wrapped for server-side logs but never serialized to the client.
	ErrEmailDeliveryFailed = fault.Internal(
		"EMAIL_DELIVERY_FAILED",
		"Failed to deliver the email through the configured integration",
	)
	// ErrEmailDeliveryRejected models a permanent rejection of the message by the
	// configured relay (unauthorized sender identity, undeliverable recipient, or
	// rejected content). Unlike ErrEmailDeliveryFailed this is a caller-input
	// problem, not a server fault: retrying the same request will not help.
	ErrEmailDeliveryRejected = fault.BadRequest(
		"EMAIL_DELIVERY_REJECTED",
		"The email integration rejected the message. Check that the sender "+
			"identity is authorized and the recipient address is valid.",
	)
)

// classifyDispatchError maps a mailer dispatch failure to the API error the
// caller should see. A permanent rejection by the relay is the caller's problem
// and surfaces as a 422 EMAIL_DELIVERY_REJECTED; every other transport failure
// is a modelled 500 EMAIL_DELIVERY_FAILED. A cancelled context means the caller
// (or shutdown) went away mid-send, not a delivery fault, so it is returned
// unchanged to keep the context-cancellation logging policy (core/log.LevelFor)
// from surfacing it on error dashboards and alerts.
func classifyDispatchError(err error) error {
	if log.IsContextError(err) {
		return err
	}
	if errors.Is(err, provider.ErrMessageRejected) {
		return ErrEmailDeliveryRejected.Wrap(err)
	}
	return ErrEmailDeliveryFailed.Wrap(err)
}

// publicDispatchError maps a provider send error to a safe, tenant-visible
// summary for email_send_records.last_error without exposing raw peer banners,
// dial outcomes, or internal network addresses.
func publicDispatchError(err error) string {
	switch {
	case errors.Is(err, provider.ErrMessageRejected):
		return "email delivery was rejected by the mail server"
	case errors.Is(err, netguard.ErrNonPublicAddress):
		return "smtp: host address is not public"
	case errors.Is(err, context.DeadlineExceeded):
		return "email delivery timed out"
	default:
		return "email delivery failed"
	}
}

// errEmailRequiredVariablesMissing builds the validation error returned when a
// send omits variables the template version marks required. The missing names
// are surfaced both in the message and as machine-readable metadata so clients
// can highlight the offending fields.
func errEmailRequiredVariablesMissing(missing []string) *fault.Error {
	return fault.BadRequest(
		"EMAIL_REQUIRED_VARIABLES_MISSING",
		fmt.Sprintf("Missing required template variable(s): %s", strings.Join(missing, ", ")),
	).Metadata(map[string]any{"missing_variables": missing})
}

// EmailService is the product-facing entry point for managing templates
// and dispatching transactional email.
//
// Templates are versioned: every Template owns at most one DRAFT and one
// PUBLISHED version. CreateTemplate seeds a DRAFT only; senders must
// publish before the template is usable from the public API. Send always
// uses the PUBLISHED version unless SendInput.UseDraft is set (admin path).
type EmailService interface {
	CreateTemplate(ctx context.Context, in email.CreateTemplateInput) (email.Template, error)
	UpdateTemplate(ctx context.Context, in email.UpdateTemplateInput) (email.Template, error)
	UpdateTemplateDraft(ctx context.Context, in email.UpdateTemplateDraftInput) (email.TemplateVersion, error)
	GetTemplateDraft(ctx context.Context, in email.GetTemplateDraftInput) (*email.TemplateVersion, error)
	PublishTemplate(ctx context.Context, in email.PublishTemplateInput) (email.TemplateVersion, error)
	GetTemplate(ctx context.Context, in email.GetTemplateInput) (*email.Template, error)
	SearchTemplates(ctx context.Context, q emailrepo.EmailTemplateSearch) (search.Result[email.Template], error)
	DeleteTemplate(ctx context.Context, in email.DeleteTemplateInput) error

	SaveTemplateExamples(ctx context.Context, in email.SaveTemplateExamplesInput) ([]email.TemplateExample, error)

	Preview(ctx context.Context, in email.PreviewInput) (email.PreviewResult, error)
	Send(ctx context.Context, in email.SendInput) (email.SendRecord, error)
	TestSend(ctx context.Context, in email.TestSendInput) (email.SendRecord, error)

	SearchSends(ctx context.Context, q emailrepo.EmailSendSearch) (search.Result[email.SendRecord], error)
}

type emailService struct {
	transactor   transactor.Transactor
	templateRepo emailrepo.TemplateRepository
	versionRepo  emailrepo.TemplateVersionRepository
	sendRepo     emailrepo.SendRecordRepository
	instanceRepo intrepo.IntegrationInstanceRepository
	registry     *provider.Registry
	renderer     *renderer.Renderer
	rateLimits   []email.RateLimitWindow
	logger       *slog.Logger
}

// NewEmailService constructs the email orchestration service. The rate-limit
// windows are a hard-coded default for v1; switch to per-product config when
// real customers ask.
func NewEmailService(
	transactor transactor.Transactor,
	templateRepo emailrepo.TemplateRepository,
	versionRepo emailrepo.TemplateVersionRepository,
	sendRepo emailrepo.SendRecordRepository,
	instanceRepo intrepo.IntegrationInstanceRepository,
	registry *provider.Registry,
	r *renderer.Renderer,
	logger *slog.Logger,
) EmailService {
	return &emailService{
		transactor:   transactor,
		templateRepo: templateRepo,
		versionRepo:  versionRepo,
		sendRepo:     sendRepo,
		instanceRepo: instanceRepo,
		registry:     registry,
		renderer:     r,
		rateLimits:   email.DefaultRateLimits,
		logger:       logger.With(slog.String("component", "email_service")),
	}
}

// resolveMailer looks up the product's email integration, type-asserts the
// Mailer capability, and returns both the instance and the typed provider.
func (s *emailService) resolveMailer(
	ctx context.Context,
	tenantID, productID string,
) (provider.Mailer, *domainintegration.Instance, error) {
	found, err := s.instanceRepo.FindByProductAndProvider(
		ctx, tenantID, productID, string(domainintegration.ProviderTypeSMTP),
	)
	if err != nil {
		return nil, nil, err
	}
	if found.IsAbsent() {
		return nil, nil, ErrEmailIntegrationNotConfigured
	}
	instance := found.ToPtr()
	if instance.Status != domainintegration.StatusActive || !instance.IsEnabled {
		return nil, nil, ErrEmailIntegrationInactive
	}

	prov, err := s.registry.GetProvider(string(instance.ProviderType))
	if err != nil {
		return nil, instance, err
	}
	mailer, ok := prov.(provider.Mailer)
	if !ok {
		return nil, instance, ErrEmailMailerCapabilityMissing
	}
	return mailer, instance, nil
}

func (s *emailService) resolveTemplate(
	ctx context.Context, tenantID, productID string, idPtr, slugPtr *string,
) (*email.Template, error) {
	if idPtr != nil && strings.TrimSpace(*idPtr) != "" {
		found, err := s.templateRepo.FindByTenantAndProductAndID(ctx, tenantID, productID, *idPtr)
		if err != nil {
			return nil, err
		}
		if found.IsAbsent() {
			return nil, ErrEmailTemplateNotFound
		}
		return found.ToPtr(), nil
	}
	if slugPtr != nil && strings.TrimSpace(*slugPtr) != "" {
		found, err := s.templateRepo.FindByTenantAndProductAndSlug(ctx, tenantID, productID, *slugPtr)
		if err != nil {
			return nil, err
		}
		if found.IsAbsent() {
			return nil, ErrEmailTemplateNotFound
		}
		return found.ToPtr(), nil
	}
	return nil, ErrEmailTemplateSelectorMissing
}

// resolveSendVersion is the version-resolution rule for Send.
func (s *emailService) resolveSendVersion(
	ctx context.Context, templateID string, useDraft bool,
) (*email.TemplateVersion, error) {
	if useDraft {
		found, err := s.versionRepo.FindCurrentDraft(ctx, templateID)
		if err != nil {
			return nil, err
		}
		if found.IsAbsent() {
			return nil, ErrEmailTemplateNoDraft
		}
		return found.ToPtr(), nil
	}
	found, err := s.versionRepo.FindCurrentPublished(ctx, templateID)
	if err != nil {
		return nil, err
	}
	if found.IsAbsent() {
		return nil, ErrEmailTemplateNotPublished
	}
	return found.ToPtr(), nil
}

func (s *emailService) CreateTemplate(
	ctx context.Context, in email.CreateTemplateInput,
) (email.Template, error) {
	if err := validate.ValidateStruct(in); err != nil {
		return email.Template{}, err
	}

	existing, err := s.templateRepo.FindByTenantAndProductAndSlug(ctx, in.TenantID, in.ProductID, in.Slug)
	if err != nil {
		return email.Template{}, err
	}
	if existing.IsPresent() {
		return email.Template{}, ErrEmailTemplateSlugTaken
	}

	tpl := email.Template{
		PlatformTenantID: in.TenantID,
		ProductID:        in.ProductID,
		Slug:             in.Slug,
		Name:             in.Name,
		Description:      in.Description,
		IsActive:         true,
	}
	tpl.GenerateID()

	// One transaction so a failed draft leaves no template holding the slug.
	var created email.Template
	err = s.transactor.InTx(ctx, func(txCtx context.Context) error {
		var createErr error
		created, createErr = s.templateRepo.Create(txCtx, tpl)
		if errors.Is(createErr, emailrepo.ErrTemplateSlugExists) {
			return ErrEmailTemplateSlugTaken
		}
		if createErr != nil {
			return createErr
		}

		ver := email.TemplateVersion{
			TemplateID:    created.ID,
			VersionNumber: 1,
			Subject:       in.Subject,
			BodyHTML:      in.BodyHTML,
			BodyText:      in.BodyText,
			Variables:     in.Variables,
			Status:        email.TemplateVersionStatusDraft,
		}
		ver.GenerateID()
		draft, draftErr := s.versionRepo.Create(txCtx, ver)
		if draftErr != nil {
			return draftErr
		}
		created.DraftVersionID = &draft.ID
		return s.templateRepo.SetVersionPointers(txCtx, in.TenantID, created.ID, &draft.ID, nil)
	})
	if err != nil {
		return email.Template{}, err
	}
	return created, nil
}

func (s *emailService) UpdateTemplate(
	ctx context.Context, in email.UpdateTemplateInput,
) (email.Template, error) {
	if err := validate.ValidateStruct(in); err != nil {
		return email.Template{}, err
	}
	updated, err := s.templateRepo.Update(ctx, in)
	if err != nil {
		return email.Template{}, err
	}
	if updated.IsAbsent() {
		return email.Template{}, ErrEmailTemplateNotFound
	}
	return updated.Value(), nil
}

// lockTemplate serializes writes to the version pointers. Unlocked, a publish
// that read stale pointers cleared the draft pointer another publish just set.
// NO KEY UPDATE leaves send-record inserts, which key-share the template, unblocked.
func (s *emailService) lockTemplate(
	txCtx context.Context, tenantID string, productID string, templateID string,
) (*email.Template, error) {
	found, err := s.templateRepo.FindByTenantAndProductAndID(
		transactor.ForNoKeyUpdate(txCtx), tenantID, productID, templateID,
	)
	if err != nil {
		return nil, err
	}
	if found.IsAbsent() {
		return nil, ErrEmailTemplateNotFound
	}
	return found.ToPtr(), nil
}

// referencedDraft re-points a DRAFT row that the unlocked publish race left
// unreferenced, so templates already in that state recover.
func (s *emailService) referencedDraft(
	txCtx context.Context, tenantID string, tpl *email.Template,
) (*email.TemplateVersion, error) {
	if tpl.DraftVersionID != nil {
		found, err := s.versionRepo.FindByID(txCtx, *tpl.DraftVersionID)
		if err != nil {
			return nil, err
		}
		// The template envelope points at a draft version id the caller never
		// named. If that row is not there, the envelope and the version table
		// disagree — a server invariant, not a "no draft" state the caller
		// could reach by never publishing one.
		if found.IsAbsent() {
			return nil, fmt.Errorf(
				"draft version %s missing for template %s", *tpl.DraftVersionID, tpl.ID,
			)
		}
		return found.ToPtr(), nil
	}

	unreferenced, err := s.versionRepo.FindCurrentDraft(txCtx, tpl.ID)
	if err != nil {
		return nil, err
	}
	if unreferenced.IsAbsent() {
		return nil, nil
	}
	draft := unreferenced.Value()
	if err = s.templateRepo.SetVersionPointers(
		txCtx, tenantID, tpl.ID, &draft.ID, tpl.PublishedVersionID,
	); err != nil {
		return nil, err
	}
	return &draft, nil
}

func (s *emailService) lockedDraft(
	txCtx context.Context, tenantID string, tpl *email.Template,
) (*email.TemplateVersion, error) {
	draft, err := s.referencedDraft(txCtx, tenantID, tpl)
	if err != nil || draft != nil {
		return draft, err
	}
	if tpl.PublishedVersionID == nil {
		return nil, nil
	}
	foundPub, err := s.versionRepo.FindByID(txCtx, *tpl.PublishedVersionID)
	if err != nil {
		return nil, err
	}
	if foundPub.IsAbsent() {
		return nil, fmt.Errorf(
			"published version %s missing for template %s", *tpl.PublishedVersionID, tpl.ID,
		)
	}
	return s.openDraftFrom(txCtx, tenantID, foundPub.Value())
}

func (s *emailService) openDraftFrom(
	txCtx context.Context, tenantID string, published email.TemplateVersion,
) (*email.TemplateVersion, error) {
	next, err := s.versionRepo.NextVersionNumber(txCtx, published.TemplateID)
	if err != nil {
		return nil, err
	}
	newDraft := email.TemplateVersion{
		TemplateID:    published.TemplateID,
		VersionNumber: next,
		Subject:       published.Subject,
		BodyHTML:      published.BodyHTML,
		BodyText:      published.BodyText,
		Variables:     published.Variables,
		Status:        email.TemplateVersionStatusDraft,
	}
	newDraft.GenerateID()
	created, err := s.versionRepo.Create(txCtx, newDraft)
	if err != nil {
		return nil, err
	}
	if err = s.templateRepo.SetVersionPointers(
		txCtx, tenantID, published.TemplateID, &created.ID, &published.ID,
	); err != nil {
		return nil, err
	}
	return &created, nil
}

func (s *emailService) UpdateTemplateDraft(
	ctx context.Context, in email.UpdateTemplateDraftInput,
) (email.TemplateVersion, error) {
	var updated email.TemplateVersion
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		tpl, err := s.lockTemplate(txCtx, in.TenantID, in.ProductID, in.TemplateID)
		if err != nil {
			return err
		}
		draft, err := s.lockedDraft(txCtx, in.TenantID, tpl)
		if err != nil {
			return fmt.Errorf("update draft: %w", err)
		}
		if draft == nil {
			return ErrEmailTemplateNoDraft
		}

		if in.Subject != nil {
			draft.Subject = *in.Subject
		}
		if in.BodyHTML != nil {
			draft.BodyHTML = *in.BodyHTML
		}
		if in.BodyText != nil {
			draft.BodyText = *in.BodyText
		}
		if in.Variables != nil {
			draft.Variables = *in.Variables
		}
		updated, err = s.versionRepo.Update(txCtx, *draft)
		return err
	})
	return updated, err
}

// GetTemplateDraft returns the current DRAFT version of a template. If no
// draft exists but a published version is present, a new draft is created
// from the published content and the template envelope is updated accordingly.
// Returns nil when the template has neither a draft nor a published version.
func (s *emailService) GetTemplateDraft(
	ctx context.Context, in email.GetTemplateDraftInput,
) (*email.TemplateVersion, error) {
	var draft *email.TemplateVersion
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		tpl, err := s.lockTemplate(txCtx, in.TenantID, in.ProductID, in.TemplateID)
		if err != nil {
			return err
		}
		draft, err = s.lockedDraft(txCtx, in.TenantID, tpl)
		if err != nil {
			return fmt.Errorf("get draft: %w", err)
		}
		return nil
	})
	return draft, err
}

// PublishTemplate swaps the draft into the published slot and opens the next
// draft from it in the same transaction.
func (s *emailService) PublishTemplate(
	ctx context.Context, in email.PublishTemplateInput,
) (email.TemplateVersion, error) {
	var published email.TemplateVersion
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		tpl, err := s.lockTemplate(txCtx, in.TenantID, in.ProductID, in.TemplateID)
		if err != nil {
			return err
		}
		draft, err := s.referencedDraft(txCtx, in.TenantID, tpl)
		if err != nil {
			return fmt.Errorf("publish: %w", err)
		}
		if draft == nil {
			return ErrEmailTemplateNoDraft
		}

		if tpl.PublishedVersionID != nil {
			if err = s.versionRepo.UpdateStatus(
				txCtx, *tpl.PublishedVersionID, email.TemplateVersionStatusArchived, nil,
			); err != nil {
				return err
			}
		}
		publishedAt := time.Now()
		if err = s.versionRepo.UpdateStatus(
			txCtx, draft.ID, email.TemplateVersionStatusPublished, &publishedAt,
		); err != nil {
			return err
		}

		foundPublished, err := s.versionRepo.FindByID(txCtx, draft.ID)
		if err != nil {
			return err
		}
		if foundPublished.IsAbsent() {
			return fmt.Errorf("publish: version %s missing after its status update", draft.ID)
		}
		published = foundPublished.Value()

		_, err = s.openDraftFrom(txCtx, in.TenantID, published)
		return err
	})
	if err != nil {
		return email.TemplateVersion{}, err
	}
	return published, nil
}

func (s *emailService) GetTemplate(
	ctx context.Context, in email.GetTemplateInput,
) (*email.Template, error) {
	found, err := s.templateRepo.FindByTenantAndProductAndID(ctx, in.TenantID, in.ProductID, in.ID)
	if err != nil {
		return nil, err
	}
	return found.ToPtr(), nil
}

func (s *emailService) SearchTemplates(
	ctx context.Context, q emailrepo.EmailTemplateSearch,
) (search.Result[email.Template], error) {
	return s.templateRepo.Search(ctx, q)
}

func (s *emailService) DeleteTemplate(
	ctx context.Context, in email.DeleteTemplateInput,
) error {
	found, err := s.templateRepo.FindByTenantAndProductAndID(ctx, in.TenantID, in.ProductID, in.ID)
	if err != nil {
		return err
	}
	if found.IsAbsent() {
		return ErrEmailTemplateNotFound
	}

	return s.templateRepo.DeleteByTenantAndProductAndID(ctx, in.TenantID, in.ProductID, in.ID)
}

func (s *emailService) SaveTemplateExamples(
	ctx context.Context, in email.SaveTemplateExamplesInput,
) ([]email.TemplateExample, error) {
	found, err := s.templateRepo.FindByTenantAndProductAndID(ctx, in.TenantID, in.ProductID, in.TemplateID)
	if err != nil {
		return nil, err
	}
	if found.IsAbsent() {
		return nil, ErrEmailTemplateNotFound
	}
	if err = s.templateRepo.SaveExamples(ctx, in.TenantID, in.ProductID, in.TemplateID, in.Examples); err != nil {
		return nil, err
	}
	return in.Examples, nil
}

func (s *emailService) Preview(
	ctx context.Context, in email.PreviewInput,
) (email.PreviewResult, error) {
	foundTpl, err := s.templateRepo.FindByTenantAndProductAndID(
		ctx,
		in.TenantID,
		in.ProductID,
		in.TemplateID,
	)
	if err != nil {
		return email.PreviewResult{}, err
	}
	if foundTpl.IsAbsent() {
		return email.PreviewResult{}, ErrEmailTemplateNotFound
	}
	tpl := foundTpl.ToPtr()
	var foundVersion functional.Option[email.TemplateVersion]
	if in.UsePublished {
		if tpl.PublishedVersionID == nil {
			return email.PreviewResult{}, ErrEmailTemplateNotPublished
		}
		foundVersion, err = s.versionRepo.FindByID(ctx, *tpl.PublishedVersionID)
	} else {
		if tpl.DraftVersionID == nil {
			return email.PreviewResult{}, ErrEmailTemplateNoDraft
		}
		foundVersion, err = s.versionRepo.FindByID(ctx, *tpl.DraftVersionID)
	}
	if err != nil {
		return email.PreviewResult{}, err
	}
	if foundVersion.IsAbsent() {
		return email.PreviewResult{}, fmt.Errorf(
			"preview: template %s version missing", tpl.ID,
		)
	}
	v := foundVersion.ToPtr()
	res, err := s.renderer.RenderContext(ctx, v, in.Variables)
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return email.PreviewResult{}, err
		}
		return email.PreviewResult{}, fault.BadRequest(
			"EMAIL_TEMPLATE_RENDER_ERROR",
			err.Error(),
		)
	}
	return email.PreviewResult{
		Subject:  res.Subject,
		BodyHTML: res.BodyHTML,
		BodyText: res.BodyText,
		Warnings: res.Warnings,
	}, nil
}

// Send dispatches a transactional email through the product's configured
// integration. Honours dedupe key and rate limits.
//
// Order matters: we look up dedupe before doing any other work so a repeated
// submission is fast and cheap; we persist the SendRecord before dialing the
// SMTP server so a connection failure leaves a FAILED audit row.
func (s *emailService) Send(
	ctx context.Context, in email.SendInput,
) (email.SendRecord, error) {
	// retryRecord is a prior send for this dedupe key that FAILED — we re-dispatch
	// it (reusing the row) instead of returning the stale failure. Any other
	// status (queued/sending/sent) is a genuine duplicate and short-circuits.
	var retryRecord *email.SendRecord
	if in.DedupeKey != nil && strings.TrimSpace(*in.DedupeKey) != "" {
		found, err := s.sendRepo.FindByTenantAndProductAndDedupeKey(
			ctx,
			in.TenantID,
			in.ProductID,
			*in.DedupeKey,
		)
		if err != nil {
			return email.SendRecord{}, err
		}
		if found.IsPresent() {
			existing := found.ToPtr()
			if existing.Status != email.SendStatusFailed {
				return *existing, nil
			}
			retryRecord = existing
		}
	}

	mailer, instance, err := s.resolveMailer(ctx, in.TenantID, in.ProductID)
	if err != nil {
		return email.SendRecord{}, err
	}

	tpl, err := s.resolveTemplate(ctx, in.TenantID, in.ProductID, in.TemplateID, in.TemplateSlug)
	if err != nil {
		return email.SendRecord{}, err
	}
	version, err := s.resolveSendVersion(ctx, tpl.ID, in.UseDraft)
	if err != nil {
		return email.SendRecord{}, err
	}

	if missing := email.MissingRequiredVariables(version.Variables, in.Variables); len(missing) > 0 {
		return email.SendRecord{}, errEmailRequiredVariablesMissing(missing)
	}

	sender, err := mailer.SenderIdentity(ctx, instance)
	if err != nil {
		// SenderIdentity decrypts and validates the integration's stored config
		// before we touch the relay, so its failure modes (an undecryptable
		// credential, a missing encryption key) are the same class of integration
		// failure as a dispatch error. Classify it the same way: otherwise it
		// reaches the strict boundary unmodelled and is logged as the generic
		// "unhandled error" 500 safety net instead of a stable, intentional
		// EMAIL_DELIVERY_FAILED. No SendRecord exists yet, so there is nothing to
		// mark FAILED here.
		return email.SendRecord{}, classifyDispatchError(err)
	}

	rendered, err := s.renderer.RenderContext(ctx, version, in.Variables)
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return email.SendRecord{}, err
		}
		return email.SendRecord{}, fault.BadRequest("EMAIL_TEMPLATE_RENDER_ERROR", err.Error())
	}
	// A retry resends the recorded message, so the send record always matches what was delivered.
	if retryRecord != nil && !isSameMessage(*retryRecord, in, rendered) {
		return email.SendRecord{}, fault.Conflict("EMAIL_DEDUPE_KEY_REUSED",
			"The dedupe key belongs to a failed send of another message; use a new dedupe key.")
	}

	varsJSON := json.RawMessage("{}")
	if len(in.Variables) > 0 {
		var raw []byte
		raw, err = json.Marshal(in.Variables)
		if err != nil {
			return email.SendRecord{}, err
		}
		varsJSON = raw
	}

	if err = s.checkRateLimits(ctx, in); err != nil {
		return email.SendRecord{}, err
	}

	var persisted email.SendRecord
	var messageID string
	if retryRecord != nil {
		// Re-dispatch a previously FAILED send, reusing its row (the dedupe unique
		// index forbids a second row for the same key).
		var claimed bool
		persisted, claimed, err = s.claimFailedSend(ctx, in, *retryRecord)
		if err != nil || !claimed {
			return persisted, err
		}
		messageID = persisted.MessageID
	} else {
		rec := email.SendRecord{
			PlatformTenantID:      in.TenantID,
			ProductID:             in.ProductID,
			IntegrationInstanceID: instance.ID,
			TemplateID:            &tpl.ID,
			TemplateVersionID:     &version.ID,
			DedupeKey:             in.DedupeKey,
			ToAddress:             in.ToAddress,
			ToName:                in.ToName,
			FromAddress:           sender.Email,
			FromName:              sender.Name,
			Subject:               rendered.Subject,
			BodyHTML:              rendered.BodyHTML,
			BodyText:              rendered.BodyText,
			VariablesJSON:         varsJSON,
			Status:                email.SendStatusQueued,
		}
		rec.GenerateID()
		messageID = ids.MustNew("emid")
		rec.MessageID = messageID

		var createdNew bool
		persisted, createdNew, err = s.createSendRecord(ctx, in, rec)
		if err != nil {
			return email.SendRecord{}, err
		}
		if !createdNew {
			return persisted, nil
		}
	}

	msg := provider.OutboundMessage{
		From:      sender,
		To:        []provider.Address{{Email: in.ToAddress, Name: in.ToName}},
		Subject:   rendered.Subject,
		HTML:      rendered.BodyHTML,
		Text:      rendered.BodyText,
		MessageID: messageID,
	}

	// The record is persisted, so a duplicate request already gets it back as
	// in flight. The dispatch therefore runs on a context detached from the
	// caller's request: a caller that hangs up while the relay is slow must not
	// cancel the provider's transient-reply retry and leave the record FAILED
	// behind that duplicate's 201. Detaching drops only cancellation and keeps
	// request-scoped values (trace correlation); the timeout bounds the dispatch.
	dispatchCtx, cancelDispatch := context.WithTimeout(context.WithoutCancel(ctx), emailDispatchTimeout)
	defer cancelDispatch()
	dispatchErr := mailer.Send(dispatchCtx, instance, msg)

	// mailer.Send has already had its outbound side effect — the message was
	// handed to the provider or definitively rejected — so the terminal status
	// write must survive cancellation of the caller's request context, or a
	// delivered email can stay recorded as unsent. The timeout keeps the
	// detached write bounded.
	persistCtx, cancelPersist := context.WithTimeout(context.WithoutCancel(ctx), emailStatusPersistTimeout)
	defer cancelPersist()

	if dispatchErr != nil {
		// Log the raw transport/SMTP error internally, but persist only a
		// sanitized summary on email_send_records.last_error so peer banners
		// and dial outcomes cannot leak to tenants (anchor#408).
		log.ErrorTo(ctx, s.logger, dispatchErr, "email dispatch failed", slog.String("send_id", persisted.ID))
		errMsg := publicDispatchError(dispatchErr)
		if updErr := s.sendRepo.UpdateStatus(
			persistCtx, in.TenantID, persisted.ID, email.SendStatusFailed, &errMsg, nil,
		); updErr != nil {
			log.ErrorTo(ctx, s.logger, updErr, "update FAILED status", slog.String("send_id", persisted.ID))
		}
		persisted.Status = email.SendStatusFailed
		persisted.LastError = &errMsg
		return persisted, classifyDispatchError(dispatchErr)
	}

	now := time.Now()
	if err = s.sendRepo.UpdateStatus(
		persistCtx, in.TenantID, persisted.ID, email.SendStatusSent, nil, &now,
	); err != nil {
		log.ErrorTo(ctx, s.logger, err, "update SENT status", slog.String("send_id", persisted.ID))
	}
	persisted.Status = email.SendStatusSent
	persisted.SentAt = &now
	return persisted, nil
}

func (s *emailService) checkRateLimits(ctx context.Context, in email.SendInput) error {
	for _, w := range s.rateLimits {
		since := time.Now().Add(-w.WindowDuration)
		count, err := s.sendRepo.CountSince(ctx, in.TenantID, in.ProductID, since)
		if err != nil {
			return err
		}
		if count >= w.MaxSends {
			return ErrEmailRateLimitExceeded
		}
	}

	return nil
}

// isEmailSendDedupeConflict reports whether err is the unique violation raised
// when a concurrent send races on the same dedupe key.
func isEmailSendDedupeConflict(err error) bool {
	return pgerr.IsUniqueViolation(err, emailSendDedupeConstraint)
}

func (s *emailService) createSendRecord(
	ctx context.Context,
	in email.SendInput,
	rec email.SendRecord,
) (email.SendRecord, bool, error) {
	persisted, err := s.sendRepo.Create(ctx, in.TenantID, in.ProductID, rec)
	if err == nil {
		return persisted, true, nil
	}
	if in.DedupeKey == nil || strings.TrimSpace(*in.DedupeKey) == "" || !isEmailSendDedupeConflict(err) {
		return email.SendRecord{}, false, err
	}

	found, findErr := s.sendRepo.FindByTenantAndProductAndDedupeKey(
		ctx,
		in.TenantID,
		in.ProductID,
		*in.DedupeKey,
	)
	if findErr != nil {
		return email.SendRecord{}, false, findErr
	}
	if found.IsPresent() {
		return found.Value(), false, nil
	}

	return email.SendRecord{}, false, err
}

func isSameMessage(record email.SendRecord, in email.SendInput, rendered renderer.Result) bool {
	return record.ToAddress == in.ToAddress && record.ToName == in.ToName &&
		record.Subject == rendered.Subject && record.BodyHTML == rendered.BodyHTML &&
		record.BodyText == rendered.BodyText
}

// claimFailedSend takes a FAILED record for one more dispatch. When another
// retry took it first, it returns the record as that retry left it.
func (s *emailService) claimFailedSend(
	ctx context.Context, in email.SendInput, failed email.SendRecord,
) (email.SendRecord, bool, error) {
	claimed, err := s.sendRepo.RequeueFailed(ctx, in.TenantID, failed.ID)
	if err != nil {
		return email.SendRecord{}, false, err
	}
	if claimed.IsPresent() {
		return claimed.Value(), true, nil
	}

	current, err := s.sendRepo.FindByTenantAndProductAndDedupeKey(ctx, in.TenantID, in.ProductID, *in.DedupeKey)
	if err != nil {
		return email.SendRecord{}, false, err
	}
	if current.IsAbsent() {
		return email.SendRecord{}, false, fmt.Errorf("email send %s missing after a lost retry claim", failed.ID)
	}
	return current.Value(), false, nil
}

func (s *emailService) TestSend(
	ctx context.Context, in email.TestSendInput,
) (email.SendRecord, error) {
	tplID := in.TemplateID
	return s.Send(ctx, email.SendInput{
		TenantID:   in.TenantID,
		ProductID:  in.ProductID,
		TemplateID: &tplID,
		ToAddress:  in.ToAddress,
		Variables:  in.Variables,
		UseDraft:   true,
		IsTestSend: true,
	})
}

func (s *emailService) SearchSends(
	ctx context.Context, q emailrepo.EmailSendSearch,
) (search.Result[email.SendRecord], error) {
	return s.sendRepo.Search(ctx, q)
}
