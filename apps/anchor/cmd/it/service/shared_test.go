package service_test

import (
	"database/sql"
	"testing"

	"anchor/cmd/app"
	itshared "anchor/cmd/it/shared"
	accessservice "anchor/internal/access/service"
	authzengine "anchor/internal/authz/engine"
	"anchor/internal/authz/fgasync"
	authzstore "anchor/internal/authz/store"
	"anchor/internal/integration/provider/clerk"
	invitationservice "anchor/internal/invitation/service"
	"anchor/internal/repository"
	resourcerepository "anchor/internal/resource/repository"
	resourceservice "anchor/internal/resource/service"
	rtrepository "anchor/internal/resourcetype/repository"
	rtservice "anchor/internal/resourcetype/service"
	assignmentrepository "anchor/internal/roleassignment/repository"
	assignmentservice "anchor/internal/roleassignment/service"
	"anchor/internal/service"

	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/pgkit/queue"
)

var (
	TestLogger              = itshared.TestLogger
	ServerURL               = itshared.ServerURL
	Faker                   = itshared.Faker
	APIKeyService           service.ProductAPIKeyService
	OrgAPIKeyService        service.OrganizationAPIKeyService
	APIKeyRepository        repository.ProductAPIKeyRepository
	OrgAPIKeyRepository     repository.OrganizationAPIKeyRepository
	OrganizationRepo        repository.OrganizationRepository
	PermissionRepository    repository.ProductPermissionRepository
	ResourcePermissionRepo  repository.ProductResourcePermissionRepository
	ProductRepository       repository.ProductRepository
	TenantRepository        repository.TenantRepository
	UserRepository          repository.UserRepository
	Queue                   *queue.Client
	APIKeyEventSvc          service.OrganizationAPIKeyEventService
	ProductRoleRepo         repository.ProductRoleRepository
	ResourceTypeRepo        rtrepository.Repository
	TestDB                  *sql.DB
	MembershipService       service.OrganizationMembershipService
	InvitationService       invitationservice.OrganizationInvitationService
	OrganizationService     service.OrganizationService
	ProductRoleService      service.ProductRoleService
	ProductUserService      service.ProductUserService
	ResourcePermissionSvc   service.ResourcePermissionService
	Transactor              transactor.Transactor
	AuthzStores             authzstore.Stores
	AuthzEngines            authzengine.Provider
	AuthzMarks              fgasync.Repository
	AuthzSyncer             *fgasync.Syncer
	AuthzSources            []fgasync.Source
	Evaluator               accessservice.Evaluator
	ProductUserRepo         repository.ProductUserRepository
	MembershipRepo          repository.OrganizationMembershipRepository
	ResourceTypeService     rtservice.Service
	ResourceService         resourceservice.Service
	RoleAssignmentService   assignmentservice.Service
	ResourceRepo            resourcerepository.Repository
	RoleAssignmentRepo      assignmentrepository.Repository
	PermissionStartupSync   *service.ProductPermissionStartupSync
	ClerkProvider           *clerk.Provider
	IntegrationService      service.IntegrationService
	IntegrationInstanceRepo repository.IntegrationInstanceRepository
	IntegrationAuditLogRepo repository.IntegrationAuditLogRepository
	IntegrationEventRepo    repository.IntegrationEventRepository
	Components              *app.Components
)

func TestMain(m *testing.M) {
	itshared.RunTestMain(
		m, itshared.TestConfig{
			EnableRedis:                  true,
			PopulateRepositories:         true,
			APIKeyService:                &APIKeyService,
			OrganizationAPIKeyService:    &OrgAPIKeyService,
			APIKeyRepository:             &APIKeyRepository,
			OrganizationAPIKeyRepository: &OrgAPIKeyRepository,
			OrganizationRepository:       &OrganizationRepo,
			PermissionRepository:         &PermissionRepository,
			ProductRepository:            &ProductRepository,
			TenantRepository:             &TenantRepository,
			UserRepository:               &UserRepository,
			Populate: func(c *app.Components) {
				Components = c
				Queue = c.QueueClient
				APIKeyEventSvc = c.OrganizationAPIKeyEventService
				ResourcePermissionRepo = c.ProductResourcePermissionRepository
				ProductRoleRepo = c.ProductRoleRepository
				ResourceTypeRepo = c.ResourcetypeRepositoryRepository
				ResourceTypeService = c.ResourcetypeServiceService
				ResourceService = c.ResourceServiceService
				ResourceRepo = c.ResourceRepositoryRepository
				RoleAssignmentRepo = c.RoleassignmentRepositoryRepository
				RoleAssignmentService = c.RoleassignmentServiceService
				Transactor = c.Transactor
				AuthzStores = c.StoreStores
				AuthzEngines = c.EngineProvider
				AuthzMarks = c.FgasyncRepository
				AuthzSyncer = c.Syncer
				AuthzSources = c.Sources
				Evaluator = c.Evaluator
				ProductUserRepo = c.ProductUserRepository
				MembershipRepo = c.OrganizationMembershipRepository
				TestDB = c.SQLDB
				MembershipService = c.OrganizationMembershipService
				InvitationService = c.OrganizationInvitationService
				OrganizationService = c.OrganizationService
				ProductRoleService = c.ProductRoleService
				ProductUserService = c.ProductUserService
				ResourcePermissionSvc = c.ResourcePermissionService
				PermissionStartupSync = c.ProductPermissionStartupSync
				ClerkProvider = c.Provider
				IntegrationService = c.IntegrationService
				IntegrationInstanceRepo = c.IntegrationInstanceRepository
				IntegrationAuditLogRepo = c.IntegrationAuditLogRepository
				IntegrationEventRepo = c.IntegrationEventRepository
			},
		},
	)
}
