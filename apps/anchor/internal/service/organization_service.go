package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"

	"github.com/nanostack-dev/nanostack-framework/core/log"

	"github.com/nanostack-dev/nanostack-framework/db/search"
	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/nanostack-framework/pkg/fault"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"
	"github.com/nanostack-dev/nanostack-framework/pkg/validate"
	"github.com/nanostack-dev/pgkit/pglock"

	"anchor/internal/domain/license"
	"anchor/internal/domain/organization"
	"anchor/internal/events"
	licensesvc "anchor/internal/license/service"
	"anchor/internal/repository"
	rtservice "anchor/internal/resourcetype/service"
	assignments "anchor/internal/roleassignment/service"
)

const lockKeyCreateWithMember = "organization:create-with-member:%s:%s"

// Organization metadata limits. These are business rules, so they live here
// rather than as CHECK constraints on the column, and they are documented in
// the Metadata schema in openapi.yaml.
const (
	maxOrganizationMetadataKeys        = 50
	maxOrganizationMetadataKeyLength   = 64
	maxOrganizationMetadataValueLength = 512
)

// buildOrganizationMetadata validates caller-supplied metadata and encodes it
// for storage. A nil or empty map yields nil, which is stored as SQL NULL.
func buildOrganizationMetadata(metadata map[string]any) (json.RawMessage, error) {
	if len(metadata) == 0 {
		return nil, nil
	}

	if len(metadata) > maxOrganizationMetadataKeys {
		return nil, NewOrganizationMetadataTooManyKeysError(
			len(metadata), maxOrganizationMetadataKeys,
		)
	}

	for key, value := range metadata {
		if strings.TrimSpace(key) == "" || len(key) > maxOrganizationMetadataKeyLength {
			return nil, NewOrganizationMetadataInvalidKeyError(
				key, maxOrganizationMetadataKeyLength,
			)
		}

		switch typed := value.(type) {
		case string:
			if len(typed) > maxOrganizationMetadataValueLength {
				return nil, NewOrganizationMetadataValueTooLongError(
					key, maxOrganizationMetadataValueLength,
				)
			}
		case bool, float64, float32, json.Number,
			int, int8, int16, int32, int64,
			uint, uint8, uint16, uint32, uint64:
			// Scalar values are accepted as-is.
		default:
			// Rejects null, arrays and nested objects.
			return nil, NewOrganizationMetadataInvalidValueError(key)
		}
	}

	encoded, err := json.Marshal(metadata)
	if err != nil {
		return nil, fault.ErrUnexpected
	}

	return encoded, nil
}

type OrganizationService interface {
	Find(ctx context.Context, input organization.FindOrganizationInput) (
		organization.Organization, error,
	)
	Create(
		ctx context.Context, input organization.CreateOrganizationInput,
	) (organization.Organization, error)
	CreateWithMember(
		ctx context.Context, input organization.CreateOrganizationWithMemberInput,
	) (organization.OrganizationWithMemberResult, error)
	Update(
		ctx context.Context, input organization.UpdateOrganizationInput,
	) (organization.Organization, error)
	Delete(ctx context.Context, input organization.DeleteOrganizationInput) error
	// Search reads one page of the product's organizations. q carries the
	// product scope; tenantID is read only when include names a related
	// resource that is tenant-scoped.
	Search(
		ctx context.Context, q repository.OrganizationSearch, tenantID string, include []organization.Include,
	) (search.Result[organization.Organization], error)
}

type organizationService struct {
	organizationRepo  repository.OrganizationRepository
	orgMembershipRepo repository.OrganizationMembershipRepository
	productUserRepo   repository.ProductUserRepository
	productRoleRepo   repository.ProductRoleRepository
	resourceTypes     rtservice.Service
	roleAssignments   assignments.Service
	licenses          licensesvc.OrganizationLicenseService
	licenseTemplates  licensesvc.LicenseTemplateService
	transactor        transactor.Transactor
	lock              *pglock.Client
	events            events.Emitter
	logger            *slog.Logger
}

func NewOrganizationService(
	organizationRepo repository.OrganizationRepository,
	orgMembershipRepo repository.OrganizationMembershipRepository,
	productUserRepo repository.ProductUserRepository,
	productRoleRepo repository.ProductRoleRepository,
	resourceTypes rtservice.Service,
	roleAssignments assignments.Service,
	licenses licensesvc.OrganizationLicenseService,
	licenseTemplates licensesvc.LicenseTemplateService,
	tx transactor.Transactor,
	lock *pglock.Client,
	eventEmitter events.Emitter,
	logger *slog.Logger,
) OrganizationService {
	return &organizationService{
		organizationRepo:  organizationRepo,
		orgMembershipRepo: orgMembershipRepo,
		productUserRepo:   productUserRepo,
		productRoleRepo:   productRoleRepo,
		resourceTypes:     resourceTypes,
		roleAssignments:   roleAssignments,
		licenses:          licenses,
		licenseTemplates:  licenseTemplates,
		transactor:        tx,
		lock:              lock,
		events:            eventEmitter,
		logger:            logger.With(slog.String("component", "organization_service")),
	}
}

func (s *organizationService) emitOrganization(
	ctx context.Context, eventType events.Type, productID, organizationID string,
) error {
	return s.events.Emit(ctx, events.Event{
		Type:      eventType,
		ProductID: productID,
		Data:      events.Data{events.FieldOrganizationID: organizationID},
	})
}

func (s *organizationService) resolveLicenseTemplate(
	ctx context.Context, tenantID, productID string, templateID *string,
) (*license.Template, error) {
	if templateID == nil {
		return nil, nil //nolint:nilnil // no license asked for is not an error
	}

	template, err := s.licenseTemplates.GetTemplate(transactor.ForShare(ctx), license.GetTemplateInput{
		TenantID:   tenantID,
		ProductID:  productID,
		TemplateID: *templateID,
	})
	if err != nil {
		return nil, err
	}
	if template == nil {
		// A bad request, not the 404 the license route answers: this call
		// addressed the organization collection, which exists.
		return nil, NewOrganizationLicenseTemplateNotFoundError(*templateID)
	}
	return template, nil
}

func (s *organizationService) instantiateLicense(
	ctx context.Context, tenantID, productID, organizationID string, template *license.Template,
) (*license.OrganizationLicense, error) {
	if template == nil {
		return nil, nil //nolint:nilnil // no license asked for is not an error
	}

	instantiated, err := s.licenses.Instantiate(ctx, license.InstantiateLicenseInput{
		TenantID:       tenantID,
		ProductID:      productID,
		OrganizationID: organizationID,
		TemplateID:     template.ID,
	})
	if err != nil {
		return nil, err
	}
	return &instantiated, nil
}

func (s *organizationService) Find(
	ctx context.Context, input organization.FindOrganizationInput,
) (organization.Organization, error) {
	logger := s.logger.With(slog.String("operation", "Find"))

	if err := validate.ValidateStruct(input); err != nil {
		return organization.Organization{}, err
	}

	foundOrg, err := s.organizationRepo.FindByProductAndID(ctx, input.ProductID, input.OrganizationID)
	if err != nil {
		logger.ErrorContext(ctx, "failed to find organization",
			slog.String("product_id", input.ProductID),
			slog.String("organization_id", input.OrganizationID),
			log.Err(err),
		)
		return organization.Organization{}, err
	}
	if foundOrg.IsAbsent() {
		return organization.Organization{}, organization.ErrOrganizationNotFound
	}

	attached, err := s.attachIncludes(
		ctx,
		input.TenantID,
		input.ProductID,
		[]organization.Organization{foundOrg.Value()},
		input.Include,
	)
	if err != nil {
		return organization.Organization{}, err
	}
	return attached[0], nil
}

// attachIncludes fills in the related resources the caller named. Each one is
// read for the whole page at once, so a search including a resource costs one
// statement rather than one per organization.
func (s *organizationService) attachIncludes(
	ctx context.Context,
	tenantID, productID string,
	organizations []organization.Organization,
	includes []organization.Include,
) ([]organization.Organization, error) {
	if len(organizations) == 0 {
		return organizations, nil
	}
	organizationIDs := functional.Slice(organizations).Map(func(org organization.Organization) string {
		return org.ID
	}).ToSlice()
	if slices.Contains(includes, organization.IncludeLicense) {
		licenses, err := s.licenses.ListByOrganizations(ctx, license.ListLicensesByOrganizationsInput{
			TenantID: tenantID, ProductID: productID, OrganizationIDs: organizationIDs,
		})
		if err != nil {
			return nil, err
		}
		for i, org := range organizations {
			if held, ok := licenses[org.ID]; ok {
				organizations[i].License = &held
			}
		}
	}
	return organizations, nil
}

func (s *organizationService) Create(
	ctx context.Context, input organization.CreateOrganizationInput,
) (organization.Organization, error) {
	logger := s.logger.With(slog.String("operation", "Create"))

	if err := validate.ValidateStruct(input); err != nil {
		return organization.Organization{}, err
	}

	metadataJSON, err := buildOrganizationMetadata(input.Metadata)
	if err != nil {
		return organization.Organization{}, err
	}

	org := organization.Organization{
		ProductID:    input.ProductID,
		Name:         input.Name,
		Description:  input.Description,
		MetadataJSON: metadataJSON,
	}
	org.GenerateID()

	// One transaction so a refused license template leaves no organization behind.
	var created organization.Organization
	if txErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		template, templateErr := s.resolveLicenseTemplate(
			txCtx, input.TenantID, input.ProductID, input.LicenseTemplateID,
		)
		if templateErr != nil {
			return templateErr
		}

		var createErr error
		created, createErr = s.organizationRepo.Create(txCtx, org)
		if createErr != nil {
			logger.ErrorContext(txCtx, "failed to create organization",
				slog.String("product_id", input.ProductID),
				slog.String("name", input.Name),
				log.Err(createErr),
			)
			return createErr
		}

		instantiated, licenseErr := s.instantiateLicense(
			txCtx, input.TenantID, input.ProductID, created.ID, template,
		)
		if licenseErr != nil {
			logger.ErrorContext(txCtx, "failed to license the new organization",
				slog.String("product_id", input.ProductID),
				slog.String("organization_id", created.ID),
				log.Err(licenseErr),
			)
			return licenseErr
		}
		created.License = instantiated

		return s.emitOrganization(txCtx, events.OrganizationCreated, created.ProductID, created.ID)
	}); txErr != nil {
		return organization.Organization{}, txErr
	}

	logger.InfoContext(ctx, "organization created",
		slog.String("organization_id", created.ID),
		slog.String("product_id", input.ProductID),
		slog.String("name", input.Name),
		slog.Bool("licensed", created.License != nil),
	)

	return created, nil
}

func (s *organizationService) CreateWithMember(
	ctx context.Context, input organization.CreateOrganizationWithMemberInput,
) (organization.OrganizationWithMemberResult, error) {
	logger := s.logger.With(slog.String("operation", "CreateWithMember"))

	if err := validate.ValidateStruct(input); err != nil {
		return organization.OrganizationWithMemberResult{}, err
	}

	metadataJSON, err := buildOrganizationMetadata(input.Metadata)
	if err != nil {
		return organization.OrganizationWithMemberResult{}, err
	}

	existing, err := s.findExistingOrganizationWithMember(ctx, input, logger)
	if err != nil {
		return organization.OrganizationWithMemberResult{}, err
	}
	if existing.IsPresent() {
		return existing.Value(), nil
	}

	// No existing membership — acquire the lock and create the org + founding membership atomically.
	lockKey := fmt.Sprintf(lockKeyCreateWithMember, input.ProductID, input.ProductUserID)

	var createdOrg organization.Organization
	var createdMembership organization.Membership

	acquired, err := s.lock.TryWithLock(ctx, lockKey, func(lockCtx context.Context, tx *sql.Tx) error {
		lockCtx = transactor.WithTx(lockCtx, tx)

		// A create that committed after the first check is visible only here.
		var existingErr error
		existing, existingErr = s.findExistingOrganizationWithMember(lockCtx, input, logger)
		if existingErr != nil || existing.IsPresent() {
			return existingErr
		}

		foundProductUser, lookupErr := s.productUserRepo.FindByProductIDAndID(
			lockCtx,
			input.ProductID,
			input.ProductUserID,
		)
		if lookupErr != nil {
			logger.ErrorContext(lockCtx, "failed to verify product user",
				log.Err(lookupErr),
				slog.String("product_id", input.ProductID),
				slog.String("product_user_id", input.ProductUserID),
			)
			return lookupErr
		}
		if foundProductUser.IsAbsent() {
			return NewBodyProductUserNotFoundError(input.ProductUserID)
		}

		if roleErr := s.checkFoundingRole(lockCtx, input.ProductID, input.RoleID, logger); roleErr != nil {
			return roleErr
		}

		template, templateErr := s.resolveLicenseTemplate(
			lockCtx, input.TenantID, input.ProductID, input.LicenseTemplateID,
		)
		if templateErr != nil {
			return templateErr
		}

		org := organization.Organization{
			ProductID:    input.ProductID,
			Name:         input.Name,
			Description:  input.Description,
			MetadataJSON: metadataJSON,
		}
		org.GenerateID()

		createdOrg, err = s.organizationRepo.Create(lockCtx, org)
		if err != nil {
			logger.ErrorContext(lockCtx, "failed to create organization",
				log.Err(err),
				slog.String("product_id", input.ProductID),
				slog.String("name", input.Name),
			)
			return err
		}

		createdMembership, err = s.orgMembershipRepo.Create(
			lockCtx, input.ProductID, createdOrg.ID, input.ProductUserID, input.RoleID,
		)
		if errors.Is(err, repository.ErrOrganizationMembershipRoleGone) {
			return NewBodyRoleNotFoundError(loggedRoleID(input.RoleID))
		}
		if err != nil {
			logger.ErrorContext(lockCtx, "failed to create founding membership",
				log.Err(err),
				slog.String("product_id", input.ProductID),
				slog.String("organization_id", createdOrg.ID),
				slog.String("product_user_id", input.ProductUserID),
			)
			return err
		}

		createdLicense, licenseErr := s.instantiateLicense(
			lockCtx, input.TenantID, input.ProductID, createdOrg.ID, template,
		)
		if licenseErr != nil {
			logger.ErrorContext(lockCtx, "failed to license the new organization",
				log.Err(licenseErr),
				slog.String("product_id", input.ProductID),
				slog.String("organization_id", createdOrg.ID),
			)
			return licenseErr
		}
		createdOrg.License = createdLicense

		if emitErr := s.emitOrganization(
			lockCtx,
			events.OrganizationCreated,
			createdOrg.ProductID,
			createdOrg.ID,
		); emitErr != nil {
			return emitErr
		}
		return s.events.Emit(lockCtx, events.Event{
			Type:      events.MembershipCreated,
			ProductID: input.ProductID,
			Data: events.Data{
				events.FieldOrganizationID: createdOrg.ID,
				events.FieldProductUserID:  input.ProductUserID,
			},
		})
	})
	if err != nil {
		return organization.OrganizationWithMemberResult{}, err
	}
	if !acquired {
		logger.WarnContext(ctx, "create-with-member lock was busy; concurrent request in progress",
			slog.String("product_id", input.ProductID),
			slog.String("product_user_id", input.ProductUserID),
		)
		return organization.OrganizationWithMemberResult{}, fault.Conflict(
			"ORGANIZATION_CREATE_WITH_MEMBER_BUSY",
			"Another request is creating an organization for this product user. Try again.",
		).Metadata(map[string]any{
			"product_id":      input.ProductID,
			"product_user_id": input.ProductUserID,
		})
	}
	if existing.IsPresent() {
		return existing.Value(), nil
	}

	logger.InfoContext(ctx, "organization created with founding member",
		slog.String("product_id", input.ProductID),
		slog.String("organization_id", createdOrg.ID),
		slog.String("product_user_id", input.ProductUserID),
		slog.String("role_id", loggedRoleID(input.RoleID)),
	)

	return organization.OrganizationWithMemberResult{
		Organization: createdOrg,
		Membership:   createdMembership,
		WasExisting:  false,
	}, nil
}

func (s *organizationService) findExistingOrganizationWithMember(
	ctx context.Context, input organization.CreateOrganizationWithMemberInput, logger *slog.Logger,
) (functional.Option[organization.OrganizationWithMemberResult], error) {
	existingMemberships, err := s.orgMembershipRepo.FindByProductUserID(
		ctx, input.ProductID, input.ProductUserID, organization.WithoutRolePermissions,
	)
	if err != nil {
		logger.ErrorContext(ctx, "failed to check existing memberships for idempotency",
			log.Err(err),
			slog.String("product_id", input.ProductID),
			slog.String("product_user_id", input.ProductUserID),
		)
		return functional.None[organization.OrganizationWithMemberResult](), err
	}
	if len(existingMemberships) == 0 {
		return functional.None[organization.OrganizationWithMemberResult](), nil
	}

	existing := existingMemberships[0]

	// Below, the organization and membership are re-read by an id this call
	// never named; both came off existingMemberships a moment ago. Neither
	// caller input caused an absence here, so a miss is a server invariant,
	// not a 404: see PublishTemplate's second guard.
	foundOrg, errGetOrg := s.organizationRepo.FindByProductAndID(ctx, input.ProductID, existing.OrganizationID)
	if errGetOrg != nil {
		return functional.None[organization.OrganizationWithMemberResult](), errGetOrg
	}
	if foundOrg.IsAbsent() {
		return functional.None[organization.OrganizationWithMemberResult](), fmt.Errorf(
			"create-with-member: organization %s missing after membership lookup",
			existing.OrganizationID,
		)
	}
	org := foundOrg.ToPtr()

	foundMembership, errGetMembership := s.orgMembershipRepo.FindByOrgIDAndUserID(
		ctx, input.ProductID, existing.OrganizationID, input.ProductUserID, organization.WithoutRolePermissions,
	)
	if errGetMembership != nil {
		return functional.None[organization.OrganizationWithMemberResult](), errGetMembership
	}
	if foundMembership.IsAbsent() {
		return functional.None[organization.OrganizationWithMemberResult](), fmt.Errorf(
			"create-with-member: membership for product user %s in organization %s missing after lookup",
			input.ProductUserID, existing.OrganizationID,
		)
	}
	membership := foundMembership.ToPtr()

	logger.InfoContext(ctx, "CreateWithMember: returning existing org+membership (idempotent)",
		slog.String("product_id", input.ProductID),
		slog.String("organization_id", org.ID),
		slog.String("product_user_id", input.ProductUserID),
	)

	return functional.Some(organization.OrganizationWithMemberResult{
		Organization: *org,
		Membership:   *membership,
		WasExisting:  true,
	}), nil
}

func (s *organizationService) Update(
	ctx context.Context, input organization.UpdateOrganizationInput,
) (organization.Organization, error) {
	logger := s.logger.With(slog.String("operation", "Update"))

	if err := validate.ValidateStruct(input); err != nil {
		return organization.Organization{}, err
	}

	metadataJSON, err := buildOrganizationMetadata(input.Metadata)
	if err != nil {
		return organization.Organization{}, err
	}

	optOrg, err := s.organizationRepo.FindByProductAndID(
		ctx, input.ProductID, input.OrganizationID,
	)
	if err != nil {
		logger.ErrorContext(ctx, "failed to find organization",
			slog.String("organization_id", input.OrganizationID),
			slog.String("product_id", input.ProductID),
			log.Err(err),
		)
		return organization.Organization{}, err
	}
	if optOrg.IsAbsent() {
		logger.DebugContext(ctx, "organization not found for update",
			slog.String("organization_id", input.OrganizationID),
			slog.String("product_id", input.ProductID),
		)
		return organization.Organization{}, organization.ErrOrganizationNotFound
	}

	org := optOrg.Value()
	if input.Name != nil {
		org.Name = *input.Name
	}
	org.Description = input.Description
	org.MetadataJSON = metadataJSON

	var updated organization.Organization
	if txErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		var updateErr error
		updated, updateErr = s.organizationRepo.Update(txCtx, input.ProductID, org)
		if updateErr != nil {
			return updateErr
		}
		return s.emitOrganization(txCtx, events.OrganizationUpdated, input.ProductID, updated.ID)
	}); txErr != nil {
		logger.ErrorContext(ctx, "failed to update organization",
			slog.String("organization_id", input.OrganizationID),
			slog.String("product_id", input.ProductID),
			log.Err(txErr),
		)
		return organization.Organization{}, txErr
	}

	logger.InfoContext(ctx, "organization updated",
		slog.String("organization_id", input.OrganizationID),
		slog.String("product_id", input.ProductID),
	)

	return updated, nil
}

func (s *organizationService) Delete(
	ctx context.Context, input organization.DeleteOrganizationInput,
) error {
	logger := s.logger.With(slog.String("operation", "Delete"))

	if err := validate.ValidateStruct(input); err != nil {
		return err
	}

	optOrg, err := s.organizationRepo.FindByProductAndID(
		ctx, input.ProductID, input.OrganizationID,
	)
	if err != nil {
		logger.ErrorContext(ctx, "failed to find organization",
			slog.String("organization_id", input.OrganizationID),
			slog.String("product_id", input.ProductID),
			log.Err(err),
		)
		return err
	}
	if optOrg.IsAbsent() {
		logger.DebugContext(ctx, "organization not found for deletion",
			slog.String("organization_id", input.OrganizationID),
			slog.String("product_id", input.ProductID),
		)
		return organization.ErrOrganizationNotFound
	}

	if txErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		// The role assignments on its resources go through the foreign keys,
		// each with its event.
		if releaseErr := s.roleAssignments.ReleaseOrganization(
			txCtx, input.ProductID, input.OrganizationID,
		); releaseErr != nil {
			return releaseErr
		}
		if delErr := s.organizationRepo.DeleteByProductAndID(
			txCtx, input.ProductID, input.OrganizationID,
		); delErr != nil {
			return delErr
		}
		return s.emitOrganization(txCtx, events.OrganizationDeleted, input.ProductID, input.OrganizationID)
	}); txErr != nil {
		logger.ErrorContext(ctx, "failed to delete organization",
			slog.String("organization_id", input.OrganizationID),
			slog.String("product_id", input.ProductID),
			log.Err(txErr),
		)
		return txErr
	}
	// The license row went with the Organization; its cached copy would
	// otherwise answer for it until the TTL.
	s.licenses.ForgetOrganization(ctx, input.ProductID, input.OrganizationID)

	logger.InfoContext(ctx, "organization deleted",
		slog.String("organization_id", input.OrganizationID),
		slog.String("product_id", input.ProductID),
	)

	return nil
}

func (s *organizationService) Search(
	ctx context.Context, q repository.OrganizationSearch, tenantID string, include []organization.Include,
) (search.Result[organization.Organization], error) {
	logger := s.logger.With(slog.String("operation", "Search"))
	productID := q.Scope()

	result, err := s.organizationRepo.SearchByProductID(ctx, q)
	if err != nil {
		if !search.IsClientError(err) {
			logger.ErrorContext(ctx, "failed to search organizations",
				slog.String("product_id", productID),
				log.Err(err),
			)
		}
		return search.Result[organization.Organization]{}, err
	}

	result.Items, err = s.attachIncludes(ctx, tenantID, productID, result.Items, include)
	if err != nil {
		return search.Result[organization.Organization]{}, err
	}

	return result, nil
}

// checkFoundingRole answers a founding member's role_id that names no role the
// Product manages: a new Organization has no custom role yet. No role (nil) is
// allowed.
func (s *organizationService) checkFoundingRole(
	ctx context.Context, productID string, roleID *string, logger *slog.Logger,
) error {
	if roleID == nil {
		return nil
	}
	found, err := s.productRoleRepo.FindByProductIDAndRoleID(ctx, productID, *roleID)
	if err != nil {
		logger.ErrorContext(ctx, "failed to verify product role",
			log.Err(err),
			slog.String("product_id", productID),
			slog.String("role_id", *roleID),
		)
		return err
	}
	if found.IsAbsent() {
		return NewBodyRoleNotFoundError(*roleID)
	}
	return CheckOrganizationScoped(ctx, s.resourceTypes, found.Value())
}
